import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { ConfiguracaoStripeError, criarClienteStripe, lerWebhookSecret } from "@/lib/stripe/config";
import { repositorioSupabase } from "@/lib/stripe/repositorio";
import { processarEvento, verificarEvento, WebhookAssinaturaInvalida } from "@/lib/stripe/webhook";

/**
 * Webhook do Stripe (FASE 2 — modo teste).
 *
 * 400: assinatura ausente/inválida (o Stripe não deve reenviar).
 * 500: Stripe não configurado ou erro ao gravar (o Stripe reenvia).
 * 200: processado, ignorado ou duplicado.
 *
 * Não libera nem bloqueia acesso de usuário: só grava a assinatura e o evento.
 */
export const Route = createFileRoute("/api/public/stripe-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let cfg: ReturnType<typeof criarClienteStripe>;
        let segredo: string;
        try {
          cfg = criarClienteStripe();
          segredo = lerWebhookSecret();
        } catch (e) {
          const codigo = e instanceof ConfiguracaoStripeError ? e.codigo : "ERRO";
          console.error("[stripe-webhook] configuração ausente", codigo);
          return new Response("Stripe não configurado", { status: 500 });
        }

        const corpo = await request.text();
        let event;
        try {
          event = await verificarEvento(
            cfg.stripe,
            corpo,
            request.headers.get("stripe-signature"),
            segredo,
          );
        } catch (e) {
          if (e instanceof WebhookAssinaturaInvalida) {
            console.warn("[stripe-webhook] assinatura recusada");
            return new Response("invalid signature", { status: 400 });
          }
          throw e;
        }

        try {
          const r = await processarEvento(
            {
              stripe: cfg.stripe,
              modo: cfg.modo,
              repo: repositorioSupabase(supabaseAdmin as never),
            },
            event,
          );
          console.log("[stripe-webhook]", event.type, event.id, r.resultado);
          return new Response("ok", { status: 200 });
        } catch (e) {
          console.error(
            "[stripe-webhook] erro ao processar",
            event.type,
            event.id,
            e instanceof Error ? e.message : String(e),
          );
          return new Response("handler error", { status: 500 });
        }
      },
    },
  },
});
