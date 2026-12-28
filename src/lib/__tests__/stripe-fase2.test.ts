/**
 * FASE 2 — Stripe em modo TESTE: checkout, webhook e assinatura.
 *
 * Nenhum teste fala com o Stripe ou com o banco. O Stripe é simulado; a
 * verificação de assinatura do webhook usa a biblioteca oficial do Stripe com
 * um segredo fictício gerado aqui. Dados 100% fictícios.
 */
import { describe, expect, it, beforeEach } from "vitest";
import Stripe from "stripe";
import {
  ConfiguracaoStripeError,
  lerConfiguracaoStripe,
  modoDaChave,
  origemRetornoCheckout,
} from "@/lib/stripe/config";
import { lerSituacao, type AssinaturaRow } from "@/lib/stripe/assinatura";
import type {
  ConclusaoEvento,
  InicioEvento,
  PerfilCobranca,
  PlanoVitrine,
  PrecoPlano,
  RepositorioCobranca,
} from "@/lib/stripe/repositorio";
import {
  CobrancaError,
  criarCheckout,
  lerStatusCobranca,
  listarPlanosParaUsuario,
  trocarPlano,
  agendarCancelamento,
  type ContextoCobranca,
  type StripeCobranca,
} from "@/lib/stripe/cobranca";
import { processarEvento, verificarEvento, WebhookAssinaturaInvalida } from "@/lib/stripe/webhook";

// ---------------------------------------------------------------------------
// Dados fictícios
// ---------------------------------------------------------------------------
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const P_ESSENCIAL = "aaaaaaaa-0000-4000-8000-000000000001";
const P_PROFISSIONAL = "aaaaaaaa-0000-4000-8000-000000000002";
const P_CORPORATIVO = "aaaaaaaa-0000-4000-8000-000000000003";
const P_CONSULTOR = "bbbbbbbb-0000-4000-8000-000000000001";
const P_INATIVO = "cccccccc-0000-4000-8000-000000000001";
const P_SEM_PRECO = "cccccccc-0000-4000-8000-000000000002";

const DIA = 86400;
const agoraSeg = () => Math.floor(Date.now() / 1000);

// ---------------------------------------------------------------------------
// Repositório em memória
// ---------------------------------------------------------------------------
class RepoMemoria implements RepositorioCobranca {
  perfis = new Map<string, PerfilCobranca>();
  planos = new Map<string, PlanoVitrine>();
  precos: (PrecoPlano & { modo: string; ativo: boolean })[] = [];
  clientes = new Map<string, string>(); // `${user}|${modo}` → customer
  assinaturas = new Map<string, AssinaturaRow>(); // `${user}|${modo}`
  eventos = new Map<
    string,
    { tipo: string; status: string; tentativas: number; motivo?: string | null }
  >();
  gravacoesAssinatura = 0;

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
    return this.precos.find((p) => p.plan_id === planId && p.modo === modo && p.ativo) ?? null;
  }
  async listarPrecos(modo: string) {
    return this.precos.filter((p) => p.modo === modo && p.ativo);
  }
  async buscarPlanoPorPreco(priceId: string, modo: string) {
    return (
      this.precos.find((p) => p.stripe_price_id === priceId && p.modo === modo)?.plan_id ?? null
    );
  }
  async buscarCliente(u: string, m: string) {
    return this.clientes.get(`${u}|${m}`) ?? null;
  }
  async salvarCliente(u: string, m: string, c: string) {
    const k = `${u}|${m}`;
    if (!this.clientes.has(k)) this.clientes.set(k, c);
    return this.clientes.get(k)!;
  }
  async buscarUsuarioPorCliente(c: string, m: string) {
    for (const [k, v] of this.clientes) if (v === c && k.endsWith(`|${m}`)) return k.split("|")[0];
    return null;
  }
  async buscarAssinatura(u: string, m: string) {
    return this.assinaturas.get(`${u}|${m}`) ?? null;
  }
  async salvarAssinatura(row: AssinaturaRow) {
    this.gravacoesAssinatura++;
    this.assinaturas.set(`${row.user_id}|${row.modo}`, { ...row });
  }
  async iniciarEvento(e: { id: string; tipo: string }): Promise<InicioEvento> {
    const atual = this.eventos.get(e.id);
    if (!atual) {
      this.eventos.set(e.id, { tipo: e.tipo, status: "processando", tentativas: 1 });
      return "novo";
    }
    if (atual.status === "processado" || atual.status === "ignorado") return "ja_concluido";
    atual.status = "processando";
    atual.tentativas++;
    return "reprocessar";
  }
  async concluirEvento(id: string, c: ConclusaoEvento) {
    const e = this.eventos.get(id)!;
    e.status = c.status;
    e.motivo = c.motivo ?? null;
  }
}

