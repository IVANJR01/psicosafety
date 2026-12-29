/**
 * Catálogo comercial único: o tipo da conta (consultor ou empresa) não decide
 * quais planos podem ser comprados; o administrador é isento e não assina.
 * Tudo em memória, com dados fictícios. Nenhuma chamada real ao Stripe.
 */
import { describe, expect, it, beforeEach } from "vitest";
import type { AssinaturaRow } from "@/lib/stripe/assinatura";
import type {
  PerfilCobranca,
  PlanoVitrine,
  PrecoPlano,
  RepositorioCobranca,
} from "@/lib/stripe/repositorio";
import {
  CobrancaError,
  criarCheckout,
  ehAdministrador,
  listarPlanosParaUsuario,
  trocarPlano,
  type ContextoCobranca,
  type StripeCobranca,
} from "@/lib/stripe/cobranca";

const CONSULTOR = "c0000000-0000-4000-8000-000000000001";
const EMPRESA = "e0000000-0000-4000-8000-000000000001";
const ADMIN = "a0000000-0000-4000-8000-000000000001";
const ADMIN_POR_PAPEL = "a0000000-0000-4000-8000-000000000002";

// Catálogo oficial aprovado (o `tipo` gravado no plano não importa mais).
const CATALOGO = [
  { id: "10000000-0000-4000-8000-000000000001", nome: "Starter", preco: 49.9, emp: 1, resp: 100 },
  {
    id: "10000000-0000-4000-8000-000000000002",
    nome: "Professional",
    preco: 99.9,
    emp: 3,
    resp: 300,
    destaque: true,
  },
  { id: "10000000-0000-4000-8000-000000000003", nome: "Pro", preco: 199.9, emp: 8, resp: 800 },
  {
    id: "10000000-0000-4000-8000-000000000004",
    nome: "Enterprise",
    preco: 499.9,
    emp: 25,
    resp: 2500,
  },
];

class Repo implements RepositorioCobranca {
  perfis = new Map<string, PerfilCobranca>();
  planos = new Map<string, PlanoVitrine>();
  precos: (PrecoPlano & { modo: string })[] = [];
  assinaturas = new Map<string, AssinaturaRow>();
  clientes = new Map<string, string>();

  async buscarPerfil(id: string) {
    return this.perfis.get(id) ?? null;
  }
  async buscarPlano(id: string) {
    return this.planos.get(id) ?? null;
  }
  async listarPlanosAtivos() {
    return [...this.planos.values()]
      .filter((p) => p.ativo)
      .sort((a, b) => a.preco_mensal - b.preco_mensal);
  }
  async buscarPrecoDoPlano(planId: string, modo: string) {
    return this.precos.find((p) => p.plan_id === planId && p.modo === modo) ?? null;
  }
  async listarPrecos(modo: string) {
    return this.precos.filter((p) => p.modo === modo);
  }
  async buscarPlanoPorPreco() {
    return null;
  }
  async buscarCliente(userId: string, modo: string) {
    return this.clientes.get(`${userId}|${modo}`) ?? null;
  }
  async salvarCliente(userId: string, modo: string, customerId: string) {
    this.clientes.set(`${userId}|${modo}`, customerId);
    return customerId;
  }
  async buscarUsuarioPorCliente() {
    return null;
  }
  async buscarAssinatura(userId: string, modo: string) {
    return this.assinaturas.get(`${userId}|${modo}`) ?? null;
  }
  async salvarAssinatura(row: AssinaturaRow) {
    this.assinaturas.set(`${row.user_id}|${row.modo}`, row);
  }
  async iniciarEvento() {
    return "novo" as const;
  }
  async concluirEvento() {}
}

let repo: Repo;
let chamadasStripe: string[];
let ultimoCheckout: Record<string, unknown> | null = null;
let ctx: ContextoCobranca;

beforeEach(() => {
  repo = new Repo();
  chamadasStripe = [];
  ultimoCheckout = null;
  const stripe = {
    customers: {
      create: async () => {
        chamadasStripe.push("customers.create");
        return { id: "cus_ficticio" };
      },
    },
    checkout: {
      sessions: {
        create: async (params: unknown) => {
          ultimoCheckout = params as Record<string, unknown>;
          chamadasStripe.push("checkout.sessions.create");
          return { id: "cs_ficticio", url: "https://checkout.exemplo.invalid/cs_ficticio" };
        },
      },
    },
    subscriptions: {
      retrieve: async () => {
        chamadasStripe.push("subscriptions.retrieve");
        throw new Error("não deveria ser chamado");
      },
      update: async () => {
        chamadasStripe.push("subscriptions.update");
        throw new Error("não deveria ser chamado");
      },
    },
    billingPortal: { sessions: { create: async () => ({ url: "" }) } },
  } as unknown as StripeCobranca;
  ctx = { stripe, modo: "test", repo, origem: "https://app.exemplo.invalid" };

  const perfil = (user_id: string, account_type: string, papel_admin = false) =>
    repo.perfis.set(user_id, {
      user_id,
      email: `${account_type}@exemplo.invalid`,
      account_type,
      papel_admin,
    });
  perfil(CONSULTOR, "consultor");
  perfil(EMPRESA, "empresa_direta");
  perfil(ADMIN, "admin", true);
  // Papel admin em user_roles, mesmo com outro tipo de conta.
  perfil(ADMIN_POR_PAPEL, "consultor", true);

  // Os planos novos podem ter qualquer `tipo` gravado: de propósito, um de cada.
  CATALOGO.forEach((c, i) =>
    repo.planos.set(c.id, {
      id: c.id,
      nome: c.nome,
      tipo: i % 2 === 0 ? "consultor" : "empresa_direta",
      ativo: true,
      preco_mensal: c.preco,
      max_empresas: c.emp,
      max_avaliacoes: c.resp,
      descricao: null,
      recursos: [],
      destaque: c.destaque === true,
    }),
  );
  CATALOGO.forEach((c) =>
    repo.precos.push({
      plan_id: c.id,
      modo: "test",
      stripe_price_id: `price_ficticio_${c.nome.toLowerCase()}`,
      stripe_product_id: `prod_ficticio_${c.nome.toLowerCase()}`,
      valor_centavos: Math.round(c.preco * 100),
      intervalo: "month",
      intervalo_qtd: 1,
    }),
  );
});

