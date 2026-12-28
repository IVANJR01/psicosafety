/**
 * Estrutura de assinatura do PsicoSafety e leitura da situação.
 *
 * Regra central: cada usuário tem UMA assinatura por modo (test/live). Troca
 * de plano altera essa assinatura — nunca cria outra.
 *
 * Nesta fase a situação é só informativa: nada aqui libera ou bloqueia acesso.
 * A fase de entitlement usará `daAcessoPago` no backend (função SQL
 * assinatura_paga_vigente), não no navegador.
 */
import type { ModoStripe } from "./config";

export type StatusStripe =
  | "active"
  | "trialing"
  | "past_due"
  | "unpaid"
  | "incomplete"
  | "incomplete_expired"
  | "canceled"
  | "paused";

export type PagamentoStatus = "pago" | "falhou" | "acao_requerida";

export type AssinaturaRow = {
  user_id: string;
  modo: ModoStripe;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  stripe_price_id: string | null;
  plan_id: string | null;
  status: StatusStripe | string;
  cancel_at_period_end: boolean;
  cancel_at: string | null;
  canceled_at: string | null;
  ended_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  ultima_fatura_id: string | null;
  ultimo_pagamento_status: PagamentoStatus | null;
  ultimo_pagamento_em: string | null;
  sincronizado_em: string;
};

/** Status em que a assinatura ainda existe e impede abrir um novo Checkout. */
export const STATUS_NAO_ENCERRADOS: ReadonlySet<string> = new Set([
  "active",
  "trialing",
  "past_due",
  "unpaid",
  "incomplete",
  "paused",
]);

/** Status encerrados: a assinatura acabou e um novo Checkout é permitido. */
export const STATUS_ENCERRADOS: ReadonlySet<string> = new Set(["canceled", "incomplete_expired"]);

export function assinaturaEncerrada(status: string): boolean {
  return STATUS_ENCERRADOS.has(status);
}

export type Situacao =
  | "sem_assinatura"
  | "ativa"
  | "pagamento_pendente"
  | "pagamento_recusado"
  | "inadimplente"
  | "vencida"
  | "cancelada"
  | "pausada";

export type LeituraAssinatura = {
  situacao: Situacao;
  /** Verdadeiro só para assinatura ativa e dentro do período pago. */
  daAcessoPago: boolean;
  cancelamentoAgendado: boolean;
  periodoTerminaEm: string | null;
};

/** Folga para atraso de webhook na virada do período (renovação). */
export const TOLERANCIA_RENOVACAO_MS = 6 * 60 * 60 * 1000;

export function lerSituacao(
  row: AssinaturaRow | null,
  agora: Date = new Date(),
): LeituraAssinatura {
  if (!row) {
    return {
      situacao: "sem_assinatura",
      daAcessoPago: false,
      cancelamentoAgendado: false,
      periodoTerminaEm: null,
    };
  }
  const fim = row.current_period_end ? new Date(row.current_period_end) : null;
  const base = {
    cancelamentoAgendado: !!row.cancel_at_period_end,
    periodoTerminaEm: row.current_period_end,
  };

  switch (row.status) {
    case "active":
    case "trialing": {
      // Status "active" com período já vencido: o webhook da renovação não
      // chegou (ou a renovação não ocorreu). Não se presume pagamento.
      if (fim && fim.getTime() + TOLERANCIA_RENOVACAO_MS < agora.getTime()) {
        return { ...base, situacao: "vencida", daAcessoPago: false };
      }
      return { ...base, situacao: "ativa", daAcessoPago: true };
    }
    case "incomplete":
      return {
        ...base,
        situacao:
          row.ultimo_pagamento_status === "falhou" ? "pagamento_recusado" : "pagamento_pendente",
        daAcessoPago: false,
      };
    case "incomplete_expired":
      return { ...base, situacao: "pagamento_recusado", daAcessoPago: false };
    case "past_due":
    case "unpaid":
      return { ...base, situacao: "inadimplente", daAcessoPago: false };
    case "canceled":
      return { ...base, situacao: "cancelada", daAcessoPago: false };
    case "paused":
      return { ...base, situacao: "pausada", daAcessoPago: false };
    default:
      return { ...base, situacao: "pagamento_pendente", daAcessoPago: false };
  }
}
