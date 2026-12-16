import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  validarLimiteCriacaoCampanha,
  validarLimiteCriacaoEmpresa,
  type PlanLimitsRow,
} from "./plan-limits-server";

function genCodigoEmpresa() {
  return `E${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
}

function genCodigoCampanha() {
  return Math.random().toString(36).slice(2, 10).toUpperCase();
}

async function carregarContextoPlanoUsuario(userId: string) {
  const [{ data: profile, error: profErr }, { data: roleRows, error: roleErr }] = await Promise.all([
    supabaseAdmin
      .from("profiles")
      .select("user_id, account_type, plan_id, status, empresa_id")
      .eq("user_id", userId)
      .maybeSingle(),
    supabaseAdmin.from("user_roles").select("role").eq("user_id", userId),
  ]);
  if (profErr) throw profErr;
  if (roleErr) throw roleErr;

  const roles = (roleRows ?? []).map((r: any) => String(r.role));
  const planId = (profile as any)?.plan_id ?? null;
  let plan: PlanLimitsRow | null = null;
  if (planId) {
    const { data: p, error: planErr } = await supabaseAdmin
      .from("plans" as any)
      .select("id, nome, tipo, max_empresas, max_avaliacoes, ativo, stripe_price_id")
      .eq("id", planId)
      .maybeSingle();
    if (planErr) throw planErr;
    if (p) plan = p as unknown as PlanLimitsRow;
  }
  return {
    roles,
    accountType: ((profile as any)?.account_type ?? "empresa_direta") as string,
    status: ((profile as any)?.status ?? null) as string | null,
    profileEmpresaId: ((profile as any)?.empresa_id ?? null) as string | null,
    plan,
  };
}

export const criarEmpresaComLimite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        nome: z.string().min(1),
        extra: z.record(z.string(), z.unknown()).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const ctx = await carregarContextoPlanoUsuario(userId);
    const isAdmin = ctx.roles.includes("admin") || ctx.accountType === "admin";

    const { count: empresasAtuais, error: countErr } = await supabaseAdmin
      .from("empresas")
      .select("id", { count: "exact", head: true })
      .eq("owner_user_id", userId);
    if (countErr) throw countErr;

    const check = validarLimiteCriacaoEmpresa({
      roles: ctx.roles,
      accountType: ctx.accountType,
      status: ctx.status,
      plan: ctx.plan,
      empresasAtuais: empresasAtuais ?? 0,
    });
    if (!check.ok) {
      throw new Error(check.motivo);
    }

    const extra = (data.extra ?? {}) as Record<string, any>;
    const payload: Record<string, any> = {
      nome: data.nome,
      owner_user_id: userId,
      cnpj: extra.cnpj ?? null,
      razao_social: extra.razao_social ?? null,
      telefone: extra.telefone ?? null,
      email: extra.email ?? null,
      endereco: extra.endereco ?? null,
      cidade: extra.cidade ?? null,
      estado: extra.estado ?? null,
      responsavel_nome: extra.responsavel_nome ?? null,
      responsavel_cargo: extra.responsavel_cargo ?? null,
      cnae: extra.cnae ?? null,
      grau_risco: extra.grau_risco ?? null,
      num_trabalhadores: extra.num_trabalhadores ?? null,
      resp_formacao: extra.resp_formacao ?? null,
      resp_registro: extra.resp_registro ?? null,
      logo_url: extra.logo_url ?? null,
    };

    for (let i = 0; i < 5; i++) {
      const codigo = genCodigoEmpresa();
      const { data: inserted, error } = await supabaseAdmin
        .from("empresas")
        .insert({ ...payload, codigo } as any)
        .select()
        .single();

      if (!error && inserted) {
        // Trava pós-inserção contra concorrência simultânea acima de max_empresas
        if (!isAdmin && ctx.plan && ctx.plan.max_empresas > 0) {
          const { count: aposInsercao } = await supabaseAdmin
            .from("empresas")
            .select("id", { count: "exact", head: true })
            .eq("owner_user_id", userId);
          if ((aposInsercao ?? 0) > ctx.plan.max_empresas) {
            await supabaseAdmin.from("empresas").delete().eq("id", (inserted as any).id);
            throw new Error(
              `Limite de empresas do plano (${ctx.plan.max_empresas}) atingido.`,
            );
          }
        }
        return inserted as any;
      }
      if (error && !String(error.message).includes("duplicate")) throw error;
    }

    throw new Error("Não foi possível gerar um código único para a empresa.");
  });

export const criarCampanhaComLimite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        empresa_id: z.string().uuid(),
        nome: z.string().min(1),
        inicio: z.string().min(1),
        fim: z.string().nullable(),
        ativa: z.boolean(),
        campaign_type: z.enum(["general", "sector_reassessment", "complementary"]),
        scope_mode: z.enum(["all_sectors", "selected_sectors"]),
        parent_campaign_id: z.string().uuid().nullable(),
        notes: z.string().nullable(),
        setor_ids: z.array(z.string().uuid()),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;
    if (data.scope_mode === "selected_sectors" && data.setor_ids.length === 0) {
      throw new Error("Selecione pelo menos 1 setor/GES para a campanha.");
    }

    const ctx = await carregarContextoPlanoUsuario(userId);
    const { data: empRow, error: empErr } = await supabaseAdmin
      .from("empresas")
      .select("id, nome, codigo, owner_user_id")
      .eq("id", data.empresa_id)
      .maybeSingle();
    if (empErr) throw empErr;
    if (!empRow) throw new Error("Empresa não encontrada.");

    const empresaAutorizada =
      (empRow as any).owner_user_id === userId || ctx.profileEmpresaId === data.empresa_id;

    // Conta respostas (avaliações) nas empresas sob responsabilidade da conta
    let avaliacoesAtuais = 0;
    if (ctx.accountType === "consultor") {
      const { data: emps } = await supabaseAdmin
        .from("empresas")
        .select("id")
        .eq("owner_user_id", userId);
      const ids = (emps ?? []).map((e: any) => e.id);
      if (ids.length > 0) {
        const { count } = await supabaseAdmin
          .from("respostas")
          .select("id", { count: "exact", head: true })
          .in("empresa_id", ids);
        avaliacoesAtuais = count ?? 0;
      }
    } else if (ctx.accountType !== "admin") {
      const { count } = await supabaseAdmin
        .from("respostas")
        .select("id", { count: "exact", head: true })
        .eq("empresa_id", data.empresa_id);
      avaliacoesAtuais = count ?? 0;
    }

    const check = validarLimiteCriacaoCampanha({
      roles: ctx.roles,
      accountType: ctx.accountType,
      status: ctx.status,
      empresaAutorizada,
      plan: ctx.plan,
      avaliacoesAtuais,
    });
    if (!check.ok) {
      throw new Error(check.motivo);
    }

    for (let i = 0; i < 5; i++) {
      const codigo = genCodigoCampanha();
      const { data: inserted, error } = await supabaseAdmin
        .from("campanhas")
        .insert({
          empresa_id: data.empresa_id,
          nome: data.nome,
          inicio: data.inicio,
          fim: data.fim,
          ativa: data.ativa,
          campaign_type: data.campaign_type,
          scope_mode: data.scope_mode,
          parent_campaign_id: data.parent_campaign_id,
          notes: data.notes,
          codigo,
        })
        .select("*, empresas(nome, codigo)")
        .single();

      if (!error && inserted) {
        if (data.scope_mode === "selected_sectors" && data.setor_ids.length > 0) {
          const rows = data.setor_ids.map((sid) => ({
            campaign_id: (inserted as any).id,
            empresa_id: data.empresa_id,
            setor_id: sid,
          }));
          const { error: secErr } = await supabaseAdmin.from("campaign_sectors").insert(rows);
          if (secErr) {
            await supabaseAdmin.from("campanhas").delete().eq("id", (inserted as any).id);
            throw secErr;
          }
        }
        return inserted as any;
      }
      if (error && !String(error.message).includes("duplicate")) throw error;
    }

    throw new Error("Não foi possível gerar um código único para a campanha.");
  });
