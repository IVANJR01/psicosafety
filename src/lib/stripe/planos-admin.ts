/**
 * Central de Planos e Stripe — regras do servidor.
 *
 * Arquitetura (o que já existia e é reaproveitado):
 *   - `plans` guarda o que o PsicoSafety EXIBE e os limites (preco_mensal,
 *     max_empresas, max_avaliacoes, ativo...).
 *   - `plan_stripe_prices` (Fase 2) guarda o Price do Stripe que o checkout
 *     COBRA, por modo (test/live). Só um Price ativo por plano e modo.
 *   - O checkout usa SEMPRE o Price ativo de `plan_stripe_prices`; o navegador
 *     nunca informa preço. A coluna `plans.stripe_price_id` é legada e não é
 *     usada pelo checkout.
 *
 * Consequência para o preço:
 *   - Prices do Stripe são imutáveis. Mudar o preço = criar um Price novo,
 *     ligá-lo ao plano e desativar (nunca apagar) o anterior.
 *   - Assinaturas existentes continuam no Price em que foram feitas; nada aqui
 *     altera assinatura de ninguém.
 *   - Com Price ativo, o preço exibido só muda junto com o Price (o banco
 *     recusa divergência). Sem Price, o preço é só configuração local.
 *
 * Toda escrita passa pelas funções SQL admin_* (service_role), que revalidam o
 * papel admin e alimentam a auditoria por gatilho.
 */
import type Stripe from "stripe";
import { z } from "zod";
import type { ModoStripe } from "./config";
import { EVENTOS_TRATADOS, verificarEvento, type StripeWebhookDeps } from "./webhook";

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------
export const TIPOS_PLANO = ["consultor", "empresa_direta"] as const;
export type TipoPlano = (typeof TIPOS_PLANO)[number];

export type PlanoAdmin = {
  id: string;
  nome: string;
  tipo: string;
  preco_mensal: number;
  max_empresas: number;
  max_avaliacoes: number;
  ativo: boolean;
  destaque: boolean;
  descricao: string | null;
  recursos: string[];
  /** Coluna antiga plans.stripe_price_id — não usada pelo checkout. */
  stripe_price_id_legado: string | null;
  updated_at: string | null;
};

export type PrecoVinculado = {
  plan_id: string;
  modo: ModoStripe;
  stripe_price_id: string;
  stripe_product_id: string;
  valor_centavos: number;
  intervalo: string;
  intervalo_qtd: number;
  created_at: string | null;
};

export type UsoPlano = { perfis: number; assinaturas: number };

export type AuditoriaPlano = {
  id: number;
  plan_id: string;
  plan_nome: string | null;
  usuario_email: string | null;
  campo: string;
  valor_anterior: string | null;
  valor_novo: string | null;
  origem: string;
  criado_em: string;
};

export type VerificacaoPreco = { ok: boolean; problemas: string[]; verificadoEm: string };

export type StatusStripePlano = "configurado" | "nao_configurado" | "atencao" | "invalido";

export type CodigoPlanoAdmin =
  | "NAO_AUTORIZADO"
  | "PLANO_NAO_ENCONTRADO"
  | "DADOS_INVALIDOS"
  | "SEM_ALTERACOES"
  | "PRECO_VINCULADO_AO_STRIPE"
  | "PRECO_DIVERGE_DO_STRIPE"
  | "STRIPE_NAO_CONFIGURADO"
  | "PRICE_INVALIDO"
  | "MESMO_PRECO"
  | "REGRA_DO_BANCO";

export class PlanoAdminError extends Error {
  constructor(
    readonly codigo: CodigoPlanoAdmin,
    message: string,
  ) {
    super(message);
    this.name = "PlanoAdminError";
  }
}

// ---------------------------------------------------------------------------
// Dependências
// ---------------------------------------------------------------------------
export interface RepoPlanosAdmin {
  papeis(userId: string): Promise<string[]>;
  listarPlanos(): Promise<PlanoAdmin[]>;
  buscarPlano(id: string): Promise<PlanoAdmin | null>;
  /** Prices ativos de todos os modos. */
  listarPrecosAtivos(): Promise<PrecoVinculado[]>;
  contarUso(): Promise<Record<string, UsoPlano>>;
  editarPlano(usuario: string, planId: string, patch: EdicaoPlano): Promise<PlanoAdmin>;
  vincularPreco(
    usuario: string,
    a: {
      planId: string;
      modo: ModoStripe;
      productId: string;
      priceId: string;
      valorCentavos: number;
      intervalo: string;
      intervaloQtd: number;
      atualizarPrecoExibido: boolean;
    },
  ): Promise<void>;
  desvincularPreco(usuario: string, planId: string, modo: ModoStripe): Promise<number>;
  listarAuditoria(planId: string | null, limite: number): Promise<AuditoriaPlano[]>;
  ultimoEventoStripe(): Promise<{
    id: string;
    tipo: string;
    status: string;
    recebido_em: string;
  } | null>;
}