const codigo = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e) => (e instanceof CobrancaError ? e.codigo : String(e)),
  );

describe("catálogo comercial único", () => {
  it("consultor vê os 4 planos, com limites e destaque", async () => {
    const r = await listarPlanosParaUsuario(repo, "test", CONSULTOR);
    expect(r.podeAssinar).toBe(true);
    expect(r.plans.map((p) => [p.nome, p.preco_mensal, p.max_empresas, p.max_avaliacoes])).toEqual([
      ["Starter", 49.9, 1, 100],
      ["Professional", 99.9, 3, 300],
      ["Pro", 199.9, 8, 800],
      ["Enterprise", 499.9, 25, 2500],
    ]);
    expect(r.plans.filter((p) => p.destaque).map((p) => p.nome)).toEqual(["Professional"]);
    expect(r.plans.every((p) => p.disponivel)).toBe(true);
  });

  it("empresa vê exatamente os mesmos 4 planos", async () => {
    const consultor = await listarPlanosParaUsuario(repo, "test", CONSULTOR);
    const empresa = await listarPlanosParaUsuario(repo, "test", EMPRESA);
    expect(empresa.podeAssinar).toBe(true);
    expect(empresa.plans).toEqual(consultor.plans);
  });

  it("consultor e empresa podem assinar qualquer plano do catálogo", async () => {
    // Plano gravado com tipo "empresa_direta" comprado por consultor, e vice-versa.
    expect(await codigo(criarCheckout(ctx, CONSULTOR, CATALOGO[1].id))).toBe("ok");
    expect(await codigo(criarCheckout(ctx, EMPRESA, CATALOGO[0].id))).toBe("ok");
  });

  it("checkout oferece cartão e Pix Automático com o valor do plano", async () => {
    expect(await codigo(criarCheckout(ctx, CONSULTOR, CATALOGO[0].id))).toBe("ok");
    expect(ultimoCheckout?.payment_method_types).toEqual(["card", "pix"]);
    const pix = (ultimoCheckout?.payment_method_options as { pix: { mandate_options: unknown } })
      .pix;
    expect(pix.mandate_options).toEqual({ amount: expect.any(Number) });
  });

  it("planos inativos (como os 6 antigos depois de desativados) não aparecem", async () => {
    repo.planos.set("20000000-0000-4000-8000-000000000001", {
      id: "20000000-0000-4000-8000-000000000001",
      nome: "Consultor Starter (antigo)",
      tipo: "consultor",
      ativo: false,
      preco_mensal: 297,
      max_empresas: 9999,
      max_avaliacoes: 300,
      descricao: null,
      recursos: [],
      destaque: false,
    });
    const r = await listarPlanosParaUsuario(repo, "test", CONSULTOR);
    expect(r.plans).toHaveLength(4);
    expect(
      await codigo(criarCheckout(ctx, CONSULTOR, "20000000-0000-4000-8000-000000000001")),
    ).toBe("PLANO_INVALIDO");
  });

  it("sem planos ativos no banco a lista fica vazia — nada é inventado", async () => {
    repo.planos.clear();
    const r = await listarPlanosParaUsuario(repo, "test", EMPRESA);
    expect(r.plans).toEqual([]);
  });

  it("o Price ID não sai do servidor", async () => {
    const r = await listarPlanosParaUsuario(repo, "test", CONSULTOR);
    expect(JSON.stringify(r)).not.toMatch(/price_/);
  });
});

describe("administrador é isento e não assina", () => {
  it("admin vê o catálogo só para conferência", async () => {
    const r = await listarPlanosParaUsuario(repo, "test", ADMIN);
    expect(r.podeAssinar).toBe(false);
    expect(r.plans).toHaveLength(4);
  });

  it("admin não abre checkout nem troca plano — e o Stripe não é chamado", async () => {
    for (const p of CATALOGO) {
      expect(await codigo(criarCheckout(ctx, ADMIN, p.id))).toBe("ADMIN_SEM_ASSINATURA");
      expect(await codigo(trocarPlano(ctx, ADMIN, p.id))).toBe("ADMIN_SEM_ASSINATURA");
    }
    expect(chamadasStripe).toEqual([]);
    expect(repo.clientes.size).toBe(0);
  });

  it("papel admin em user_roles também bloqueia, mesmo com outro tipo de conta", async () => {
    expect(await codigo(criarCheckout(ctx, ADMIN_POR_PAPEL, CATALOGO[0].id))).toBe(
      "ADMIN_SEM_ASSINATURA",
    );
    expect((await listarPlanosParaUsuario(repo, "test", ADMIN_POR_PAPEL)).podeAssinar).toBe(false);
    expect(chamadasStripe).toEqual([]);
  });

  it("ehAdministrador: só tipo admin ou papel admin; consultor e empresa não", () => {
    expect(ehAdministrador({ account_type: "admin", papel_admin: false })).toBe(true);
    expect(ehAdministrador({ account_type: "consultor", papel_admin: true })).toBe(true);
    expect(ehAdministrador({ account_type: "consultor", papel_admin: false })).toBe(false);
    expect(ehAdministrador({ account_type: "empresa_direta", papel_admin: false })).toBe(false);
  });
});
