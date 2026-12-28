/**
 * Webhook do Stripe — verificação, idempotência e sincronização da assinatura.
 *
 * Princípios:
 *   1. Assinatura do webhook verificada antes de qualquer coisa.
 *   2. Cada evento é registrado em stripe_events; o mesmo id recebido de novo
 *      não é processado outra vez (idempotência).
 *   3. O conteúdo do evento não é a fonte da verdade: a assinatura é relida no
 *      Stripe. Assim, eventos fora de ordem não desfazem um estado mais novo.
 *   4. O usuário é identificado pelo Customer gravado pelo nosso servidor
 *      (stripe_clientes). Metadados só servem de reserva.
 *   5. Uma assinatura por usuário: uma assinatura antiga encerrada nunca
 *      sobrescreve a atual.
 *   6. FASE 2: o webhook NÃO libera nem bloqueia acesso. Ele não toca em
 *      profiles.status, profiles.plan_id nem cria empresas. Só grava a
 *      assinatura e os eventos.
 */
import type Stripe from "stripe";
import type { ModoStripe } from "./config";
import { assinaturaEncerrada, type AssinaturaRow, type PagamentoStatus } from "./assinatura";
import type { RepositorioCobranca } from "./repositorio";

export type StripeWebhookDeps = {
  webhooks: { constructEventAsync: Stripe["webhooks"]["constructEventAsync"] };
};

export type StripeSync = {
  subscriptions: { retrieve: Stripe["subscriptions"]["retrieve"] };
};

export class WebhookAssinaturaInvalida extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookAssinaturaInvalida";
  }
}

/** Verifica a assinatura do Stripe e devolve o evento. Lança se inválida. */
export async function verificarEvento(
  stripe: StripeWebhookDeps,
  corpo: string,
  assinatura: string | null,
  segredo: string,
): Promise<Stripe.Event> {
  if (!assinatura) throw new WebhookAssinaturaInvalida("Cabeçalho stripe-signature ausente.");
  try {
    return await stripe.webhooks.constructEventAsync(corpo, assinatura, segredo);
  } catch {
    // A mensagem do Stripe não vai para a resposta: não ajuda quem tenta forjar.
    throw new WebhookAssinaturaInvalida("Assinatura do webhook inválida.");
  }
}

export const EVENTOS_TRATADOS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.payment_action_required",
] as const;

const TRATADOS: ReadonlySet<string> = new Set(EVENTOS_TRATADOS);

export type ResultadoEvento =
  | { resultado: "processado"; userId: string | null; objetoId: string | null }
  | { resultado: "ignorado"; motivo: string; objetoId?: string | null }
  | { resultado: "duplicado" };

type Ctx = { stripe: StripeSync; repo: RepositorioCobranca; modo: ModoStripe };

const iso = (seg: number | null | undefined) =>
  typeof seg === "number" ? new Date(seg * 1000).toISOString() : null;

const idDe = (v: unknown): string | null =>
  typeof v === "string"
    ? v
    : v && typeof v === "object" && "id" in v
      ? String((v as { id: unknown }).id)
      : null;

/** Período atual: nas versões novas da API fica no item; nas antigas, na assinatura. */
function periodo(sub: Stripe.Subscription) {
  type ComPeriodo = { current_period_start?: number; current_period_end?: number };
  const item = (sub.items?.data?.[0] ?? {}) as unknown as ComPeriodo;
  const s = sub as unknown as ComPeriodo;
  return {
    inicio: iso(item.current_period_start ?? s.current_period_start),
    fim: iso(item.current_period_end ?? s.current_period_end),
  };
}

/** Id da assinatura de uma fatura, nas duas formas da API. */
type FaturaFormas = {
  subscription?: unknown;
  parent?: { subscription_details?: { subscription?: unknown } | null } | null;
  lines?: {
    data?: { parent?: { subscription_item_details?: { subscription?: unknown } | null } | null }[];
  };
};

function assinaturaDaFatura(inv: FaturaFormas): string | null {
  return (
    idDe(inv?.subscription) ??
    idDe(inv?.parent?.subscription_details?.subscription) ??
    idDe(inv?.lines?.data?.[0]?.parent?.subscription_item_details?.subscription) ??
    null
  );
}