// ---------------------------------------------------------------------------
// Stripe simulado
// ---------------------------------------------------------------------------
type SubFake = {
  id: string;
  object: "subscription";
  livemode: boolean;
  customer: string;
  status: string;
  cancel_at_period_end: boolean;
  cancel_at: number | null;
  canceled_at: number | null;
  ended_at: number | null;
  metadata: Record<string, string>;
  items: {
    data: {
      id: string;
      price: { id: string; unit_amount: number };
      current_period_start: number;
      current_period_end: number;
    }[];
  };
};

class StripeFake {
  subs = new Map<string, SubFake>();
  clientesCriados: { email?: string; key?: string }[] = [];
  chavesCliente = new Map<string, string>();
  sessoes: Stripe.Checkout.SessionCreateParams[] = [];
  updates: { id: string; params: Stripe.SubscriptionUpdateParams }[] = [];
  precoValor = new Map<string, number>();

  customers = {
    create: (async (params: Stripe.CustomerCreateParams, opts?: Stripe.RequestOptions) => {
      const key = opts?.idempotencyKey;
      if (key && this.chavesCliente.has(key)) return { id: this.chavesCliente.get(key)! };
      const id = `cus_teste_${this.clientesCriados.length + 1}`;
      this.clientesCriados.push({ email: params.email, key });
      if (key) this.chavesCliente.set(key, id);
      return { id };
    }) as unknown as StripeCobranca["customers"]["create"],
  };

  checkout = {
    sessions: {
      create: (async (params: Stripe.Checkout.SessionCreateParams) => {
        this.sessoes.push(params);
        const id = `cs_test_${this.sessoes.length}`;
        return { id, url: `https://checkout.stripe.com/c/pay/${id}` };
      }) as unknown as StripeCobranca["checkout"]["sessions"]["create"],
    },
  };

  subscriptions = {
    retrieve: (async (id: string) => {
      const s = this.subs.get(id);
      if (!s) throw new Error(`assinatura ${id} inexistente no Stripe fake`);
      return structuredClone(s);
    }) as unknown as StripeCobranca["subscriptions"]["retrieve"],
    update: (async (id: string, params: Stripe.SubscriptionUpdateParams) => {
      const s = this.subs.get(id)!;
      this.updates.push({ id, params });
      if (params.items?.[0]?.price) {
        const price = params.items[0].price;
        s.items.data[0].price = { id: price, unit_amount: this.precoValor.get(price) ?? 0 };
      }
      if (typeof params.cancel_at_period_end === "boolean") {
        s.cancel_at_period_end = params.cancel_at_period_end;
        s.cancel_at = params.cancel_at_period_end ? s.items.data[0].current_period_end : null;
      }
      return structuredClone(s);
    }) as unknown as StripeCobranca["subscriptions"]["update"],
  };

  billingPortal = {
    sessions: {
      create: (async () => ({
        url: "https://billing.stripe.com/p/session/teste",
      })) as unknown as StripeCobranca["billingPortal"]["sessions"]["create"],
    },
  };

  /** Cria uma assinatura "no Stripe" como faria o Checkout. */
  criarAssinatura(o: {
    id: string;
    customer: string;
    price: string;
    status: string;
    userId?: string;
    fimPeriodo?: number;
  }) {
    const inicio = agoraSeg() - DIA;
    const s: SubFake = {
      id: o.id,
      object: "subscription",
      livemode: false,
      customer: o.customer,
      status: o.status,
      cancel_at_period_end: false,
      cancel_at: null,
      canceled_at: null,
      ended_at: null,
      metadata: o.userId ? { user_id: o.userId } : {},
      items: {
        data: [
          {
            id: `si_${o.id}`,
            price: { id: o.price, unit_amount: this.precoValor.get(o.price) ?? 0 },
            current_period_start: inicio,
            current_period_end: o.fimPeriodo ?? inicio + 30 * DIA,
          },
        ],
      },
    };
    this.subs.set(o.id, s);
    return s;
  }
}

let contadorEvento = 0;
function evento(type: string, object: Record<string, unknown>, extra: Partial<Stripe.Event> = {}) {
  contadorEvento++;
  return {
    id: `evt_teste_${contadorEvento}`,
    object: "event",
    type,
    livemode: false,
    created: agoraSeg(),
    api_version: "2026-07-29.dahlia",
    data: { object },
    ...extra,
  } as unknown as Stripe.Event;
}