export type StripePlanosAdmin = {
  prices: {
    retrieve: Stripe["prices"]["retrieve"];
    create: Stripe["prices"]["create"];
  };
  products: {
    create: Stripe["products"]["create"];
    search: Stripe["products"]["search"];
  };
  webhookEndpoints: { list: Stripe["webhookEndpoints"]["list"] };
  webhooks: StripeWebhookDeps["webhooks"] & {
    generateTestHeaderString: Stripe["webhooks"]["generateTestHeaderString"];
  };
};

// ---------------------------------------------------------------------------
// Autorização
// ---------------------------------------------------------------------------
export async function exigirAdmin(repo: RepoPlanosAdmin, userId: string): Promise<void> {
  const papeis = await repo.papeis(userId);
  if (!papeis.includes("admin")) {
    throw new PlanoAdminError("NAO_AUTORIZADO", "Restrito ao perfil Administrador.");
  }
}

// ---------------------------------------------------------------------------
// Validação da edição
// ---------------------------------------------------------------------------
const reais = z
  .number()
  .finite()
  .min(0, "O preço não pode ser negativo.")
  .max(1_000_000, "Preço acima do permitido.")
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, "Use no máximo 2 casas decimais.");

export const edicaoPlanoSchema = z
  .object({
    nome: z.string().trim().min(2, "Nome muito curto.").max(80, "Nome muito longo."),
    // null = catálogo comercial (vale para qualquer tipo de conta).
    tipo: z.enum(TIPOS_PLANO).nullable(),
    preco_mensal: reais,
    max_empresas: z.number().int("Use um número inteiro.").min(1).max(1_000_000),
    max_avaliacoes: z.number().int("Use um número inteiro.").min(1).max(10_000_000),
    ativo: z.boolean(),
    destaque: z.boolean(),
    descricao: z.string().trim().max(500, "Descrição acima de 500 caracteres.").nullable(),
    recursos: z
      .array(z.string().trim().min(1).max(120, "Recurso acima de 120 caracteres."))
      .max(12, "No máximo 12 recursos."),
  })
  .partial()
  .strict();

export type EdicaoPlano = z.infer<typeof edicaoPlanoSchema>;

export type Alteracao = { campo: keyof EdicaoPlano; antes: unknown; depois: unknown };

