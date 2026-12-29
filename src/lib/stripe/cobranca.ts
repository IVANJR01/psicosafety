/**
 * Regras de cobrança executadas no servidor: checkout, troca de plano,
 * cancelamento, portal e leitura da situação.
 *
 * O navegador só informa QUAL plano deseja (o id). Preço, Price ID, cliente,
 * modo e status vêm do banco e do Stripe — nunca do navegador.
 */
import type Stripe from "stripe";
import type { ModoStripe } from "./config";
import { lerSituacao, STATUS_NAO_ENCERRADOS, type LeituraAssinatura } from "./assinatura";
import type { PerfilCobranca, RepositorioCobranca } from "./repositorio";

/** Parte do cliente Stripe que este módulo usa (facilita os testes). */
export type StripeCobranca = {
  customers: { create: Stripe["customers"]["create"] };
  checkout: { sessions: { create: Stripe["checkout"]["sessions"]["create"] } };
  subscriptions: {
    retrieve: Stripe["subscriptions"]["retrieve"];
    update: Stripe["subscriptions"]["update"];
  };
  billingPortal: { sessions: { create: Stripe["billingPortal"]["sessions"]["create"] } };
};

export type ContextoCobranca = {
  stripe: StripeCobranca;
  modo: ModoStripe;
  repo: RepositorioCobranca;
  origem: string;
};

export type CodigoErroCobranca =
  | "PERFIL_NAO_ENCONTRADO"
  | "PLANO_INVALIDO"
  | "ADMIN_SEM_ASSINATURA"
  | "PLANO_SEM_PRECO"
  | "JA_TEM_ASSINATURA"
  | "SEM_ASSINATURA_ATIVA"
  | "MESMO_PLANO"
  | "SEM_CLIENTE";

export class CobrancaError extends Error {
  constructor(
    readonly codigo: CodigoErroCobranca,
    message: string,
  ) {
    super(message);
    this.name = "CobrancaError";
  }
}

/**
 * Administrador não compra plano comercial: é isento de assinatura.
 * Vale pelo tipo de conta OU pelo papel em user_roles (o que for verdadeiro).
 */
export function ehAdministrador(perfil: Pick<PerfilCobranca, "account_type" | "papel_admin">) {
  return perfil.account_type === "admin" || perfil.papel_admin === true;
}

async function planoValidoPara(ctx: ContextoCobranca, userId: string, planId: string) {
  const perfil = await ctx.repo.buscarPerfil(userId);
  if (!perfil) throw new CobrancaError("PERFIL_NAO_ENCONTRADO", "Perfil não encontrado.");
  if (ehAdministrador(perfil)) {
    throw new CobrancaError(
      "ADMIN_SEM_ASSINATURA",
      "Administradores são isentos de assinatura e não podem contratar planos.",
    );
  }
  // Catálogo único: o tipo da conta (consultor ou empresa) não limita o plano.
  const plano = await ctx.repo.buscarPlano(planId);
  if (!plano || !plano.ativo)
    throw new CobrancaError("PLANO_INVALIDO", "Plano inexistente ou inativo.");
  const preco = await ctx.repo.buscarPrecoDoPlano(planId, ctx.modo);
  if (!preco) {
    throw new CobrancaError(
      "PLANO_SEM_PRECO",
      "Este plano ainda não tem preço configurado no Stripe.",
    );
  }
  return { perfil, plano, preco };
}

/** Customer do Stripe do usuário: reaproveita o gravado ou cria um (uma vez). */
export async function garantirCliente(
  ctx: ContextoCobranca,
  userId: string,
  email: string | null,
): Promise<string> {
  const existente = await ctx.repo.buscarCliente(userId, ctx.modo);
  if (existente) return existente;
  const customer = await ctx.stripe.customers.create(
    { email: email ?? undefined, metadata: { user_id: userId, app: "psicosafety" } },
    // Duas abas clicando ao mesmo tempo não criam dois clientes.
    { idempotencyKey: `psicosafety-cliente-${ctx.modo}-${userId}` },
  );
  return ctx.repo.salvarCliente(userId, ctx.modo, customer.id);
}