async function identificarUsuario(
  ctx: Ctx,
  customerId: string,
  metadataUserId: string | null | undefined,
): Promise<string | null> {
  const porCliente = await ctx.repo.buscarUsuarioPorCliente(customerId, ctx.modo);
  if (porCliente) return porCliente;
  // Reserva: metadados gravados pelo NOSSO servidor ao criar o Checkout.
  // Um terceiro não cria assinaturas na nossa conta Stripe sem a chave secreta.
  if (metadataUserId && /^[0-9a-f-]{36}$/i.test(metadataUserId)) {
    const perfil = await ctx.repo.buscarPerfil(metadataUserId);
    if (perfil) {
      await ctx.repo.salvarCliente(metadataUserId, ctx.modo, customerId);
      return metadataUserId;
    }
  }
  return null;
}

/**
 * Relê a assinatura no Stripe e grava no banco, respeitando "uma por usuário".
 * Devolve o usuário identificado ou o motivo de ignorar.
 */
export async function sincronizarAssinatura(
  ctx: Ctx,
  subscriptionId: string,
  pagamento?: { status: PagamentoStatus; faturaId: string | null; em: string | null },
): Promise<{ userId: string } | { ignorado: string }> {
  const sub = await ctx.stripe.subscriptions.retrieve(subscriptionId);
  if (sub.livemode !== (ctx.modo === "live")) return { ignorado: "modo_divergente" };

  const customerId = idDe(sub.customer);
  if (!customerId) return { ignorado: "assinatura_sem_cliente" };

  const userId = await identificarUsuario(ctx, customerId, sub.metadata?.user_id);
  if (!userId) return { ignorado: "usuario_nao_identificado" };

  const atual = await ctx.repo.buscarAssinatura(userId, ctx.modo);
  if (atual && atual.stripe_subscription_id !== sub.id) {
    // Outra assinatura já é a do usuário.
    if (assinaturaEncerrada(sub.status)) {
      // Ex.: a antiga foi cancelada depois que a nova começou — não mexe na atual.
      return { ignorado: "assinatura_antiga_encerrada" };
    }
    if (!assinaturaEncerrada(atual.status)) {
      // Duas assinaturas vivas para o mesmo usuário: não escolhe sozinho.
      return { ignorado: "conflito_duas_assinaturas_ativas" };
    }
    // A gravada estava encerrada e esta é nova: passa a ser a atual.
  }

  const priceId = sub.items?.data?.[0]?.price?.id ?? null;
  const planId = priceId ? await ctx.repo.buscarPlanoPorPreco(priceId, ctx.modo) : null;
  const p = periodo(sub);
  const mesmaAssinatura = atual?.stripe_subscription_id === sub.id;

  const row: AssinaturaRow = {
    user_id: userId,
    modo: ctx.modo,
    stripe_customer_id: customerId,
    stripe_subscription_id: sub.id,
    stripe_price_id: priceId,
    // O plano vem do preço cobrado no Stripe, não do metadado nem do navegador.
    plan_id: planId,
    status: sub.status,
    cancel_at_period_end: !!sub.cancel_at_period_end,
    cancel_at: iso(sub.cancel_at),
    canceled_at: iso(sub.canceled_at),
    ended_at: iso(sub.ended_at),
    current_period_start: p.inicio,
    current_period_end: p.fim,
    ultima_fatura_id: pagamento?.faturaId ?? (mesmaAssinatura ? atual!.ultima_fatura_id : null),
    ultimo_pagamento_status:
      pagamento?.status ?? (mesmaAssinatura ? atual!.ultimo_pagamento_status : null),
    ultimo_pagamento_em: pagamento?.em ?? (mesmaAssinatura ? atual!.ultimo_pagamento_em : null),
    sincronizado_em: new Date().toISOString(),
  };
  await ctx.repo.salvarAssinatura(row);
  return { userId };
}

