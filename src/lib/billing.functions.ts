import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { criarClienteStripe, modoStripeOuNulo, origemRetornoCheckout } from "@/lib/stripe/config";
import { repositorioSupabase } from "@/lib/stripe/repositorio";
import { lerEntitlement } from "@/lib/entitlement";
import {
  abrirPortal,
  agendarCancelamento,
  CobrancaError,
  criarCheckout,
  lerStatusCobranca,
  listarPlanosParaUsuario,
  retomarAssinatura,
  trocarPlano,
  type ContextoCobranca,
} from "@/lib/stripe/cobranca";

/**
 * Funções de servidor da tela de assinatura (FASE 2 — Stripe modo TESTE).
 *
 * O navegador envia no máximo o id do plano. Preço, cliente, modo e status
 * são resolvidos aqui, no servidor, a partir do banco e do Stripe.
 * Nada aqui libera ou bloqueia acesso ao sistema.
 */

const repo = () => repositorioSupabase(supabaseAdmin as never);

function contexto(): ContextoCobranca {
  const { stripe, modo } = criarClienteStripe();
  return { stripe, modo, repo: repo(), origem: origemRetornoCheckout() };
}

/** Erros de regra viram mensagem legível; os demais não vazam detalhe interno. */
async function comErroLegivel<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof CobrancaError) throw new Error(e.message);
    console.error("[billing]", e instanceof Error ? e.message : String(e));
    throw new Error("Não foi possível concluir a operação de assinatura. Tente novamente.");
  }
}

export const listAvailablePlans = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const modo = modoStripeOuNulo();
    const [planos, cobranca] = await Promise.all([
      listarPlanosParaUsuario(repo(), modo, context.userId),
      lerStatusCobranca(repo(), modo, context.userId),
    ]);
    return { ...planos, cobranca };
  });

const planoInput = z.object({ planId: z.string().uuid() });

export const createCheckoutSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) => planoInput.parse(input))
  .handler(async ({ data, context }) =>
    comErroLegivel(async () => {
      const r = await criarCheckout(contexto(), context.userId, data.planId);
      return { url: r.url };
    }),
  );

export const changeSubscriptionPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) => planoInput.parse(input))
  .handler(async ({ data, context }) =>
    comErroLegivel(async () => {
      const r = await trocarPlano(contexto(), context.userId, data.planId);
      return { tipo: r.tipo };
    }),
  );

export const cancelSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    comErroLegivel(async () => {
      const r = await agendarCancelamento(contexto(), context.userId);
      return { ok: true as const, cancelAt: r.cancelAt };
    }),
  );

export const resumeSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    comErroLegivel(() => retomarAssinatura(contexto(), context.userId)),
  );

export const getSubscriptionStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => lerStatusCobranca(repo(), modoStripeOuNulo(), context.userId));

export const createBillingPortal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => comErroLegivel(() => abrirPortal(contexto(), context.userId)));

/**
 * O que o plano permite agora (empresas, respostas do ciclo, situação).
 * Calculado no banco a partir da assinatura gravada pelo webhook; o
 * navegador não envia nenhum dado além da própria sessão.
 */
export const getMeuEntitlement = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await supabaseAdmin.rpc("entitlement_da_conta", {
      _user_id: context.userId,
    });
    if (error) {
      console.error("[entitlement]", error.message);
      throw new Error("Não foi possível ler o uso do plano.");
    }
    const ent = lerEntitlement(data);
    // Demonstração que já acabou: a tela avisa e leva para os planos.
    if (!ent.demonstracao && !ent.podeOperar && ent.situacao !== "admin") {
      const { data: demo } = await (
        supabaseAdmin as unknown as {
          from: (t: string) => {
            select: (c: string) => {
              eq: (
                k: string,
                v: string,
              ) => { maybeSingle: () => Promise<{ data: { ate: string } | null }> };
            };
          };
        }
      )
        .from("demonstracoes")
        .select("ate")
        .eq("user_id", context.userId)
        .maybeSingle();
      if (demo?.ate && Date.parse(demo.ate) <= Date.now()) ent.demonstracaoEncerradaEm = demo.ate;
    }
    return ent;
  });