export async function criarCheckout(
  ctx: ContextoCobranca,
  userId: string,
  planId: string,
): Promise<{ url: string; sessionId: string }> {
  const { perfil, preco } = await planoValidoPara(ctx, userId, planId);

  const atual = await ctx.repo.buscarAssinatura(userId, ctx.modo);
  if (atual && STATUS_NAO_ENCERRADOS.has(atual.status)) {
    // Uma assinatura por cliente: quem já tem assinatura troca de plano nela.
    throw new CobrancaError(
      "JA_TEM_ASSINATURA",
      "Você já tem uma assinatura. Use a troca de plano em vez de assinar de novo.",
    );
  }

  const customerId = await garantirCliente(ctx, userId, perfil.email);
  const metadata = { user_id: userId, plan_id: planId, app: "psicosafety" };

  const session = await ctx.stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: userId,
    line_items: [{ price: preco.stripe_price_id, quantity: 1 }],
    // Cartão e Pix Automático (o cliente autoriza no banco o débito mensal).
    payment_method_types: ["card", "pix"],
    payment_method_options: {
      pix: {
        // Em assinatura o Stripe só aceita o valor; o resto vem do Price.
        mandate_options: { amount: preco.valor_centavos },
      },
    },
    metadata,
    subscription_data: { metadata },
    success_url: `${ctx.origem}/admin/assinar?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${ctx.origem}/admin/assinar?checkout=cancel`,
    allow_promotion_codes: false,
  });
  if (!session.url) throw new Error("Stripe não devolveu a URL do Checkout.");
  return { url: session.url, sessionId: session.id };
}

/**
 * Troca o plano da assinatura EXISTENTE (upgrade ou downgrade). Não cria
 * assinatura nova. O banco é atualizado pelo webhook customer.subscription.updated.
 *
 * Upgrade: cobra a diferença proporcional na hora (always_invoice).
 * Downgrade: crédito proporcional na próxima fatura (create_prorations).
 */
export async function trocarPlano(
  ctx: ContextoCobranca,
  userId: string,
  planId: string,
): Promise<{ tipo: "upgrade" | "downgrade"; subscriptionId: string }> {
  const { preco: novo } = await planoValidoPara(ctx, userId, planId);
  const atual = await ctx.repo.buscarAssinatura(userId, ctx.modo);
  if (!atual || !["active", "trialing"].includes(atual.status)) {
    throw new CobrancaError(
      "SEM_ASSINATURA_ATIVA",
      "Não há assinatura ativa para trocar de plano.",
    );
  }
  if (atual.plan_id === planId || atual.stripe_price_id === novo.stripe_price_id) {
    throw new CobrancaError("MESMO_PLANO", "Este já é o seu plano.");
  }

  const sub = await ctx.stripe.subscriptions.retrieve(atual.stripe_subscription_id);
  const item = sub.items.data[0];
  if (!item) throw new Error("Assinatura sem item no Stripe.");
  const valorAtual = item.price?.unit_amount ?? 0;
  const tipo = novo.valor_centavos >= valorAtual ? "upgrade" : "downgrade";

  // Sem chave de idempotência de propósito: a mesma troca repetida (clique
  // duplo) não muda nada no Stripe, e uma chave fixa impediria voltar ao
  // plano anterior e trocar de novo dentro de 24 h.
  await ctx.stripe.subscriptions.update(atual.stripe_subscription_id, {
    items: [{ id: item.id, price: novo.stripe_price_id }],
    proration_behavior: tipo === "upgrade" ? "always_invoice" : "create_prorations",
    cancel_at_period_end: false,
    metadata: { user_id: userId, plan_id: planId, app: "psicosafety" },
  });
  return { tipo, subscriptionId: atual.stripe_subscription_id };
}