async function tratar(ctx: Ctx, event: Stripe.Event): Promise<ResultadoEvento> {
  const obj = event.data.object as { id: string };

  if (event.type.startsWith("checkout.session.")) {
    const s = obj as Stripe.Checkout.Session;
    if (s.mode !== "subscription")
      return { resultado: "ignorado", motivo: "checkout_sem_assinatura" };
    const customerId = idDe(s.customer);
    if (customerId) {
      // Liga o cliente ao usuário que o NOSSO servidor indicou no Checkout.
      await identificarUsuario(ctx, customerId, s.client_reference_id ?? s.metadata?.user_id);
    }
    const subId = idDe(s.subscription);
    if (!subId)
      return { resultado: "ignorado", motivo: "checkout_sem_assinatura_criada", objetoId: s.id };
    const pagamento =
      event.type === "checkout.session.async_payment_failed"
        ? { status: "falhou" as const, faturaId: idDe(s.invoice), em: iso(event.created) }
        : s.payment_status === "paid"
          ? { status: "pago" as const, faturaId: idDe(s.invoice), em: iso(event.created) }
          : undefined;
    const r = await sincronizarAssinatura(ctx, subId, pagamento);
    return "ignorado" in r
      ? { resultado: "ignorado", motivo: r.ignorado, objetoId: subId }
      : { resultado: "processado", userId: r.userId, objetoId: subId };
  }

  if (event.type.startsWith("customer.subscription.")) {
    const r = await sincronizarAssinatura(ctx, obj.id);
    return "ignorado" in r
      ? { resultado: "ignorado", motivo: r.ignorado, objetoId: obj.id }
      : { resultado: "processado", userId: r.userId, objetoId: obj.id };
  }

  if (event.type.startsWith("invoice.")) {
    const subId = assinaturaDaFatura(obj as FaturaFormas);
    if (!subId) return { resultado: "ignorado", motivo: "fatura_sem_assinatura", objetoId: obj.id };
    const status: PagamentoStatus =
      event.type === "invoice.paid"
        ? "pago"
        : event.type === "invoice.payment_failed"
          ? "falhou"
          : "acao_requerida";
    const r = await sincronizarAssinatura(ctx, subId, {
      status,
      faturaId: obj.id ?? null,
      em: iso(event.created),
    });
    return "ignorado" in r
      ? { resultado: "ignorado", motivo: r.ignorado, objetoId: obj.id }
      : { resultado: "processado", userId: r.userId, objetoId: obj.id };
  }

  return { resultado: "ignorado", motivo: "tipo_nao_tratado" };
}

/**
 * Processa um evento já verificado. Idempotente: o mesmo event.id concluído
 * antes devolve "duplicado" sem tocar em nada. Em erro, o evento fica marcado
 * como "erro" e a exceção sobe (o Stripe reenviará).
 */
export async function processarEvento(ctx: Ctx, event: Stripe.Event): Promise<ResultadoEvento> {
  const inicio = await ctx.repo.iniciarEvento({
    id: event.id,
    tipo: event.type,
    modo: event.livemode ? "live" : "test",
    criadoEm: new Date(event.created * 1000).toISOString(),
  });
  if (inicio === "ja_concluido") return { resultado: "duplicado" };

  if (event.livemode !== (ctx.modo === "live")) {
    await ctx.repo.concluirEvento(event.id, { status: "ignorado", motivo: "modo_divergente" });
    return { resultado: "ignorado", motivo: "modo_divergente" };
  }
  if (!TRATADOS.has(event.type)) {
    await ctx.repo.concluirEvento(event.id, { status: "ignorado", motivo: "tipo_nao_tratado" });
    return { resultado: "ignorado", motivo: "tipo_nao_tratado" };
  }

  try {
    const r = await tratar(ctx, event);
    if (r.resultado === "processado") {
      await ctx.repo.concluirEvento(event.id, {
        status: "processado",
        objeto_id: r.objetoId,
        user_id: r.userId,
      });
    } else if (r.resultado === "ignorado") {
      await ctx.repo.concluirEvento(event.id, {
        status: "ignorado",
        motivo: r.motivo,
        objeto_id: r.objetoId ?? null,
      });
    }
    return r;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await ctx.repo
      .concluirEvento(event.id, { status: "erro", motivo: msg.slice(0, 500) })
      .catch(() => {});
    throw e;
  }
}
