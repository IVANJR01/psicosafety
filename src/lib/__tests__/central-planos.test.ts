import { describe, expect, it, beforeEach } from "vitest";
import type Stripe from "stripe";
import {
  alterarPrecoNoStripe,
  avaliarStatusStripe,
  carregarCentral,
  desvincularPreco,
  diferencas,
  editarPlano,
  erroDoBanco,
  PlanoAdminError,
  problemasDoPrice,
  testarConfiguracao,
  verificarNoStripe,
  vincularPriceId,
  type AuditoriaPlano,
  type EdicaoPlano,
  type PlanoAdmin,
  type PrecoVinculado,
  type RepoPlanosAdmin,
  type StripePlanosAdmin,
} from "../stripe/planos-admin";
import { planoDaLinha } from "../stripe/planos-admin-repo";

// Dados fictícios.
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CONSULTOR = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";

function plano(id: string, extra: Partial<PlanoAdmin> = {}): PlanoAdmin {
  return {
    id,
    nome: "Plano Teste",
    tipo: "consultor",
    preco_mensal: 297,
    max_empresas: 10,
    max_avaliacoes: 300,
    ativo: true,
    destaque: false,
    descricao: null,
    recursos: [],
    stripe_price_id_legado: null,
    updated_at: null,
    ...extra,
  };
}

/** Repositório em memória que imita as regras das funções SQL admin_*. */
class RepoMemoria implements RepoPlanosAdmin {
  planos = new Map<string, PlanoAdmin>();
  precos: (PrecoVinculado & { ativo: boolean })[] = [];
  auditoria: AuditoriaPlano[] = [];
  papeisPor: Record<string, string[]> = { [ADMIN]: ["admin"], [CONSULTOR]: ["consultor"] };
  uso: Record<string, { perfis: number; assinaturas: number }> = {};
  chamadasEscrita = 0;

  private auditar(usuario: string, planId: string, campo: string, antes: unknown, depois: unknown) {
    this.auditoria.push({
      id: this.auditoria.length + 1,
      plan_id: planId,
      plan_nome: this.planos.get(planId)?.nome ?? null,
      usuario_email: usuario === ADMIN ? "admin.ficticio@exemplo.invalid" : null,
      campo,
      valor_anterior: antes == null ? null : String(antes),
      valor_novo: depois == null ? null : String(depois),
      origem: "central_planos",
      criado_em: new Date().toISOString(),
    });
  }
  private exigirAdminBanco(usuario: string) {
    if (!this.papeisPor[usuario]?.includes("admin")) throw new Error("NAO_AUTORIZADO");
  }

  async papeis(u: string) {
    return this.papeisPor[u] ?? [];
  }
  async listarPlanos() {
    return [...this.planos.values()];
  }
  async buscarPlano(id: string) {
    return this.planos.get(id) ?? null;
  }
  async listarPrecosAtivos() {
    return this.precos.filter((p) => p.ativo);
  }
  async contarUso() {
    return this.uso;
  }
  async editarPlano(usuario: string, planId: string, patch: EdicaoPlano) {
    this.exigirAdminBanco(usuario);
    this.chamadasEscrita++;
    const atual = this.planos.get(planId)!;
    const novo = { ...atual, ...patch } as PlanoAdmin;
    for (const [k, v] of Object.entries(patch)) {
      this.auditar(usuario, planId, k, atual[k as keyof PlanoAdmin], v);
    }
    this.planos.set(planId, novo);
    return novo;
  }
  async vincularPreco(usuario: string, a: Parameters<RepoPlanosAdmin["vincularPreco"]>[1]) {
    this.exigirAdminBanco(usuario);
    this.chamadasEscrita++;
    for (const p of this.precos) if (p.plan_id === a.planId && p.modo === a.modo) p.ativo = false;
    this.precos.push({
      plan_id: a.planId,
      modo: a.modo,
      stripe_price_id: a.priceId,
      stripe_product_id: a.productId,
      valor_centavos: a.valorCentavos,
      intervalo: a.intervalo,
      intervalo_qtd: a.intervaloQtd,
      created_at: null,
      ativo: true,
    });
    this.auditar(usuario, a.planId, `stripe_price (${a.modo})`, null, a.priceId);
    if (a.atualizarPrecoExibido) {
      const p = this.planos.get(a.planId)!;
      this.auditar(usuario, a.planId, "preco_mensal", p.preco_mensal, a.valorCentavos / 100);
      this.planos.set(a.planId, { ...p, preco_mensal: a.valorCentavos / 100 });
    }
  }
  async desvincularPreco(usuario: string, planId: string, modo: string) {
    this.exigirAdminBanco(usuario);
    let n = 0;
    for (const p of this.precos)
      if (p.plan_id === planId && p.modo === modo && p.ativo) {
        p.ativo = false;
        n++;
      }
    return n;
  }
  async listarAuditoria(planId: string | null) {
    return this.auditoria.filter((a) => !planId || a.plan_id === planId);
  }
  async ultimoEventoStripe() {
    return null;
  }
}