// ---------------------------------------------------------------------------
// Montagem
// ---------------------------------------------------------------------------
let repo: RepoMemoria;
let stripe: StripeFake;
let ctx: ContextoCobranca;

function montar() {
  repo = new RepoMemoria();
  stripe = new StripeFake();
  ctx = {
    stripe: stripe as unknown as StripeCobranca,
    modo: "test",
    repo,
    origem: "https://app.exemplo.invalid",
  };
  repo.perfis.set(U1, {
    user_id: U1,
    email: "empresa.ficticia@exemplo.invalid",
    account_type: "empresa_direta",
    papel_admin: false,
  });
  repo.perfis.set(U2, {
    user_id: U2,
    email: "consultor.ficticio@exemplo.invalid",
    account_type: "consultor",
    papel_admin: false,
  });
  const plano = (id: string, nome: string, tipo: string, preco: number, ativo = true) =>
    repo.planos.set(id, {
      id,
      nome,
      tipo,
      ativo,
      preco_mensal: preco,
      max_avaliacoes: 100,
      max_empresas: 1,
      descricao: null,
      recursos: [],
      destaque: false,
    });
  plano(P_ESSENCIAL, "Empresa Essencial", "empresa_direta", 197);
  plano(P_PROFISSIONAL, "Empresa Profissional", "empresa_direta", 397);
  plano(P_CORPORATIVO, "Empresa Corporativo", "empresa_direta", 897);
  plano(P_CONSULTOR, "Consultor Starter", "consultor", 297);
  plano(P_INATIVO, "Plano Inativo", "empresa_direta", 100, false);
  plano(P_SEM_PRECO, "Plano Sem Preço", "empresa_direta", 150);
  const preco = (plan_id: string, price: string, centavos: number) => {
    repo.precos.push({
      plan_id,
      stripe_price_id: price,
      stripe_product_id: `prod_${price}`,
      valor_centavos: centavos,
      intervalo: "month",
      intervalo_qtd: 1,
      modo: "test",
      ativo: true,
    });
    stripe.precoValor.set(price, centavos);
  };
  preco(P_ESSENCIAL, "price_essencial", 19700);
  preco(P_PROFISSIONAL, "price_profissional", 39700);
  preco(P_CORPORATIVO, "price_corporativo", 89700);
  preco(P_CONSULTOR, "price_consultor_starter", 29700);
}

const webhookCtx = () => ({ stripe: stripe as never, repo, modo: "test" as const });

/** Simula o Checkout concluído com pagamento aprovado para U1. */
async function assinarComSucesso(price = "price_essencial", subId = "sub_teste_1") {
  await criarCheckout(ctx, U1, repo.precos.find((p) => p.stripe_price_id === price)!.plan_id);
  const customer = (await repo.buscarCliente(U1, "test"))!;
  stripe.criarAssinatura({ id: subId, customer, price, status: "active", userId: U1 });
  return processarEvento(
    webhookCtx(),
    evento("checkout.session.completed", {
      id: "cs_test_1",
      object: "checkout.session",
      mode: "subscription",
      customer,
      subscription: subId,
      client_reference_id: U1,
      payment_status: "paid",
      metadata: { user_id: U1 },
      invoice: "in_teste_1",
    }),
  );
}

beforeEach(montar);

// ---------------------------------------------------------------------------
// Configuração: só modo teste
// ---------------------------------------------------------------------------
describe("configuração — modo pela chave", () => {
  it("identifica o modo pela chave (teste e live liberados)", () => {
    expect(modoDaChave("sk_test_ficticia")).toBe("test");
    expect(modoDaChave("rk_test_ficticia")).toBe("test");
    expect(lerConfiguracaoStripe({ STRIPE_SECRET_KEY: "sk_test_ficticia" }).modo).toBe("test");
    expect(lerConfiguracaoStripe({ STRIPE_SECRET_KEY: "sk_live_ficticia" }).modo).toBe("live");
    expect(() => lerConfiguracaoStripe({ STRIPE_SECRET_KEY: "pk_live_ficticia" })).toThrow(
      ConfiguracaoStripeError,
    );
    expect(() => lerConfiguracaoStripe({})).toThrow(/não configurada/);
    expect(() => lerConfiguracaoStripe({ STRIPE_SECRET_KEY: "qualquer" })).toThrow(/formato/);
  });

  it("URL de retorno vem do ambiente do servidor, não do cabeçalho Host", () => {
    expect(origemRetornoCheckout({ PUBLIC_APP_ORIGIN: "https://app.exemplo.invalid/" })).toBe(
      "https://app.exemplo.invalid",
    );
    expect(
      origemRetornoCheckout({
        VERCEL_ENV: "preview",
        VERCEL_URL: "psicosafety-preview.vercel.app",
        PUBLIC_APP_ORIGIN: "https://app.exemplo.invalid",
      }),
    ).toBe("https://psicosafety-preview.vercel.app");
  });
});