const iguais = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Só os campos que realmente mudam, para gravar e para mostrar antes de salvar. */
export function diferencas(plano: PlanoAdmin, edicao: EdicaoPlano): Alteracao[] {
  const out: Alteracao[] = [];
  for (const campo of Object.keys(edicao) as (keyof EdicaoPlano)[]) {
    let depois = edicao[campo];
    if (campo === "descricao" && typeof depois === "string" && depois.trim() === "") depois = null;
    // Tipo vazio na tela e NULL no banco são o mesmo "catálogo comercial".
    const antes = campo === "tipo" && plano.tipo === "" ? null : plano[campo];
    if (!iguais(antes, depois)) out.push({ campo, antes, depois });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Situação do Stripe por plano
// ---------------------------------------------------------------------------
export const centavos = (reaisValor: number) => Math.round(reaisValor * 100);
export const formatarReais = (c: number) =>
  (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function avaliarStatusStripe(
  plano: Pick<PlanoAdmin, "preco_mensal" | "stripe_price_id_legado">,
  preco: PrecoVinculado | null,
  verificacao?: VerificacaoPreco | null,
): { status: StatusStripePlano; alertas: string[] } {
  if (preco && verificacao && !verificacao.ok) {
    return { status: "invalido", alertas: verificacao.problemas };
  }
  if (!preco) {
    const alertas = ["Stripe não configurado: este plano não pode ser assinado."];
    if (plano.stripe_price_id_legado) {
      alertas.push(
        `Há um Price ID antigo (${plano.stripe_price_id_legado}) na coluna legada, que o checkout não usa. Vincule-o pela Central para que passe a valer.`,
      );
    }
    return { status: "nao_configurado", alertas };
  }
  const alertas: string[] = [];
  if (centavos(plano.preco_mensal) !== preco.valor_centavos) {
    alertas.push(
      `Preço exibido no sistema (${formatarReais(centavos(plano.preco_mensal))}) não corresponde ao preço do Stripe (${formatarReais(preco.valor_centavos)}).`,
    );
  }
  if (preco.intervalo !== "month" || preco.intervalo_qtd !== 1) {
    alertas.push("O Price vinculado não é mensal, mas o sistema exibe preço mensal.");
  }
  return { status: alertas.length ? "atencao" : "configurado", alertas };
}

// ---------------------------------------------------------------------------
// Leitura da Central
// ---------------------------------------------------------------------------
export type PlanoCentral = PlanoAdmin & {
  preco: PrecoVinculado | null;
  statusStripe: StatusStripePlano;
  alertas: string[];
  uso: UsoPlano;
};

export type CentralPlanos = {
  modo: ModoStripe | null;
  /** Modo dos Prices mostrados: o da chave ou, sem chave, "test" (única fase liberada). */
  modoExibicao: ModoStripe;
  stripeConfigurado: boolean;
  planos: PlanoCentral[];
  resumo: { total: number; ativos: number; inativos: number; semStripe: number; comAlerta: number };
  webhook: {
    endpoint: string;
    segredoConfigurado: boolean;
    eventos: string[];
    ultimoEvento: { tipo: string; status: string; recebido_em: string } | null;
  };
};

export async function carregarCentral(
  repo: RepoPlanosAdmin,
  ambiente: { modo: ModoStripe | null; segredoWebhookConfigurado: boolean },
): Promise<CentralPlanos> {
  const modoExibicao: ModoStripe = ambiente.modo ?? "test";
  const [planos, precos, uso, ultimo] = await Promise.all([
    repo.listarPlanos(),
    repo.listarPrecosAtivos(),
    repo.contarUso(),
    repo.ultimoEventoStripe(),
  ]);
  const doModo = new Map(
    precos.filter((p) => p.modo === modoExibicao).map((p) => [p.plan_id, p] as const),
  );
  const lista: PlanoCentral[] = planos.map((p) => {
    const preco = doModo.get(p.id) ?? null;
    const s = avaliarStatusStripe(p, preco);
    return {
      ...p,
      preco,
      statusStripe: s.status,
      alertas: s.alertas,
      uso: uso[p.id] ?? { perfis: 0, assinaturas: 0 },
    };
  });
  return {
    modo: ambiente.modo,
    modoExibicao,
    stripeConfigurado: !!ambiente.modo,
    planos: lista,
    resumo: {
      total: lista.length,
      ativos: lista.filter((p) => p.ativo).length,
      inativos: lista.filter((p) => !p.ativo).length,
      semStripe: lista.filter((p) => p.statusStripe === "nao_configurado").length,
      comAlerta: lista.filter((p) => p.statusStripe === "atencao" || p.statusStripe === "invalido")
        .length,
    },
    webhook: {
      endpoint: "/api/public/stripe-webhook",
      segredoConfigurado: ambiente.segredoWebhookConfigurado,
      eventos: [...EVENTOS_TRATADOS],
      ultimoEvento: ultimo
        ? { tipo: ultimo.tipo, status: ultimo.status, recebido_em: ultimo.recebido_em }
        : null,
    },
  };
}

// ---------------------------------------------------------------------------
// Edição
// ---------------------------------------------------------------------------
export async function editarPlano(
  repo: RepoPlanosAdmin,
  userId: string,
  planId: string,
  entrada: unknown,
): Promise<{ plano: PlanoAdmin; alteracoes: Alteracao[] }> {
  await exigirAdmin(repo, userId);
  const parse = edicaoPlanoSchema.safeParse(entrada);
  if (!parse.success) {
    throw new PlanoAdminError(
      "DADOS_INVALIDOS",
      parse.error.issues.map((i) => i.message).join(" "),
    );
  }
  const plano = await repo.buscarPlano(planId);
  if (!plano) throw new PlanoAdminError("PLANO_NAO_ENCONTRADO", "Plano não encontrado.");

  const alteracoes = diferencas(plano, parse.data);
  if (alteracoes.length === 0) {
    throw new PlanoAdminError("SEM_ALTERACOES", "Nenhuma alteração para salvar.");
  }

  const mudaPreco = alteracoes.find((a) => a.campo === "preco_mensal");
  if (mudaPreco) {
    const vinculados = (await repo.listarPrecosAtivos()).filter((p) => p.plan_id === planId);
    const novo = centavos(Number(mudaPreco.depois));
    if (vinculados.some((p) => p.valor_centavos !== novo)) {
      throw new PlanoAdminError(
        "PRECO_VINCULADO_AO_STRIPE",
        'Este plano já tem um Price ativo no Stripe. Para mudar o preço use "Alterar preço no Stripe", que cria um Price novo e mantém o anterior no histórico.',
      );
    }
  }

  const patch = Object.fromEntries(alteracoes.map((a) => [a.campo, a.depois])) as EdicaoPlano;
  const atualizado = await repo.editarPlano(userId, planId, patch);
  return { plano: atualizado, alteracoes };
}

// ---------------------------------------------------------------------------
// Stripe: vincular, alterar preço, desvincular, verificar
// ---------------------------------------------------------------------------
function exigirModo(modo: ModoStripe | null): ModoStripe {
  if (!modo) {
    throw new PlanoAdminError(
      "STRIPE_NAO_CONFIGURADO",
      "Stripe não configurado neste ambiente (falta a chave de teste no servidor).",
    );
  }
  return modo;
}

/** Confere um Price no próprio Stripe. Não confia no que foi digitado. */
export function problemasDoPrice(
  price: Stripe.Price,
  modo: ModoStripe,
  esperado?: { planId?: string; valorCentavos?: number; productId?: string },
): string[] {
  const p: string[] = [];
  if (price.livemode !== (modo === "live")) {
    p.push(
      `O Price é do modo ${price.livemode ? "live" : "teste"}, mas o sistema está em ${modo}.`,
    );
  }
  if (!price.active) p.push("O Price está arquivado no Stripe.");
  if (price.currency !== "brl") p.push(`Moeda ${price.currency.toUpperCase()} (esperado BRL).`);
  if (price.type !== "recurring" || !price.recurring) p.push("O Price não é recorrente.");
  else if (price.recurring.interval !== "month" || price.recurring.interval_count !== 1) {
    p.push("O Price não é mensal.");
  }
  if (price.unit_amount == null) p.push("O Price não tem valor fixo.");
  const planoMeta = price.metadata?.plan_id;
  if (esperado?.planId && planoMeta && planoMeta !== esperado.planId) {
    p.push("O Price foi criado para outro plano (metadata.plan_id).");
  }
  if (esperado?.valorCentavos != null && price.unit_amount !== esperado.valorCentavos) {
    p.push(
      `Valor no Stripe (${formatarReais(price.unit_amount ?? 0)}) diferente do registrado (${formatarReais(esperado.valorCentavos)}).`,
    );
  }
  const produto = typeof price.product === "string" ? price.product : price.product?.id;
  if (esperado?.productId && produto !== esperado.productId) {
    p.push("O Price pertence a outro Product no Stripe.");
  }
  return p;
}

async function buscarPrice(stripe: StripePlanosAdmin, priceId: string): Promise<Stripe.Price> {
  try {
    return await stripe.prices.retrieve(priceId);
  } catch {
    throw new PlanoAdminError("PRICE_INVALIDO", `Price ${priceId} não encontrado no Stripe.`);
  }
}

export async function vincularPriceId(
  deps: { repo: RepoPlanosAdmin; stripe: StripePlanosAdmin | null; modo: ModoStripe | null },
  userId: string,
  planId: string,
  priceIdBruto: string,
  usarValorDoStripe: boolean,
): Promise<{ priceId: string; valorCentavos: number; precoExibidoAtualizado: boolean }> {
  await exigirAdmin(deps.repo, userId);
  const modo = exigirModo(deps.modo);
  const priceId = priceIdBruto.trim();
  if (!/^price_[A-Za-z0-9]{6,}$/.test(priceId)) {
    throw new PlanoAdminError("PRICE_INVALIDO", "Price ID em formato inválido (price_...).");
  }
  const plano = await deps.repo.buscarPlano(planId);
  if (!plano) throw new PlanoAdminError("PLANO_NAO_ENCONTRADO", "Plano não encontrado.");

  const price = await buscarPrice(deps.stripe!, priceId);
  const problemas = problemasDoPrice(price, modo, { planId });
  if (problemas.length) throw new PlanoAdminError("PRICE_INVALIDO", problemas.join(" "));

  const valor = price.unit_amount!;
  const diverge = valor !== centavos(plano.preco_mensal);
  if (diverge && !usarValorDoStripe) {
    throw new PlanoAdminError(
      "PRECO_DIVERGE_DO_STRIPE",
      `O Price cobra ${formatarReais(valor)}, mas o plano exibe ${formatarReais(centavos(plano.preco_mensal))}. Marque "usar o valor do Stripe como preço exibido" ou use "Alterar preço no Stripe".`,
    );
  }
  const productId = typeof price.product === "string" ? price.product : price.product.id;
  await deps.repo.vincularPreco(userId, {
    planId,
    modo,
    productId,
    priceId,
    valorCentavos: valor,
    intervalo: price.recurring!.interval,
    intervaloQtd: price.recurring!.interval_count,
    atualizarPrecoExibido: diverge,
  });
  return { priceId, valorCentavos: valor, precoExibidoAtualizado: diverge };
}

async function produtoDoPlano(
  stripe: StripePlanosAdmin,
  plano: PlanoAdmin,
  atual: PrecoVinculado | null,
): Promise<string> {
  if (atual) return atual.stripe_product_id;
  const busca = await stripe.products.search({
    query: `metadata['plan_id']:'${plano.id}' AND active:'true'`,
  });
  if (busca.data[0]) return busca.data[0].id;
  const criado = await stripe.products.create(
    { name: `PsicoSafety - ${plano.nome}`, metadata: { plan_id: plano.id, app: "psicosafety" } },
    { idempotencyKey: `psicosafety-produto-${plano.id}` },
  );
  return criado.id;
}

/**
 * Cria um Price NOVO no Stripe com o novo valor e o liga ao plano. O Price
 * anterior fica desativado no PsicoSafety (histórico) e intocado no Stripe;
 * assinaturas existentes continuam nele.
 */
export async function alterarPrecoNoStripe(
  deps: { repo: RepoPlanosAdmin; stripe: StripePlanosAdmin | null; modo: ModoStripe | null },
  userId: string,
  planId: string,
  novoPrecoReais: number,
): Promise<{
  priceId: string;
  priceAnterior: string | null;
  valorCentavos: number;
  assinaturasNoPrecoAnterior: number;
}> {
  await exigirAdmin(deps.repo, userId);
  const modo = exigirModo(deps.modo);
  const v = reais.safeParse(novoPrecoReais);
  if (!v.success || novoPrecoReais <= 0) {
    throw new PlanoAdminError(
      "DADOS_INVALIDOS",
      "Informe um preço maior que zero, com até 2 casas.",
    );
  }
  const novo = centavos(novoPrecoReais);
  const plano = await deps.repo.buscarPlano(planId);
  if (!plano) throw new PlanoAdminError("PLANO_NAO_ENCONTRADO", "Plano não encontrado.");

  const precos = await deps.repo.listarPrecosAtivos();
  const atual = precos.find((p) => p.plan_id === planId && p.modo === modo) ?? null;
  if (atual && atual.valor_centavos === novo) {
    throw new PlanoAdminError("MESMO_PRECO", "Este já é o preço cobrado no Stripe.");
  }
  if (precos.some((p) => p.plan_id === planId && p.modo !== modo && p.valor_centavos !== novo)) {
    throw new PlanoAdminError(
      "PRECO_VINCULADO_AO_STRIPE",
      "O plano tem Price ativo em outro modo com outro valor; ajuste-o primeiro.",
    );
  }

  const stripe = deps.stripe!;
  const productId = await produtoDoPlano(stripe, plano, atual);
  const price = await stripe.prices.create(
    {
      product: productId,
      currency: "brl",
      unit_amount: novo,
      recurring: { interval: "month", interval_count: 1 },
      nickname: `${plano.nome} — ${formatarReais(novo)}/mês`,
      metadata: { plan_id: plano.id, app: "psicosafety" },
    },
    // Repetir o clique (ou repetir depois de uma falha no banco) não cria um 2º Price.
    {
      idempotencyKey: `psicosafety-preco-${modo}-${plano.id}-${novo}-${atual?.stripe_price_id ?? "inicial"}`,
    },
  );
  await deps.repo.vincularPreco(userId, {
    planId,
    modo,
    productId,
    priceId: price.id,
    valorCentavos: novo,
    intervalo: "month",
    intervaloQtd: 1,
    atualizarPrecoExibido: true,
  });
  const uso = await deps.repo.contarUso();
  return {
    priceId: price.id,
    priceAnterior: atual?.stripe_price_id ?? null,
    valorCentavos: novo,
    assinaturasNoPrecoAnterior: atual ? (uso[planId]?.assinaturas ?? 0) : 0,
  };
}

export async function desvincularPreco(
  deps: { repo: RepoPlanosAdmin; modo: ModoStripe | null },
  userId: string,
  planId: string,
): Promise<{ desvinculados: number }> {
  await exigirAdmin(deps.repo, userId);
  const modo = deps.modo ?? "test";
  const n = await deps.repo.desvincularPreco(userId, planId, modo);
  return { desvinculados: n };
}

export async function verificarNoStripe(
  deps: { repo: RepoPlanosAdmin; stripe: StripePlanosAdmin | null; modo: ModoStripe | null },
  userId: string,
): Promise<Record<string, VerificacaoPreco & { status: StatusStripePlano; alertas: string[] }>> {
  await exigirAdmin(deps.repo, userId);
  const modo = exigirModo(deps.modo);
  const [planos, precos] = await Promise.all([
    deps.repo.listarPlanos(),
    deps.repo.listarPrecosAtivos(),
  ]);
  const out: Record<string, VerificacaoPreco & { status: StatusStripePlano; alertas: string[] }> =
    {};
  const agora = new Date().toISOString();
  for (const plano of planos) {
    const preco = precos.find((p) => p.plan_id === plano.id && p.modo === modo) ?? null;
    if (!preco) continue;
    let problemas: string[];
    try {
      const price = await deps.stripe!.prices.retrieve(preco.stripe_price_id);
      problemas = problemasDoPrice(price, modo, {
        planId: plano.id,
        valorCentavos: preco.valor_centavos,
        productId: preco.stripe_product_id,
      });
    } catch {
      problemas = [`Price ${preco.stripe_price_id} não encontrado no Stripe.`];
    }
    const verificacao = { ok: problemas.length === 0, problemas, verificadoEm: agora };
    const s = avaliarStatusStripe(plano, preco, verificacao);
    out[plano.id] = { ...verificacao, status: s.status, alertas: s.alertas };
  }
  return out;
}

// ---------------------------------------------------------------------------
// Testar configuração (somente leitura; nada é criado no Stripe)
// ---------------------------------------------------------------------------
export type ItemTeste = {
  id: string;
  rotulo: string;
  status: "ok" | "alerta" | "erro" | "indisponivel";
  detalhe: string;
};

export async function testarConfiguracao(deps: {
  repo: RepoPlanosAdmin;
  userId: string;
  stripe: StripePlanosAdmin | null;
  modo: ModoStripe | null;
  erroChave: string | null;
  segredoWebhook: string | null;
}): Promise<ItemTeste[]> {
  await exigirAdmin(deps.repo, deps.userId);
  const itens: ItemTeste[] = [];

  itens.push(
    deps.modo
      ? {
          id: "chave",
          rotulo: "Chave secreta do Stripe",
          status: "ok",
          detalhe: `Configurada no servidor, modo ${deps.modo === "test" ? "TESTE" : "LIVE"}.`,
        }
      : {
          id: "chave",
          rotulo: "Chave secreta do Stripe",
          status: "erro",
          detalhe: deps.erroChave ?? "Não configurada.",
        },
  );

  if (!deps.segredoWebhook) {
    itens.push({
      id: "segredo",
      rotulo: "Signing secret do webhook",
      status: "erro",
      detalhe: "STRIPE_WEBHOOK_SECRET não configurado no servidor.",
    });
  } else if (!deps.stripe) {
    itens.push({
      id: "segredo",
      rotulo: "Signing secret do webhook",
      status: "indisponivel",
      detalhe: "Configurado, mas sem a chave do Stripe não dá para testar a verificação.",
    });
  } else {
    // Autoteste local: assina um evento fictício com o segredo e verifica com
    // o mesmo código do webhook. Não envia nada ao Stripe.
    const corpo = JSON.stringify({
      id: "evt_autoteste_central",
      object: "event",
      type: "ping",
      livemode: deps.modo === "live",
      created: Math.floor(Date.now() / 1000),
      data: { object: {} },
    });
    try {
      const header = deps.stripe.webhooks.generateTestHeaderString({
        payload: corpo,
        secret: deps.segredoWebhook,
      });
      await verificarEvento(deps.stripe, corpo, header, deps.segredoWebhook);
      itens.push({
        id: "segredo",
        rotulo: "Signing secret do webhook",
        status: deps.segredoWebhook.startsWith("whsec_") ? "ok" : "alerta",
        detalhe: deps.segredoWebhook.startsWith("whsec_")
          ? "Configurado; a verificação de assinatura funciona neste servidor."
          : "Configurado, mas não começa com whsec_. Confira se é o signing secret do endpoint.",
      });
    } catch {
      itens.push({
        id: "segredo",
        rotulo: "Signing secret do webhook",
        status: "erro",
        detalhe: "A verificação de assinatura falhou no autoteste.",
      });
    }
  }

  if (deps.stripe) {
    try {
      const lista = await deps.stripe.webhookEndpoints.list({ limit: 100 });
      const ep = lista.data.find((e) => e.url.endsWith("/api/public/stripe-webhook"));
      if (!ep) {
        itens.push({
          id: "endpoint",
          rotulo: "Endpoint cadastrado no Stripe",
          status: "erro",
          detalhe: "Nenhum endpoint do Stripe aponta para /api/public/stripe-webhook.",
        });
      } else {
        const todos = ep.enabled_events.includes("*");
        const faltando = todos
          ? []
          : EVENTOS_TRATADOS.filter((ev) => !ep.enabled_events.includes(ev));
        itens.push({
          id: "endpoint",
          rotulo: "Endpoint cadastrado no Stripe",
          status: ep.status !== "enabled" ? "erro" : faltando.length ? "alerta" : "ok",
          detalhe:
            ep.status !== "enabled"
              ? `Endpoint ${ep.url} está desativado no Stripe.`
              : faltando.length
                ? `Endpoint ${ep.url} sem os eventos: ${faltando.join(", ")}.`
                : `Endpoint ${ep.url} ativo com todos os eventos tratados.`,
        });
      }
    } catch {
      itens.push({
        id: "endpoint",
        rotulo: "Endpoint cadastrado no Stripe",
        status: "indisponivel",
        detalhe: "Não foi possível consultar os endpoints (a chave pode não ter essa permissão).",
      });
    }
  }

  const ultimo = await deps.repo.ultimoEventoStripe();
  itens.push(
    ultimo
      ? {
          id: "eventos",
          rotulo: "Eventos recebidos",
          status: ultimo.status === "erro" ? "alerta" : "ok",
          detalhe: `Último: ${ultimo.tipo} em ${new Date(ultimo.recebido_em).toLocaleString("pt-BR")} (${ultimo.status}).`,
        }
      : {
          id: "eventos",
          rotulo: "Eventos recebidos",
          status: "alerta",
          detalhe: "Nenhum evento do Stripe recebido até agora.",
        },
  );
  return itens;
}

// ---------------------------------------------------------------------------
// Erros do banco → mensagem legível
// ---------------------------------------------------------------------------
const MENSAGENS_BANCO: Record<string, string> = {
  NAO_AUTORIZADO: "Restrito ao perfil Administrador.",
  PLANO_EM_USO: "O tipo não pode mudar: há contas ou assinaturas neste plano.",
  ULTIMO_PLANO_ATIVO: "Este é o único plano ativo do catálogo. Ative outro antes.",
  PRECO_DIVERGE_DO_STRIPE:
    'O preço exibido não pode divergir do Price ativo no Stripe. Use "Alterar preço no Stripe".',
  PRICE_DE_OUTRO_PLANO: "Este Price já está ligado a outro plano.",
  PERIODICIDADE_NAO_SUPORTADA: "O sistema só cobra planos mensais.",
  PLANO_NAO_ENCONTRADO: "Plano não encontrado.",
  plans_valores_validos: "Valores fora dos limites permitidos.",
  plans_um_destaque: "Já existe outro plano em destaque.",
};

export function erroDoBanco(mensagem: string): PlanoAdminError {
  for (const [chave, texto] of Object.entries(MENSAGENS_BANCO)) {
    if (mensagem.includes(chave)) return new PlanoAdminError("REGRA_DO_BANCO", texto);
  }
  return new PlanoAdminError("REGRA_DO_BANCO", "O banco recusou a alteração.");
}