function priceFake(extra: Partial<Stripe.Price> = {}): Stripe.Price {
  return {
    id: "price_teste123",
    object: "price",
    active: true,
    currency: "brl",
    livemode: false,
    type: "recurring",
    recurring: { interval: "month", interval_count: 1 } as Stripe.Price.Recurring,
    unit_amount: 29700,
    product: "prod_teste123",
    metadata: {},
    ...extra,
  } as Stripe.Price;
}

class StripeFake {
  prices_ = new Map<string, Stripe.Price>();
  criados: { params: Stripe.PriceCreateParams; chave?: string }[] = [];
  produtosCriados = 0;
  endpoints: Partial<Stripe.WebhookEndpoint>[] = [];
  atualizacoesDeAssinatura = 0;

  prices = {
    retrieve: (async (id: string) => {
      const p = this.prices_.get(id);
      if (!p) throw new Error("No such price");
      return p;
    }) as unknown as StripePlanosAdmin["prices"]["retrieve"],
    create: (async (params: Stripe.PriceCreateParams, opts?: { idempotencyKey?: string }) => {
      this.criados.push({ params, chave: opts?.idempotencyKey });
      const p = priceFake({
        id: `price_novo${this.criados.length}abc`,
        unit_amount: params.unit_amount ?? null,
        product: String(params.product),
        metadata: (params.metadata ?? {}) as Stripe.Metadata,
      });
      this.prices_.set(p.id, p);
      return p;
    }) as unknown as StripePlanosAdmin["prices"]["create"],
  };
  products = {
    search: (async () => ({ data: [] })) as unknown as StripePlanosAdmin["products"]["search"],
    create: (async () => {
      this.produtosCriados++;
      return { id: "prod_criado123" };
    }) as unknown as StripePlanosAdmin["products"]["create"],
  };
  webhookEndpoints = {
    list: (async () => ({
      data: this.endpoints,
    })) as unknown as StripePlanosAdmin["webhookEndpoints"]["list"],
  };
  webhooks = {
    generateTestHeaderString: ((o: { payload: string; secret: string }) =>
      `t=1,v1=${o.secret}`) as unknown as StripePlanosAdmin["webhooks"]["generateTestHeaderString"],
    constructEventAsync: (async (corpo: string, header: string, segredo: string) => {
      if (header !== `t=1,v1=${segredo}`) throw new Error("assinatura");
      return JSON.parse(corpo);
    }) as unknown as StripePlanosAdmin["webhooks"]["constructEventAsync"],
  };
}

let repo: RepoMemoria;
let stripe: StripeFake;
const deps = () => ({
  repo,
  stripe: stripe as unknown as StripePlanosAdmin,
  modo: "test" as const,
});

beforeEach(() => {
  repo = new RepoMemoria();
  stripe = new StripeFake();
  repo.planos.set(P1, plano(P1, { nome: "Consultor Starter" }));
  repo.planos.set(
    P2,
    plano(P2, {
      nome: "Empresa Essencial",
      tipo: "empresa_direta",
      preco_mensal: 197,
      ativo: false,
    }),
  );
});

