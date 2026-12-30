import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { ConfiguracaoStripeError, criarClienteStripe } from "@/lib/stripe/config";
import { repoPlanosSupabase } from "@/lib/stripe/planos-admin-repo";
import { valorMensalCentavos } from "@/lib/receita";
import {
  alterarPrecoNoStripe,
  carregarCentral,
  desvincularPreco,
  editarPlano,
  exigirAdmin,
  PlanoAdminError,
  testarConfiguracao,
  verificarNoStripe,
  vincularPriceId,
  type StripePlanosAdmin,
} from "@/lib/stripe/planos-admin";

/**
 * Central de Planos e Stripe — funções de servidor.
 *
 * Todas exigem o papel `admin` (conferido aqui e de novo no banco). Nenhuma
 * devolve chave ou segredo. Stripe só em modo TESTE (config.ts recusa live).
 */

const repo = () => repoPlanosSupabase(supabaseAdmin as never);

function ambienteStripe(): {
  stripe: StripePlanosAdmin | null;
  modo: "test" | "live" | null;
  erroChave: string | null;
  segredoWebhook: string | null;
} {
  const segredoWebhook = process.env.STRIPE_WEBHOOK_SECRET?.trim() || null;
  try {
    // Mesmo cliente do checkout: mesma versão de API e mesmo bloqueio de modo live.
    const { stripe, modo } = criarClienteStripe();
    return {
      stripe: stripe as unknown as StripePlanosAdmin,
      modo,
      erroChave: null,
      segredoWebhook,
    };
  } catch (e) {
    return {
      stripe: null,
      modo: null,
      erroChave: e instanceof ConfiguracaoStripeError ? e.message : "Chave não configurada.",
      segredoWebhook,
    };
  }
}

async function legivel<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof PlanoAdminError) throw new Error(e.message);
    console.error("[planos-admin]", e instanceof Error ? e.message : String(e));
    throw new Error("Não foi possível concluir a operação. Tente novamente.");
  }
}

export const getCentralPlanos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    legivel(async () => {
      await exigirAdmin(repo(), context.userId);
      const amb = ambienteStripe();
      return carregarCentral(repo(), {
        modo: amb.modo,
        segredoWebhookConfigurado: !!amb.segredoWebhook,
      });
    }),
  );

const idPlano = z.object({ planId: z.string().uuid() });

export const salvarPlano = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) =>
    z.object({ planId: z.string().uuid(), dados: z.record(z.string(), z.unknown()) }).parse(input),
  )
  .handler(async ({ data, context }) =>
    legivel(async () => {
      const r = await editarPlano(repo(), context.userId, data.planId, data.dados);
      return { alteracoes: r.alteracoes.map((a) => a.campo) };
    }),
  );

export const vincularPriceIdPlano = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) =>
    z
      .object({
        planId: z.string().uuid(),
        priceId: z.string().min(1).max(255),
        usarValorDoStripe: z.boolean(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) =>
    legivel(() => {
      const amb = ambienteStripe();
      return vincularPriceId(
        { repo: repo(), stripe: amb.stripe, modo: amb.modo },
        context.userId,
        data.planId,
        data.priceId,
        data.usarValorDoStripe,
      );
    }),
  );

export const alterarPrecoStripe = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) =>
    z.object({ planId: z.string().uuid(), novoPreco: z.number().finite() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    legivel(() => {
      const amb = ambienteStripe();
      return alterarPrecoNoStripe(
        { repo: repo(), stripe: amb.stripe, modo: amb.modo },
        context.userId,
        data.planId,
        data.novoPreco,
      );
    }),
  );

export const desvincularPrecoPlano = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) => idPlano.parse(input))
  .handler(async ({ data, context }) =>
    legivel(() =>
      desvincularPreco({ repo: repo(), modo: ambienteStripe().modo }, context.userId, data.planId),
    ),
  );

export const verificarPlanosStripe = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    legivel(() => {
      const amb = ambienteStripe();
      return verificarNoStripe(
        { repo: repo(), stripe: amb.stripe, modo: amb.modo },
        context.userId,
      );
    }),
  );

export const testarConfiguracaoStripe = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    legivel(() =>
      testarConfiguracao({ repo: repo(), userId: context.userId, ...ambienteStripe() }),
    ),
  );

export const getAuditoriaPlanos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input) =>
    z.object({ planId: z.string().uuid().nullable() }).parse(input ?? { planId: null }),
  )
  .handler(async ({ data, context }) =>
    legivel(async () => {
      await exigirAdmin(repo(), context.userId);
      return repo().listarAuditoria(data.planId, 50);
    }),
  );

/**
 * Receita real por cliente: valor do preço do Stripe da assinatura paga
 * (active/trialing), convertido para mensal. Só admin. Lê com a chave de
 * servidor porque a tabela de preços não é aberta ao navegador.
 */
export const getReceitaClientes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    legivel(async () => {
      await exigirAdmin(repo(), context.userId);
      const db = supabaseAdmin as unknown as {
        from: (t: string) => {
          select: (c: string) => {
            in: (k: string, v: string[]) => Promise<{ data: unknown[] | null; error: unknown }>;
          };
        };
      };
      const { data: assins } = await db
        .from("assinaturas")
        .select("user_id, modo, status, stripe_price_id")
        .in("status", ["active", "trialing"]);
      const lista = (assins ?? []) as {
        user_id: string;
        modo: string;
        stripe_price_id: string | null;
      }[];
      const ids = [...new Set(lista.map((a) => a.stripe_price_id).filter(Boolean))] as string[];
      const { data: precos } = ids.length
        ? await db
            .from("plan_stripe_prices")
            .select("stripe_price_id, valor_centavos, intervalo, intervalo_qtd")
            .in("stripe_price_id", ids)
        : { data: [] };
      const porPreco = new Map(
        (
          (precos ?? []) as {
            stripe_price_id: string;
            valor_centavos: number;
            intervalo: string;
            intervalo_qtd: number;
          }[]
        ).map((p) => [p.stripe_price_id, p]),
      );
      return lista.map((a) => {
        const p = a.stripe_price_id ? porPreco.get(a.stripe_price_id) : undefined;
        return {
          user_id: a.user_id,
          modo: a.modo,
          mensalCentavos: p
            ? valorMensalCentavos(p.valor_centavos, p.intervalo, p.intervalo_qtd)
            : null,
        };
      });
    }),
  );
