import type { AccountType } from "./account";

export type PlanLimitsRow = {
  id: string;
  nome?: string | null;
  tipo: AccountType | string | null;
  max_empresas: number;
  max_avaliacoes: number;
  ativo?: boolean | null;
  stripe_price_id?: string | null;
};

export type LimitCheckResult =
  | { ok: true }
  | { ok: false; status: number; motivo: string };

const CODIGO_ALFABETO = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/**
 * Gera identificador aleatório criptograficamente seguro (sem 0/O/1/I para leitura humana).
 */
export function gerarCodigoAleatorioSeguro(tamanho = 8): string {
  const bytes = new Uint8Array(tamanho);
  if (typeof globalThis !== "undefined" && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error("Web Crypto API indisponível para geração segura de código.");
  }
  let out = "";
  for (let i = 0; i < tamanho; i++) {
    out += CODIGO_ALFABETO[bytes[i] % CODIGO_ALFABETO.length];
  }
  return out;
}

export function validarLimiteCriacaoEmpresa(params: {
  roles: string[];
  accountType?: AccountType | string | null;
  status?: string | null;
  plan: PlanLimitsRow | null;
  empresasAtuais: number;
}): LimitCheckResult {
  const isAdmin = params.roles.includes("admin");
  if (isAdmin) return { ok: true };

  if (params.status && params.status !== "active") {
    return {
      ok: false,
      status: 403,
      motivo: "Conta sem assinatura ativa. Conclua a assinatura antes de cadastrar empresas.",
    };
  }

  if (params.plan && params.plan.max_empresas > 0 && params.empresasAtuais >= params.plan.max_empresas) {
    return {
      ok: false,
      status: 403,
      motivo: `Limite de empresas do plano (${params.plan.max_empresas}) atingido. Faça upgrade para cadastrar mais empresas.`,
    };
  }

  if (params.accountType === "empresa_direta" && params.empresasAtuais >= 1) {
    return {
      ok: false,
      status: 403,
      motivo: "Contas do tipo empresa direta permitem apenas 1 empresa vinculada.",
    };
  }

  return { ok: true };
}

export function validarLimiteCriacaoCampanha(params: {
  roles: string[];
  accountType?: AccountType | string | null;
  status?: string | null;
  empresaAutorizada: boolean;
  plan: PlanLimitsRow | null;
  avaliacoesAtuais: number;
}): LimitCheckResult {
  const isAdmin = params.roles.includes("admin");
  if (isAdmin) return { ok: true };

  if (!params.empresaAutorizada) {
    return {
      ok: false,
      status: 403,
      motivo: "Sem permissão para criar campanha nesta empresa.",
    };
  }

  if (params.status && params.status !== "active") {
    return {
      ok: false,
      status: 403,
      motivo: "Conta sem assinatura ativa. Conclua a assinatura antes de criar campanhas.",
    };
  }

  if (
    params.plan &&
    params.plan.max_avaliacoes > 0 &&
    params.avaliacoesAtuais >= params.plan.max_avaliacoes
  ) {
    return {
      ok: false,
      status: 403,
      motivo: `Limite de avaliações do plano (${params.plan.max_avaliacoes}) atingido. Faça upgrade para criar novas campanhas.`,
    };
  }

  return { ok: true };
}

const ACTIVE_STRIPE_STATUSES = new Set(["active", "trialing", "past_due"]);

export function validarCheckoutElegibilidade(params: {
  plan: PlanLimitsRow | null;
  profile: {
    account_type?: string | null;
    status?: string | null;
    stripe_subscription_id?: string | null;
  } | null;
  stripeSubscriptionStatus?: string | null;
}): LimitCheckResult {
  if (!params.profile) {
    return { ok: false, status: 404, motivo: "Perfil não encontrado." };
  }
  if (!params.plan || !params.plan.stripe_price_id) {
    return {
      ok: false,
      status: 400,
      motivo: "Plano sem stripe_price_id configurado. Avise o administrador.",
    };
  }
  if (params.plan.ativo === false) {
    return {
      ok: false,
      status: 400,
      motivo: "Este plano não está mais disponível para contratação.",
    };
  }
  if (
    params.plan.tipo &&
    params.profile.account_type &&
    params.plan.tipo !== params.profile.account_type
  ) {
    return {
      ok: false,
      status: 403,
      motivo: `Plano incompatível com o tipo de conta (${params.profile.account_type}).`,
    };
  }

  const subId = params.profile.stripe_subscription_id ?? null;
  const subStatus = (params.stripeSubscriptionStatus ?? "").toLowerCase();
  const hasActiveSub =
    Boolean(subId) &&
    (ACTIVE_STRIPE_STATUSES.has(subStatus) ||
      (!subStatus && params.profile.status === "active"));
  if (hasActiveSub) {
    return {
      ok: false,
      status: 409,
      motivo:
        "Já existe uma assinatura ativa para esta conta. Utilize o portal de faturamento para gerenciar ou alterar o plano.",
    };
  }

  return { ok: true };
}