describe("leitura dos planos", () => {
  it("monta resumo, status do Stripe e uso, com plano ativo e inativo", async () => {
    repo.precos.push({
      plan_id: P1,
      modo: "test",
      stripe_price_id: "price_a",
      stripe_product_id: "prod_a",
      valor_centavos: 29700,
      intervalo: "month",
      intervalo_qtd: 1,
      created_at: null,
      ativo: true,
    });
    repo.uso = { [P1]: { perfis: 1, assinaturas: 0 } };
    const c = await carregarCentral(repo, { modo: "test", segredoWebhookConfigurado: true });
    expect(c.resumo).toEqual({ total: 2, ativos: 1, inativos: 1, semStripe: 1, comAlerta: 0 });
    const [a, b] = c.planos;
    expect(a.statusStripe).toBe("configurado");
    expect(a.preco?.stripe_price_id).toBe("price_a");
    expect(a.uso.perfis).toBe(1);
    expect(b.statusStripe).toBe("nao_configurado");
    expect(b.preco).toBeNull();
    expect(b.uso).toEqual({ perfis: 0, assinaturas: 0 });
    expect(c.webhook.eventos).toContain("checkout.session.completed");
    expect(JSON.stringify(c)).not.toMatch(/whsec_|sk_test_/);
  });

  it("sem chave do Stripe mostra os Prices de teste e marca não configurado", async () => {
    const c = await carregarCentral(repo, { modo: null, segredoWebhookConfigurado: false });
    expect(c.stripeConfigurado).toBe(false);
    expect(c.modoExibicao).toBe("test");
    expect(c.webhook.segredoConfigurado).toBe(false);
  });

  it("linha do banco antes da migration (sem colunas novas) vira valores neutros", () => {
    const p = planoDaLinha({
      id: P1,
      nome: "X",
      tipo: "consultor",
      preco_mensal: "297.00",
      max_empresas: 1,
      max_avaliacoes: 1,
      ativo: true,
      stripe_price_id: null,
    });
    expect(p).toMatchObject({ preco_mensal: 297, destaque: false, descricao: null, recursos: [] });
  });
});

describe("status do Stripe", () => {
  const base = { preco_mensal: 297, stripe_price_id_legado: null };
  const preco: PrecoVinculado = {
    plan_id: P1,
    modo: "test",
    stripe_price_id: "price_a",
    stripe_product_id: "prod_a",
    valor_centavos: 29700,
    intervalo: "month",
    intervalo_qtd: 1,
    created_at: null,
  };
  it("Price ID vazio → não configurado", () => {
    expect(avaliarStatusStripe(base, null).status).toBe("nao_configurado");
  });
  it("Price ID legado sem vínculo é avisado", () => {
    const r = avaliarStatusStripe({ ...base, stripe_price_id_legado: "price_velho" }, null);
    expect(r.alertas.join()).toContain("price_velho");
  });
  it("Price ID preenchido com mesmo valor → configurado", () => {
    expect(avaliarStatusStripe(base, preco).status).toBe("configurado");
  });
  it("preço exibido diferente do Stripe → requer atenção", () => {
    const r = avaliarStatusStripe({ ...base, preco_mensal: 299 }, preco);
    expect(r.status).toBe("atencao");
    expect(r.alertas[0]).toContain("não corresponde");
  });
  it("verificação no Stripe falhou → inválido", () => {
    const r = avaliarStatusStripe(base, preco, {
      ok: false,
      problemas: ["arquivado"],
      verificadoEm: "",
    });
    expect(r.status).toBe("invalido");
  });
});

describe("autorização", () => {
  it("conta de empresa (sem papel admin) não acessa a Central de Planos", async () => {
    const EMPRESA = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    const esperado = { codigo: "NAO_AUTORIZADO" };
    await expect(editarPlano(repo, EMPRESA, P1, { max_avaliacoes: 9999 })).rejects.toMatchObject(
      esperado,
    );
    await expect(
      vincularPriceId(deps(), EMPRESA, P1, "price_teste123", false),
    ).rejects.toMatchObject(esperado);
    await expect(alterarPrecoNoStripe(deps(), EMPRESA, P1, 349)).rejects.toMatchObject(esperado);
    expect(repo.chamadasEscrita).toBe(0);
    expect(stripe.criados).toHaveLength(0);
  });

  it("consultor não edita, não vincula, não altera preço, não desvincula, não testa", async () => {
    const esperado = { codigo: "NAO_AUTORIZADO" };
    await expect(editarPlano(repo, CONSULTOR, P1, { max_avaliacoes: 9999 })).rejects.toMatchObject(
      esperado,
    );
    await expect(
      vincularPriceId(deps(), CONSULTOR, P1, "price_teste123", false),
    ).rejects.toMatchObject(esperado);
    await expect(alterarPrecoNoStripe(deps(), CONSULTOR, P1, 349)).rejects.toMatchObject(esperado);
    await expect(desvincularPreco(deps(), CONSULTOR, P1)).rejects.toMatchObject(esperado);
    await expect(verificarNoStripe(deps(), CONSULTOR)).rejects.toMatchObject(esperado);
    await expect(
      testarConfiguracao({
        ...deps(),
        userId: CONSULTOR,
        erroChave: null,
        segredoWebhook: "whsec_x",
      }),
    ).rejects.toMatchObject(esperado);
    expect(repo.chamadasEscrita).toBe(0);
    expect(stripe.criados).toHaveLength(0);
    expect(repo.planos.get(P1)!.max_avaliacoes).toBe(300);
  });
  it("usuário sem papel é recusado", async () => {
    await expect(
      editarPlano(repo, "99999999-9999-4999-8999-999999999999", P1, { ativo: false }),
    ).rejects.toBeInstanceOf(PlanoAdminError);
  });
});