export async function agendarCancelamento(ctx: ContextoCobranca, userId: string) {
  const atual = await ctx.repo.buscarAssinatura(userId, ctx.modo);
  if (!atual || !STATUS_NAO_ENCERRADOS.has(atual.status)) {
    throw new CobrancaError("SEM_ASSINATURA_ATIVA", "Assinatura não encontrada.");
  }
  const sub = await ctx.stripe.subscriptions.update(atual.stripe_subscription_id, {
    cancel_at_period_end: true,
  });
  return { cancelAt: sub.cancel_at ?? null };
}

export async function retomarAssinatura(ctx: ContextoCobranca, userId: string) {
  const atual = await ctx.repo.buscarAssinatura(userId, ctx.modo);
  if (!atual || !STATUS_NAO_ENCERRADOS.has(atual.status)) {
    throw new CobrancaError("SEM_ASSINATURA_ATIVA", "Assinatura não encontrada.");
  }
  await ctx.stripe.subscriptions.update(atual.stripe_subscription_id, {
    cancel_at_period_end: false,
  });
  return { ok: true as const };
}

export async function abrirPortal(ctx: ContextoCobranca, userId: string) {
  const customer = await ctx.repo.buscarCliente(userId, ctx.modo);
  if (!customer) throw new CobrancaError("SEM_CLIENTE", "Cliente Stripe não encontrado.");
  const s = await ctx.stripe.billingPortal.sessions.create({
    customer,
    return_url: `${ctx.origem}/admin/assinar`,
  });
  return { url: s.url };
}

export type StatusCobranca = LeituraAssinatura & {
  modo: ModoStripe | null;
  stripeConfigurado: boolean;
  temAssinatura: boolean;
  statusStripe: string | null;
  planId: string | null;
  ultimoPagamento: string | null;
};

/** Situação lida do banco (gravada pelo webhook) — não consulta o navegador. */
export async function lerStatusCobranca(
  repo: RepositorioCobranca,
  modo: ModoStripe | null,
  userId: string,
  agora: Date = new Date(),
): Promise<StatusCobranca> {
  const row = modo ? await repo.buscarAssinatura(userId, modo) : null;
  return {
    ...lerSituacao(row, agora),
    modo,
    stripeConfigurado: !!modo,
    temAssinatura: !!row && STATUS_NAO_ENCERRADOS.has(row.status),
    statusStripe: row?.status ?? null,
    planId: row?.plan_id ?? null,
    ultimoPagamento: row?.ultimo_pagamento_status ?? null,
  };
}

/**
 * Catálogo comercial (igual para consultor e empresa), com a indicação de
 * preço configurado no modo atual. Para o administrador o catálogo é só de
 * consulta: `podeAssinar` sai falso e o checkout é recusado no servidor.
 */
export async function listarPlanosParaUsuario(
  repo: RepositorioCobranca,
  modo: ModoStripe | null,
  userId: string,
) {
  const perfil = await repo.buscarPerfil(userId);
  if (!perfil) throw new CobrancaError("PERFIL_NAO_ENCONTRADO", "Perfil não encontrado.");
  const planos = await repo.listarPlanosAtivos();
  const precos = modo ? await repo.listarPrecos(modo) : [];
  const precoDoPlano = new Map(precos.map((p) => [p.plan_id, p] as const));
  return {
    accountType: perfil.account_type,
    podeAssinar: !ehAdministrador(perfil),
    plans: planos.map((p) => {
      const preco = precoDoPlano.get(p.id);
      return {
        id: p.id,
        nome: p.nome,
        tipo: p.tipo,
        // Com Price vinculado, anuncia exatamente o que o Stripe cobra.
        preco_mensal: preco ? preco.valor_centavos / 100 : p.preco_mensal,
        max_avaliacoes: p.max_avaliacoes,
        max_empresas: p.max_empresas,
        descricao: p.descricao,
        recursos: p.recursos,
        destaque: p.destaque,
        // A tela só precisa saber se pode assinar; o Price ID não sai do servidor.
        disponivel: !!preco,
      };
    }),
  };
}