// ---------------------------------------------------------------------------
// 1. Checkout criado corretamente
// ---------------------------------------------------------------------------
describe("1. checkout criado corretamente", () => {
  it("usa o Price do banco, cria o Customer uma vez e grava metadados do servidor", async () => {
    const r = await criarCheckout(ctx, U1, P_PROFISSIONAL);
    expect(r.url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    const s = stripe.sessoes[0];
    expect(s.mode).toBe("subscription");
    expect(s.line_items).toEqual([{ price: "price_profissional", quantity: 1 }]);
    expect(s.customer).toBe("cus_teste_1");
    expect(s.client_reference_id).toBe(U1);
    expect(s.metadata).toMatchObject({ user_id: U1, plan_id: P_PROFISSIONAL });
    expect(s.subscription_data?.metadata).toMatchObject({ user_id: U1, plan_id: P_PROFISSIONAL });
    expect(s.success_url).toMatch(
      /^https:\/\/app\.exemplo\.invalid\/admin\/assinar\?checkout=success/,
    );
    expect(await repo.buscarCliente(U1, "test")).toBe("cus_teste_1");

    // Segunda tentativa (cancelou o checkout e voltou): reaproveita o Customer.
    await criarCheckout(ctx, U1, P_ESSENCIAL);
    expect(stripe.clientesCriados).toHaveLength(1);
    expect(stripe.sessoes[1].customer).toBe("cus_teste_1");
  });

  it("recusa plano inativo, inexistente ou sem Price", async () => {
    const codigo = async (p: Promise<unknown>) =>
      p.then(
        () => "ok",
        (e) => (e instanceof CobrancaError ? e.codigo : String(e)),
      );
    expect(await codigo(criarCheckout(ctx, U1, P_INATIVO))).toBe("PLANO_INVALIDO");
    expect(await codigo(criarCheckout(ctx, U1, "dddddddd-0000-4000-8000-000000000000"))).toBe(
      "PLANO_INVALIDO",
    );
    expect(await codigo(criarCheckout(ctx, U1, P_SEM_PRECO))).toBe("PLANO_SEM_PRECO");
    expect(stripe.sessoes).toHaveLength(0);
  });

  it("lista de planos não expõe o Price ID ao navegador", async () => {
    const r = await listarPlanosParaUsuario(repo, "test", U1);
    // Catálogo único: todos os planos ativos, sem filtro pelo tipo da conta.
    expect(r.plans.map((p) => p.nome)).toEqual([
      "Plano Sem Preço",
      "Empresa Essencial",
      "Consultor Starter",
      "Empresa Profissional",
      "Empresa Corporativo",
    ]);
    expect(r.podeAssinar).toBe(true);
    expect(r.plans.find((p) => p.id === P_SEM_PRECO)?.disponivel).toBe(false);
    expect(r.plans.find((p) => p.id === P_ESSENCIAL)?.disponivel).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/price_/);
  });
});

// ---------------------------------------------------------------------------
// 2 e 3. Webhook válido e inválido (biblioteca oficial do Stripe)
// ---------------------------------------------------------------------------
describe("2 e 3. verificação de assinatura do webhook", () => {
  const segredo = "whsec_" + "segredo_ficticio_de_teste_0123456789";
  const real = new Stripe("sk_test_ficticia");
  const corpo = JSON.stringify({
    id: "evt_assinado_1",
    object: "event",
    type: "invoice.paid",
    livemode: false,
    created: agoraSeg(),
    data: { object: { id: "in_1", object: "invoice" } },
  });

  it("2. webhook válido: assinatura correta é aceita", async () => {
    const header = real.webhooks.generateTestHeaderString({ payload: corpo, secret: segredo });
    const ev = await verificarEvento(real, corpo, header, segredo);
    expect(ev.id).toBe("evt_assinado_1");
  });

  it("3. webhook inválido: sem cabeçalho, segredo errado ou corpo adulterado", async () => {
    const header = real.webhooks.generateTestHeaderString({ payload: corpo, secret: segredo });
    await expect(verificarEvento(real, corpo, null, segredo)).rejects.toBeInstanceOf(
      WebhookAssinaturaInvalida,
    );
    await expect(
      verificarEvento(real, corpo, header, "whsec_outro_segredo"),
    ).rejects.toBeInstanceOf(WebhookAssinaturaInvalida);
    const adulterado = corpo.replace("invoice.paid", "customer.subscription.deleted");
    await expect(verificarEvento(real, adulterado, header, segredo)).rejects.toBeInstanceOf(
      WebhookAssinaturaInvalida,
    );
    await expect(verificarEvento(real, corpo, "t=1,v1=abc", segredo)).rejects.toBeInstanceOf(
      WebhookAssinaturaInvalida,
    );
  });
});