describe("edição", () => {
  it("atualiza limites e grava auditoria só dos campos alterados", async () => {
    const r = await editarPlano(repo, ADMIN, P1, {
      max_empresas: 20,
      max_avaliacoes: 300,
      nome: "Consultor Starter",
    });
    expect(r.alteracoes.map((a) => a.campo)).toEqual(["max_empresas"]);
    expect(repo.planos.get(P1)!.max_empresas).toBe(20);
    expect(repo.auditoria).toHaveLength(1);
    expect(repo.auditoria[0]).toMatchObject({
      campo: "max_empresas",
      valor_anterior: "10",
      valor_novo: "20",
      usuario_email: "admin.ficticio@exemplo.invalid",
    });
  });
  it("ativar/desativar, destaque, descrição e recursos", async () => {
    await editarPlano(repo, ADMIN, P2, {
      ativo: true,
      destaque: true,
      descricao: "Para uma empresa",
      recursos: ["Relatório AEP"],
    });
    expect(repo.planos.get(P2)).toMatchObject({
      ativo: true,
      destaque: true,
      descricao: "Para uma empresa",
      recursos: ["Relatório AEP"],
    });
  });
  it("descrição vazia vira nula", () => {
    expect(diferencas(plano(P1, { descricao: "x" }), { descricao: "  " })).toEqual([
      { campo: "descricao", antes: "x", depois: null },
    ]);
  });
  it.each([
    [{ max_empresas: 0 }],
    [{ max_avaliacoes: 1.5 }],
    [{ preco_mensal: -1 }],
    [{ preco_mensal: 10.123 }],
    [{ nome: "x" }],
    [{ tipo: "admin" }],
    [{ recursos: Array(13).fill("a") }],
    [{ campo_inventado: 1 }],
  ])("recusa dados inválidos %j", async (entrada) => {
    await expect(editarPlano(repo, ADMIN, P1, entrada)).rejects.toMatchObject({
      codigo: "DADOS_INVALIDOS",
    });
    expect(repo.chamadasEscrita).toBe(0);
  });
  it("sem alterações não grava", async () => {
    await expect(editarPlano(repo, ADMIN, P1, { max_avaliacoes: 300 })).rejects.toMatchObject({
      codigo: "SEM_ALTERACOES",
    });
  });
  it("plano inexistente", async () => {
    await expect(
      editarPlano(repo, ADMIN, "33333333-3333-4333-8333-333333333333", { ativo: false }),
    ).rejects.toMatchObject({ codigo: "PLANO_NAO_ENCONTRADO" });
  });
  it("preço sem Price no Stripe pode mudar", async () => {
    await editarPlano(repo, ADMIN, P1, { preco_mensal: 299.9 });
    expect(repo.planos.get(P1)!.preco_mensal).toBe(299.9);
  });
  it("preço com Price ativo não muda pela edição comum", async () => {
    repo.precos.push({
      plan_id: P1,
      modo: "test",
      stripe_price_id: "price_a",
      stripe_product_id: "prod_a",
      valor_centavos: 29700,
      intervalo: "month",
      intervalo_qtd: 1,
      created_at: null,
      ativo: true,
    });
    await expect(editarPlano(repo, ADMIN, P1, { preco_mensal: 349 })).rejects.toMatchObject({
      codigo: "PRECO_VINCULADO_AO_STRIPE",
    });
    expect(repo.planos.get(P1)!.preco_mensal).toBe(297);
  });
  it("traduz erros do banco sem vazar detalhes", () => {
    expect(erroDoBanco("ERROR: ULTIMO_PLANO_ATIVO: ...").message).toContain("único plano ativo");
    expect(erroDoBanco("algo interno com segredo").message).toBe("O banco recusou a alteração.");
  });
});

