import { describe, expect, it } from "vitest";
import {
  gerarCodigoAleatorioSeguro,
  validarCheckoutElegibilidade,
  validarLimiteCriacaoCampanha,
  validarLimiteCriacaoEmpresa,
  type PlanLimitsRow,
} from "@/lib/plan-limits-server";
import {
  ativarEVincularEmpresaIdempotente,
  registrarOuDetectarEventoDuplicado,
  type WebhookDbClient,
} from "@/lib/stripe-webhook-server";

const planoConsultor: PlanLimitsRow = {
  id: "plan-consultor-1",
  nome: "Mensal",
  tipo: "consultor",
  max_empresas: 2,
  max_avaliacoes: 300,
  ativo: true,
  stripe_price_id: "price_123",
};

const planoEmpresa: PlanLimitsRow = {
  id: "plan-empresa-1",
  nome: "Empresa",
  tipo: "empresa_direta",
  max_empresas: 1,
  max_avaliacoes: 100,
  ativo: true,
  stripe_price_id: "price_456",
};

describe("enforcement server-side de limites de plano (Etapa 6)", () => {
  it("bloqueia criação de empresa ao atingir max_empresas, conta pendente ou empresa_direta extra", () => {
    expect(
      validarLimiteCriacaoEmpresa({
        roles: ["consultor"],
        accountType: "consultor",
        status: "active",
        plan: planoConsultor,
        empresasAtuais: 2,
      }),
    ).toMatchObject({ ok: false, status: 403 });

    expect(
      validarLimiteCriacaoEmpresa({
        roles: ["consultor"],
        accountType: "consultor",
        status: "pending",
        plan: planoConsultor,
        empresasAtuais: 0,
      }),
    ).toMatchObject({ ok: false, status: 403 });

    expect(
      validarLimiteCriacaoEmpresa({
        roles: [],
        accountType: "empresa_direta",
        status: "active",
        plan: planoEmpresa,
        empresasAtuais: 1,
      }),
    ).toMatchObject({ ok: false, status: 403 });

    expect(
      validarLimiteCriacaoEmpresa({
        roles: ["consultor"],
        accountType: "consultor",
        status: "active",
        plan: planoConsultor,
        empresasAtuais: 1,
      }),
    ).toEqual({ ok: true });

    expect(
      validarLimiteCriacaoEmpresa({
        roles: ["admin"],
        accountType: "admin",
        status: "active",
        plan: null,
        empresasAtuais: 99,
      }),
    ).toEqual({ ok: true });
  });

  it("bloqueia criação de campanha quando max_avaliacoes foi atingido ou empresa não pertence ao usuário", () => {
    expect(
      validarLimiteCriacaoCampanha({
        roles: ["consultor"],
        accountType: "consultor",
        status: "active",
        empresaAutorizada: true,
        plan: planoConsultor,
        avaliacoesAtuais: 300,
      }),
    ).toMatchObject({ ok: false, status: 403 });

    expect(
      validarLimiteCriacaoCampanha({
        roles: ["consultor"],
        accountType: "consultor",
        status: "active",
        empresaAutorizada: false,
        plan: planoConsultor,
        avaliacoesAtuais: 10,
      }),
    ).toMatchObject({ ok: false, status: 403 });

    expect(
      validarLimiteCriacaoCampanha({
        roles: ["consultor"],
        accountType: "consultor",
        status: "active",
        empresaAutorizada: true,
        plan: planoConsultor,
        avaliacoesAtuais: 299,
      }),
    ).toEqual({ ok: true });
  });
});

