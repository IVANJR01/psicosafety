/**
 * Configuração do Stripe — modo TESTE e modo LIVE (produção).
 *
 * O modo vem do prefixo da chave secreta, nunca do navegador:
 *   sk_test_ / rk_test_ → "test"
 *   sk_live_ / rk_live_ → "live"
 *
 * O modo live foi liberado pelo responsável em 28/12/2026. Para voltar a
 * recusar chaves live, basta pôr PERMITIR_MODO_LIVE = false.
 */
import Stripe from "stripe";

export type ModoStripe = "test" | "live";

export const PERMITIR_MODO_LIVE = true;

export class ConfiguracaoStripeError extends Error {
  constructor(
    message: string,
    readonly codigo: "SEM_CHAVE" | "CHAVE_INVALIDA" | "LIVE_BLOQUEADO" | "SEM_WEBHOOK_SECRET",
  ) {
    super(message);
    this.name = "ConfiguracaoStripeError";
  }
}

export function modoDaChave(chave: string): ModoStripe {
  if (/^(sk|rk)_test_/.test(chave)) return "test";
  if (/^(sk|rk)_live_/.test(chave)) return "live";
  throw new ConfiguracaoStripeError("STRIPE_SECRET_KEY em formato desconhecido.", "CHAVE_INVALIDA");
}

/** Lê a chave do ambiente do servidor e devolve o modo (live só se PERMITIR_MODO_LIVE). */
export function lerConfiguracaoStripe(env: Record<string, string | undefined> = process.env): {
  chave: string;
  modo: ModoStripe;
} {
  const chave = env.STRIPE_SECRET_KEY?.trim();
  if (!chave) {
    throw new ConfiguracaoStripeError("STRIPE_SECRET_KEY não configurada.", "SEM_CHAVE");
  }
  const modo = modoDaChave(chave);
  if (modo === "live" && !PERMITIR_MODO_LIVE) {
    throw new ConfiguracaoStripeError(
      "Chave live do Stripe bloqueada: nesta fase só o modo TESTE é permitido.",
      "LIVE_BLOQUEADO",
    );
  }
  return { chave, modo };
}

/** Modo atual sem lançar erro — null quando o Stripe não está configurado. */
export function modoStripeOuNulo(
  env: Record<string, string | undefined> = process.env,
): ModoStripe | null {
  try {
    return lerConfiguracaoStripe(env).modo;
  } catch {
    return null;
  }
}

export function criarClienteStripe(env: Record<string, string | undefined> = process.env): {
  stripe: Stripe;
  modo: ModoStripe;
} {
  const { chave, modo } = lerConfiguracaoStripe(env);
  return { stripe: new Stripe(chave), modo };
}

export function lerWebhookSecret(env: Record<string, string | undefined> = process.env): string {
  const s = env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!s) {
    throw new ConfiguracaoStripeError(
      "STRIPE_WEBHOOK_SECRET não configurado.",
      "SEM_WEBHOOK_SECRET",
    );
  }
  return s;
}

/**
 * Origem para as URLs de retorno do Checkout. Vem do ambiente do servidor,
 * nunca do cabeçalho Host da requisição (que o cliente controla).
 */
export function origemRetornoCheckout(
  env: Record<string, string | undefined> = process.env,
): string {
  // No Preview da Vercel o retorno precisa voltar para o próprio deploy de
  // teste, não para o domínio de produção.
  const preview = env.VERCEL_ENV === "preview" && env.VERCEL_URL ? `https://${env.VERCEL_URL}` : "";
  const bruto =
    preview ||
    env.PUBLIC_APP_ORIGIN ||
    env.VITE_PUBLIC_APP_ORIGIN ||
    (env.VERCEL_URL ? `https://${env.VERCEL_URL}` : "") ||
    (env.NODE_ENV !== "production" ? "http://localhost:8080" : "");
  if (!bruto) throw new Error("Origem pública não configurada (PUBLIC_APP_ORIGIN).");
  return bruto.replace(/\/+$/, "");
}