describe("Price ID", () => {
  it("vincula Price válido conferido no Stripe; Product ID vem do Price", async () => {
    stripe.prices_.set("price_teste123", priceFake());
    const r = await vincularPriceId(deps(), ADMIN, P1, " price_teste123 ", false);
    expect(r).toEqual({
      priceId: "price_teste123",
      valorCentavos: 29700,
      precoExibidoAtualizado: false,
    });
    const ativo = repo.precos.find((p) => p.ativo)!;
    expect(ativo.stripe_product_id).toBe("prod_teste123");
    expect(repo.auditoria.some((a) => a.campo === "stripe_price (test)")).toBe(true);
  });
  it("formato inválido não consulta o Stripe", async () => {
    await expect(vincularPriceId(deps(), ADMIN, P1, "prod_123", false)).rejects.toMatchObject({
      codigo: "PRICE_INVALIDO",
    });
  });
  it("Price inexistente no Stripe", async () => {
    await expect(
      vincularPriceId(deps(), ADMIN, P1, "price_naoexiste", false),
    ).rejects.toMatchObject({ codigo: "PRICE_INVALIDO" });
  });
  it.each([
    ["live", { livemode: true }],
    ["arquivado", { active: false }],
    ["moeda", { currency: "usd" }],
    ["anual", { recurring: { interval: "year", interval_count: 1 } as Stripe.Price.Recurring }],
    ["avulso", { type: "one_time", recurring: null }],
    ["outro plano", { metadata: { plan_id: P2 } }],
  ])("recusa Price %s", async (_n, extra) => {
    stripe.prices_.set("price_teste123", priceFake(extra as Partial<Stripe.Price>));
    await expect(vincularPriceId(deps(), ADMIN, P1, "price_teste123", true)).rejects.toMatchObject({
      codigo: "PRICE_INVALIDO",
    });
    expect(repo.chamadasEscrita).toBe(0);
  });
  it("valor divergente exige confirmação; com ela o preço exibido acompanha o Stripe", async () => {
    stripe.prices_.set("price_teste123", priceFake({ unit_amount: 34900 }));
    await expect(vincularPriceId(deps(), ADMIN, P1, "price_teste123", false)).rejects.toMatchObject(
      { codigo: "PRECO_DIVERGE_DO_STRIPE" },
    );
    const r = await vincularPriceId(deps(), ADMIN, P1, "price_teste123", true);
    expect(r.precoExibidoAtualizado).toBe(true);
    expect(repo.planos.get(P1)!.preco_mensal).toBe(349);
  });
  it("sem chave do Stripe não vincula", async () => {
    await expect(
      vincularPriceId({ repo, stripe: null, modo: null }, ADMIN, P1, "price_teste123", false),
    ).rejects.toMatchObject({ codigo: "STRIPE_NAO_CONFIGURADO" });
  });
  it("desvincular mantém a linha no histórico", async () => {
    stripe.prices_.set("price_teste123", priceFake());
    await vincularPriceId(deps(), ADMIN, P1, "price_teste123", false);
    expect(await desvincularPreco(deps(), ADMIN, P1)).toEqual({ desvinculados: 1 });
    expect(repo.precos).toHaveLength(1);
    expect(repo.precos[0].ativo).toBe(false);
  });
});