describe("blindagem de checkout e webhook Stripe (Etapa 7)", () => {
  it("bloqueia incompatibilidade entre plan.tipo e profile.account_type", () => {
    expect(
      validarCheckoutElegibilidade({
        plan: planoConsultor,
        profile: { account_type: "empresa_direta", status: "pending", stripe_subscription_id: null },
      }),
    ).toMatchObject({ ok: false, status: 403 });

    expect(
      validarCheckoutElegibilidade({
        plan: planoEmpresa,
        profile: { account_type: "consultor", status: "pending", stripe_subscription_id: null },
      }),
    ).toMatchObject({ ok: false, status: 403 });
  });

  it("bloqueia checkout duplicado quando já existe assinatura active/trialing", () => {
    expect(
      validarCheckoutElegibilidade({
        plan: planoConsultor,
        profile: {
          account_type: "consultor",
          status: "active",
          stripe_subscription_id: "sub_abc",
        },
        stripeSubscriptionStatus: "active",
      }),
    ).toMatchObject({ ok: false, status: 409 });

    expect(
      validarCheckoutElegibilidade({
        plan: planoConsultor,
        profile: {
          account_type: "consultor",
          status: "pending",
          stripe_subscription_id: "sub_abc",
        },
        stripeSubscriptionStatus: "trialing",
      }),
    ).toMatchObject({ ok: false, status: 409 });

    // Assinatura anterior cancelada pode iniciar novo checkout
    expect(
      validarCheckoutElegibilidade({
        plan: planoConsultor,
        profile: {
          account_type: "consultor",
          status: "pending",
          stripe_subscription_id: "sub_old",
        },
        stripeSubscriptionStatus: "canceled",
      }),
    ).toEqual({ ok: true });
  });

  it("detecta replay de evento duplicado em stripe_events e tolera tabela ausente", async () => {
    const vistos = new Set<string>();
    const dbComTabela: WebhookDbClient = {
      from: (table: string) => ({
        insert: async (row: { id: string }) => {
          expect(table).toBe("stripe_events");
          if (vistos.has(row.id)) return { error: { code: "23505", message: "duplicate key" } };
          vistos.add(row.id);
          return { error: null };
        },
      }),
    };

    expect(await registrarOuDetectarEventoDuplicado(dbComTabela, "evt_1", "checkout.session.completed")).toEqual({
      duplicado: false,
    });
    expect(await registrarOuDetectarEventoDuplicado(dbComTabela, "evt_1", "checkout.session.completed")).toEqual({
      duplicado: true,
    });

    const dbSemTabela: WebhookDbClient = {
      from: () => ({
        insert: async () => ({ error: { code: "42P01", message: 'relation "stripe_events" does not exist' } }),
      }),
    };
    expect(await registrarOuDetectarEventoDuplicado(dbSemTabela, "evt_2", "checkout.session.completed")).toEqual({
      duplicado: false,
    });
  });

  it("evita criação duplicada de empresas sob ativações concorrentes no webhook", async () => {
    const empresasCriadas: Array<{ id: string; owner_user_id: string }> = [];
    const profile: Record<string, any> = {
      user_id: "user-1",
      email: "empresa@teste.com",
      display_name: "Empresa Teste",
      account_type: "empresa_direta",
      empresa_id: null,
      status: "pending",
    };

    const makeBuilder = (table: string) => {
      const state: any = { table, action: "select", filters: {}, isNull: {}, updatePatch: null };
      const exec = async () => {
        if (state.table === "profiles" && state.action === "update") {
          if (state.isNull.empresa_id && profile.empresa_id !== null) {
            return { data: null, error: null };
          }
          Object.assign(profile, state.updatePatch);
          return { data: { ...profile }, error: null };
        }
        if (state.table === "profiles" && state.action === "select") {
          return { data: { ...profile }, error: null };
        }
        if (state.table === "empresas" && state.action === "insert") {
          await new Promise((r) => setTimeout(r, 15));
          const emp = { id: `emp-${empresasCriadas.length + 1}`, owner_user_id: "user-1" };
          empresasCriadas.push(emp);
          return { data: emp, error: null };
        }
        if (state.table === "empresas" && state.action === "select") {
          const found = empresasCriadas.find((e) => e.owner_user_id === state.filters.owner_user_id) ?? null;
          return { data: found, error: null };
        }
        if (state.table === "empresas" && state.action === "delete") {
          const idx = empresasCriadas.findIndex((e) => e.id === state.filters.id);
          if (idx >= 0) empresasCriadas.splice(idx, 1);
          return { error: null };
        }
        return { data: null, error: null };
      };
      const chain: any = {
        update(patch: any) {
          state.action = "update";
          state.updatePatch = patch;
          return chain;
        },
        insert(row: any) {
          state.action = "insert";
          state.row = row;
          return chain;
        },
        delete() {
          state.action = "delete";
          return chain;
        },
        select() {
          return chain;
        },
        eq(k: string, v: any) {
          state.filters[k] = v;
          return chain;
        },
        is(k: string, v: any) {
          state.isNull[k] = v === null;
          return chain;
        },
        order() {
          return chain;
        },
        limit() {
          return chain;
        },
        maybeSingle: () => exec(),
        single: () => exec(),
        then: (resolve: any, reject: any) => exec().then(resolve, reject),
      };
      return chain;
    };

    const db: WebhookDbClient = { from: makeBuilder };

    const [r1, r2] = await Promise.all([
      ativarEVincularEmpresaIdempotente(db, "user-1", {
        status: "active",
        stripe_subscription_id: "sub_1",
      }),
      ativarEVincularEmpresaIdempotente(db, "user-1", {
        status: "active",
        stripe_subscription_id: "sub_1",
      }),
    ]);

    expect(empresasCriadas).toHaveLength(1);
    expect(profile.empresa_id).toBe("emp-1");
    expect(r1.empresaId).toBe("emp-1");
    expect(r2.empresaId).toBe("emp-1");
    expect([r1.criadaAgora, r2.criadaAgora].filter(Boolean)).toHaveLength(1);
  });

  it("bloqueia bypass administrativo baseado apenas em accountType sem papel formal admin em user_roles (SW-02)", () => {
    expect(
      validarLimiteCriacaoEmpresa({
        roles: ["empresa"],
        accountType: "admin",
        status: "pending",
        plan: planoEmpresa,
        empresasAtuais: 0,
      }),
    ).toMatchObject({ ok: false, status: 403 });

    expect(
      validarLimiteCriacaoCampanha({
        roles: ["consultor"],
        accountType: "admin",
        status: "active",
        empresaAutorizada: false,
        plan: planoConsultor,
        avaliacoesAtuais: 0,
      }),
    ).toMatchObject({ ok: false, status: 403 });

    const codigo = gerarCodigoAleatorioSeguro(8);
    expect(codigo).toMatch(/^[23456789A-HJ-NP-Z]{8}$/);
  });
});