// ---------------------------------------------------------------------------
// 4. Evento duplicado
// ---------------------------------------------------------------------------
describe("4. evento duplicado", () => {
  it("o mesmo evento duas vezes não processa de novo nem duplica nada", async () => {
    await criarCheckout(ctx, U1, P_ESSENCIAL);
    stripe.criarAssinatura({
      id: "sub_dup",
      customer: "cus_teste_1",
      price: "price_essencial",
      status: "active",
    });
    const ev = evento("invoice.paid", { id: "in_dup", object: "invoice", subscription: "sub_dup" });

    const r1 = await processarEvento(webhookCtx(), ev);
    const gravacoes = repo.gravacoesAssinatura;
    const r2 = await processarEvento(webhookCtx(), ev);

    expect(r1.resultado).toBe("processado");
    expect(r2.resultado).toBe("duplicado");
    expect(repo.gravacoesAssinatura).toBe(gravacoes);
    expect(repo.assinaturas.size).toBe(1);
    expect(repo.eventos.size).toBe(1);
    expect(repo.eventos.get(ev.id)?.status).toBe("processado");
  });

  it("evento que falhou antes é reprocessado no reenvio do Stripe", async () => {
    const ev = evento("customer.subscription.updated", { id: "sub_que_ainda_nao_existe" });
    await expect(processarEvento(webhookCtx(), ev)).rejects.toThrow();
    expect(repo.eventos.get(ev.id)?.status).toBe("erro");

    await criarCheckout(ctx, U1, P_ESSENCIAL);
    stripe.criarAssinatura({
      id: "sub_que_ainda_nao_existe",
      customer: "cus_teste_1",
      price: "price_essencial",
      status: "active",
    });
    const r = await processarEvento(webhookCtx(), ev);
    expect(r.resultado).toBe("processado");
    expect(repo.eventos.get(ev.id)?.tentativas).toBe(2);
  });

  it("evento de modo diferente (live) é ignorado e registrado", async () => {
    const ev = evento("invoice.paid", { id: "in_live" }, { livemode: true });
    const r = await processarEvento(webhookCtx(), ev);
    expect(r).toMatchObject({ resultado: "ignorado", motivo: "modo_divergente" });
    expect(repo.assinaturas.size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 5. Pagamento aprovado (e renovação)
// ---------------------------------------------------------------------------
describe("5. pagamento aprovado", () => {
  it("checkout pago grava a assinatura ativa com o plano do preço cobrado", async () => {
    const r = await assinarComSucesso();
    expect(r.resultado).toBe("processado");
    const a = (await repo.buscarAssinatura(U1, "test"))!;
    expect(a.status).toBe("active");
    expect(a.plan_id).toBe(P_ESSENCIAL);
    expect(a.ultimo_pagamento_status).toBe("pago");
    expect(lerSituacao(a)).toMatchObject({ situacao: "ativa", daAcessoPago: true });
  });

  it("plano vem do preço cobrado no Stripe, não do metadado", async () => {
    await criarCheckout(ctx, U1, P_ESSENCIAL);
    const s = stripe.criarAssinatura({
      id: "sub_meta",
      customer: "cus_teste_1",
      price: "price_essencial",
      status: "active",
    });
    s.metadata = { user_id: U1, plan_id: P_CORPORATIVO }; // metadado mentiroso
    await processarEvento(
      webhookCtx(),
      evento("customer.subscription.created", { id: "sub_meta" }),
    );
    expect((await repo.buscarAssinatura(U1, "test"))!.plan_id).toBe(P_ESSENCIAL);
  });

  it("renovação: invoice.paid de um novo período atualiza o fim do período", async () => {
    await assinarComSucesso();
    const s = stripe.subs.get("sub_teste_1")!;
    const novoFim = s.items.data[0].current_period_end + 30 * DIA;
    s.items.data[0].current_period_start = s.items.data[0].current_period_end;
    s.items.data[0].current_period_end = novoFim;
    await processarEvento(
      webhookCtx(),
      evento("invoice.paid", {
        id: "in_renova",
        object: "invoice",
        parent: { subscription_details: { subscription: "sub_teste_1" } },
      }),
    );
    const a = (await repo.buscarAssinatura(U1, "test"))!;
    expect(a.current_period_end).toBe(new Date(novoFim * 1000).toISOString());
    expect(a.ultima_fatura_id).toBe("in_renova");
  });

  it("pagamento assíncrono ainda não confirmado fica pendente", async () => {
    await criarCheckout(ctx, U1, P_ESSENCIAL);
    stripe.criarAssinatura({
      id: "sub_async",
      customer: "cus_teste_1",
      price: "price_essencial",
      status: "incomplete",
    });
    await processarEvento(
      webhookCtx(),
      evento("checkout.session.completed", {
        id: "cs_async",
        mode: "subscription",
        customer: "cus_teste_1",
        subscription: "sub_async",
        client_reference_id: U1,
        payment_status: "unpaid",
      }),
    );
    expect(lerSituacao(await repo.buscarAssinatura(U1, "test"))).toMatchObject({
      situacao: "pagamento_pendente",
      daAcessoPago: false,
    });
  });
});

// ---------------------------------------------------------------------------
// 6. Pagamento recusado
// ---------------------------------------------------------------------------
describe("6. pagamento recusado", () => {
  it("primeira cobrança recusada: incompleta + falhou, sem acesso pago", async () => {
    await criarCheckout(ctx, U1, P_ESSENCIAL);
    stripe.criarAssinatura({
      id: "sub_recusa",
      customer: "cus_teste_1",
      price: "price_essencial",
      status: "incomplete",
    });
    await processarEvento(
      webhookCtx(),
      evento("invoice.payment_failed", { id: "in_recusa", subscription: "sub_recusa" }),
    );
    const a = (await repo.buscarAssinatura(U1, "test"))!;
    expect(a.ultimo_pagamento_status).toBe("falhou");
    expect(lerSituacao(a)).toMatchObject({ situacao: "pagamento_recusado", daAcessoPago: false });

    // Stripe expira a assinatura incompleta após 23 h.
    stripe.subs.get("sub_recusa")!.status = "incomplete_expired";
    await processarEvento(
      webhookCtx(),
      evento("customer.subscription.updated", { id: "sub_recusa" }),
    );
    expect(lerSituacao(await repo.buscarAssinatura(U1, "test")).situacao).toBe(
      "pagamento_recusado",
    );
    // Expirada não impede um novo checkout.
    await expect(criarCheckout(ctx, U1, P_ESSENCIAL)).resolves.toHaveProperty("url");
  });

  it("renovação recusada: past_due fica inadimplente", async () => {
    await assinarComSucesso();
    stripe.subs.get("sub_teste_1")!.status = "past_due";
    await processarEvento(
      webhookCtx(),
      evento("invoice.payment_failed", { id: "in_f", subscription: "sub_teste_1" }),
    );
    expect(lerSituacao(await repo.buscarAssinatura(U1, "test"))).toMatchObject({
      situacao: "inadimplente",
      daAcessoPago: false,
    });
  });
});

// ---------------------------------------------------------------------------
// 7. Assinatura cancelada
// ---------------------------------------------------------------------------
describe("7. assinatura cancelada", () => {
  it("cancelamento agendado mantém ativa até o fim; deleted encerra", async () => {
    await assinarComSucesso();
    await agendarCancelamento(ctx, U1);
    await processarEvento(
      webhookCtx(),
      evento("customer.subscription.updated", { id: "sub_teste_1" }),
    );
    let a = (await repo.buscarAssinatura(U1, "test"))!;
    expect(lerSituacao(a)).toMatchObject({ situacao: "ativa", cancelamentoAgendado: true });

    const s = stripe.subs.get("sub_teste_1")!;
    s.status = "canceled";
    s.ended_at = agoraSeg();
    await processarEvento(
      webhookCtx(),
      evento("customer.subscription.deleted", { id: "sub_teste_1" }),
    );
    a = (await repo.buscarAssinatura(U1, "test"))!;
    expect(lerSituacao(a)).toMatchObject({ situacao: "cancelada", daAcessoPago: false });
  });

  it("cancelamento de uma assinatura antiga não derruba a atual", async () => {
    await assinarComSucesso("price_essencial", "sub_atual");
    stripe.criarAssinatura({
      id: "sub_antiga",
      customer: "cus_teste_1",
      price: "price_essencial",
      status: "canceled",
    });
    const r = await processarEvento(
      webhookCtx(),
      evento("customer.subscription.deleted", { id: "sub_antiga" }),
    );
    expect(r).toMatchObject({ resultado: "ignorado", motivo: "assinatura_antiga_encerrada" });
    const a = (await repo.buscarAssinatura(U1, "test"))!;
    expect(a.stripe_subscription_id).toBe("sub_atual");
    expect(a.status).toBe("active");
  });
});

// ---------------------------------------------------------------------------
// 8. Assinatura vencida
// ---------------------------------------------------------------------------
describe("8. assinatura vencida", () => {
  it("status active com período já encerrado não dá acesso pago", async () => {
    await criarCheckout(ctx, U1, P_ESSENCIAL);
    stripe.criarAssinatura({
      id: "sub_venc",
      customer: "cus_teste_1",
      price: "price_essencial",
      status: "active",
      fimPeriodo: agoraSeg() - 2 * DIA,
    });
    await processarEvento(
      webhookCtx(),
      evento("customer.subscription.updated", { id: "sub_venc" }),
    );
    expect(lerSituacao(await repo.buscarAssinatura(U1, "test"))).toMatchObject({
      situacao: "vencida",
      daAcessoPago: false,
    });
  });

  it("tolerância curta na virada do período (atraso do webhook de renovação)", () => {
    const base = {
      user_id: U1,
      modo: "test",
      stripe_customer_id: "cus",
      stripe_subscription_id: "sub",
      stripe_price_id: null,
      plan_id: null,
      status: "active",
      cancel_at_period_end: false,
      cancel_at: null,
      canceled_at: null,
      ended_at: null,
      current_period_start: null,
      ultima_fatura_id: null,
      ultimo_pagamento_status: null,
      ultimo_pagamento_em: null,
      sincronizado_em: new Date().toISOString(),
    } as const;
    const agora = new Date("2026-06-01T12:00:00Z");
    expect(
      lerSituacao({ ...base, current_period_end: "2026-06-01T10:00:00Z" }, agora).situacao,
    ).toBe("ativa");
    expect(
      lerSituacao({ ...base, current_period_end: "2026-06-01T05:00:00Z" }, agora).situacao,
    ).toBe("vencida");
  });
});

// ---------------------------------------------------------------------------
// 9 e 10. Upgrade e downgrade na MESMA assinatura
// ---------------------------------------------------------------------------
describe("9 e 10. troca de plano sem segunda assinatura", () => {
  it("9. upgrade altera o item da assinatura existente e cobra a diferença na hora", async () => {
    await assinarComSucesso("price_essencial");
    const sessoesAntes = stripe.sessoes.length;
    const r = await trocarPlano(ctx, U1, P_CORPORATIVO);
    expect(r).toEqual({ tipo: "upgrade", subscriptionId: "sub_teste_1" });
    expect(stripe.sessoes.length).toBe(sessoesAntes); // nenhum checkout novo
    expect(stripe.updates[0]).toMatchObject({
      id: "sub_teste_1",
      params: {
        items: [{ id: "si_sub_teste_1", price: "price_corporativo" }],
        proration_behavior: "always_invoice",
      },
    });
    await processarEvento(
      webhookCtx(),
      evento("customer.subscription.updated", { id: "sub_teste_1" }),
    );
    const a = (await repo.buscarAssinatura(U1, "test"))!;
    expect(a.stripe_subscription_id).toBe("sub_teste_1");
    expect(a.plan_id).toBe(P_CORPORATIVO);
    expect(stripe.subs.size).toBe(1);
  });

  it("10. downgrade usa crédito proporcional e mantém a mesma assinatura", async () => {
    await assinarComSucesso("price_corporativo");
    const r = await trocarPlano(ctx, U1, P_PROFISSIONAL);
    expect(r.tipo).toBe("downgrade");
    expect(stripe.updates[0].params.proration_behavior).toBe("create_prorations");
    await processarEvento(
      webhookCtx(),
      evento("customer.subscription.updated", { id: "sub_teste_1" }),
    );
    expect((await repo.buscarAssinatura(U1, "test"))!.plan_id).toBe(P_PROFISSIONAL);
    expect(stripe.subs.size).toBe(1);
  });

  it("recusa trocar para o mesmo plano ou para plano inativo", async () => {
    await assinarComSucesso("price_essencial");
    await expect(trocarPlano(ctx, U1, P_ESSENCIAL)).rejects.toMatchObject({
      codigo: "MESMO_PLANO",
    });
    await expect(trocarPlano(ctx, U1, P_INATIVO)).rejects.toMatchObject({
      codigo: "PLANO_INVALIDO",
    });
    expect(stripe.updates).toHaveLength(0);
  });

  it("segunda assinatura viva para o mesmo usuário não substitui a atual", async () => {
    await assinarComSucesso("price_essencial", "sub_atual");
    stripe.criarAssinatura({
      id: "sub_intrusa",
      customer: "cus_teste_1",
      price: "price_corporativo",
      status: "active",
    });
    const r = await processarEvento(
      webhookCtx(),
      evento("customer.subscription.created", { id: "sub_intrusa" }),
    );
    expect(r).toMatchObject({ resultado: "ignorado", motivo: "conflito_duas_assinaturas_ativas" });
    expect((await repo.buscarAssinatura(U1, "test"))!.stripe_subscription_id).toBe("sub_atual");
  });
});

// ---------------------------------------------------------------------------
// 11 e 12. Cliente sem e com assinatura
// ---------------------------------------------------------------------------
describe("11 e 12. cliente sem e com assinatura", () => {
  it("11. sem assinatura: sem acesso pago, pode assinar, não pode trocar", async () => {
    const st = await lerStatusCobranca(repo, "test", U1);
    expect(st).toMatchObject({
      situacao: "sem_assinatura",
      daAcessoPago: false,
      temAssinatura: false,
      stripeConfigurado: true,
    });
    await expect(trocarPlano(ctx, U1, P_PROFISSIONAL)).rejects.toMatchObject({
      codigo: "SEM_ASSINATURA_ATIVA",
    });
    await expect(criarCheckout(ctx, U1, P_ESSENCIAL)).resolves.toHaveProperty("url");
  });

  it("11b. Stripe não configurado: status informa, sem erro", async () => {
    const st = await lerStatusCobranca(repo, null, U1);
    expect(st).toMatchObject({ situacao: "sem_assinatura", stripeConfigurado: false, modo: null });
  });

  it("12. com assinatura ativa: novo checkout é recusado (uma assinatura por cliente)", async () => {
    await assinarComSucesso();
    const st = await lerStatusCobranca(repo, "test", U1);
    expect(st).toMatchObject({ situacao: "ativa", temAssinatura: true, planId: P_ESSENCIAL });
    const antes = stripe.sessoes.length;
    await expect(criarCheckout(ctx, U1, P_PROFISSIONAL)).rejects.toMatchObject({
      codigo: "JA_TEM_ASSINATURA",
    });
    expect(stripe.sessoes.length).toBe(antes);
  });

  it("com assinatura inadimplente também não abre um segundo checkout", async () => {
    await assinarComSucesso();
    stripe.subs.get("sub_teste_1")!.status = "past_due";
    await processarEvento(
      webhookCtx(),
      evento("customer.subscription.updated", { id: "sub_teste_1" }),
    );
    await expect(criarCheckout(ctx, U1, P_ESSENCIAL)).rejects.toMatchObject({
      codigo: "JA_TEM_ASSINATURA",
    });
  });
});

// ---------------------------------------------------------------------------
// Fronteira da FASE 2
// ---------------------------------------------------------------------------
describe("fronteira da FASE 2", () => {
  it("o webhook não identifica usuário por metadado de alguém inexistente", async () => {
    stripe.criarAssinatura({
      id: "sub_orfa",
      customer: "cus_desconhecido",
      price: "price_essencial",
      status: "active",
      userId: "99999999-9999-4999-8999-999999999999",
    });
    const r = await processarEvento(
      webhookCtx(),
      evento("customer.subscription.created", { id: "sub_orfa" }),
    );
    expect(r).toMatchObject({ resultado: "ignorado", motivo: "usuario_nao_identificado" });
    expect(repo.assinaturas.size).toBe(0);
  });

  it("tipos de evento não tratados são registrados como ignorados", async () => {
    const ev = evento("charge.refunded", { id: "ch_1" });
    expect(await processarEvento(webhookCtx(), ev)).toMatchObject({ resultado: "ignorado" });
    expect(repo.eventos.get(ev.id)?.status).toBe("ignorado");
  });
});