describe("alterar preço no Stripe", () => {
  beforeEach(() => {
    repo.precos.push({
      plan_id: P1,
      modo: "test",
      stripe_price_id: "price_antigo1",
      stripe_product_id: "prod_a",
      valor_centavos: 29700,
      intervalo: "month",
      intervalo_qtd: 1,
      created_at: null,
      ativo: true,
    });
    repo.uso = { [P1]: { perfis: 1, assinaturas: 2 } };
  });
  it("cria Price novo no mesmo Product, preserva o antigo e não mexe em assinaturas", async () => {
    const r = await alterarPrecoNoStripe(deps(), ADMIN, P1, 349);
    expect(stripe.criados).toHaveLength(1);
    expect(stripe.criados[0].params).toMatchObject({
      product: "prod_a",
      currency: "brl",
      unit_amount: 34900,
      recurring: { interval: "month", interval_count: 1 },
      metadata: { plan_id: P1 },
    });
    expect(stripe.criados[0].chave).toContain("price_antigo1");
    expect(r).toMatchObject({
      priceAnterior: "price_antigo1",
      valorCentavos: 34900,
      assinaturasNoPrecoAnterior: 2,
    });
    expect(repo.precos.map((p) => [p.stripe_price_id, p.ativo])).toEqual([
      ["price_antigo1", false],
      [r.priceId, true],
    ]);
    expect(repo.planos.get(P1)!.preco_mensal).toBe(349);
    expect(stripe.atualizacoesDeAssinatura).toBe(0);
    // O StripeFake nem tem subscriptions: qualquer tentativa de mexer em assinatura quebraria.
    expect("subscriptions" in stripe).toBe(false);
  });
  it("plano sem Product: cria o Product com chave de idempotência", async () => {
    const r = await alterarPrecoNoStripe(deps(), ADMIN, P2, 249);
    expect(stripe.produtosCriados).toBe(1);
    expect(stripe.criados[0].params.product).toBe("prod_criado123");
    expect(r.priceAnterior).toBeNull();
    expect(r.assinaturasNoPrecoAnterior).toBe(0);
  });
  it("recusa preço igual, zero e com mais de 2 casas", async () => {
    await expect(alterarPrecoNoStripe(deps(), ADMIN, P1, 297)).rejects.toMatchObject({
      codigo: "MESMO_PRECO",
    });
    await expect(alterarPrecoNoStripe(deps(), ADMIN, P1, 0)).rejects.toMatchObject({
      codigo: "DADOS_INVALIDOS",
    });
    await expect(alterarPrecoNoStripe(deps(), ADMIN, P1, 10.555)).rejects.toMatchObject({
      codigo: "DADOS_INVALIDOS",
    });
    expect(stripe.criados).toHaveLength(0);
  });
  it("auditoria registra o novo Price e o preço exibido", async () => {
    await alterarPrecoNoStripe(deps(), ADMIN, P1, 349);
    const campos = repo.auditoria.map((a) => a.campo);
    expect(campos).toEqual(["stripe_price (test)", "preco_mensal"]);
    expect(repo.auditoria[1]).toMatchObject({ valor_anterior: "297", valor_novo: "349" });
  });
});

describe("verificação e teste de configuração", () => {
  it("verificar marca inválido quando o Price some ou foi arquivado no Stripe", async () => {
    repo.precos.push({
      plan_id: P1,
      modo: "test",
      stripe_price_id: "price_teste123",
      stripe_product_id: "prod_teste123",
      valor_centavos: 29700,
      intervalo: "month",
      intervalo_qtd: 1,
      created_at: null,
      ativo: true,
    });
    stripe.prices_.set("price_teste123", priceFake());
    expect((await verificarNoStripe(deps(), ADMIN))[P1].status).toBe("configurado");
    stripe.prices_.set("price_teste123", priceFake({ active: false }));
    expect((await verificarNoStripe(deps(), ADMIN))[P1].status).toBe("invalido");
    stripe.prices_.clear();
    expect((await verificarNoStripe(deps(), ADMIN))[P1].problemas[0]).toContain("não encontrado");
  });
  it("problemasDoPrice detecta valor e Product diferentes do registrado", () => {
    const p = problemasDoPrice(priceFake(), "test", {
      valorCentavos: 19700,
      productId: "prod_outro",
    });
    expect(p).toHaveLength(2);
  });
  it("testar configuração: ok com endpoint completo e nunca devolve o segredo", async () => {
    stripe.endpoints = [
      {
        url: "https://x.invalid/api/public/stripe-webhook",
        status: "enabled",
        enabled_events: ["*"],
      },
    ];
    const itens = await testarConfiguracao({
      ...deps(),
      userId: ADMIN,
      erroChave: null,
      segredoWebhook: "whsec_ficticio",
    });
    expect(itens.find((i) => i.id === "chave")!.status).toBe("ok");
    expect(itens.find((i) => i.id === "segredo")!.status).toBe("ok");
    expect(itens.find((i) => i.id === "endpoint")!.status).toBe("ok");
    expect(JSON.stringify(itens)).not.toContain("whsec_ficticio");
  });
  it("testar configuração: aponta eventos faltando e ausência de chave/segredo", async () => {
    stripe.endpoints = [
      {
        url: "https://x.invalid/api/public/stripe-webhook",
        status: "enabled",
        enabled_events: ["invoice.paid"],
      },
    ];
    const itens = await testarConfiguracao({
      ...deps(),
      userId: ADMIN,
      erroChave: null,
      segredoWebhook: null,
    });
    expect(itens.find((i) => i.id === "segredo")!.status).toBe("erro");
    expect(itens.find((i) => i.id === "endpoint")!.detalhe).toContain("checkout.session.completed");
    const semChave = await testarConfiguracao({
      repo,
      userId: ADMIN,
      stripe: null,
      modo: null,
      erroChave: "Sem chave.",
      segredoWebhook: null,
    });
    expect(semChave.find((i) => i.id === "chave")!.status).toBe("erro");
  });
});
