import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  garantirAutorizacaoEmpresaServer,
  resolveServerDb,
} from "@/integrations/supabase/server-db.server";
import {
  STATUS_PLANO_MEDIDAS_STATE,
  criarEstadoInicialMedidas,
  type MedidasPreventivasState,
} from "./medidas-preventivas-store";

function parseMedidasJson(raw: unknown): MedidasPreventivasState | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<MedidasPreventivasState>;
    return {
      acoes: Array.isArray(parsed.acoes) ? parsed.acoes : [],
      controles: Array.isArray(parsed.controles) ? parsed.controles : [],
      rejeitadas: Array.isArray(parsed.rejeitadas) ? parsed.rejeitadas : [],
      catalogoCustom: Array.isArray(parsed.catalogoCustom) ? parsed.catalogoCustom : [],
    };
  } catch {
    return null;
  }
}

function isTabelaPlanoAusente(err: any): boolean {
  if (!err) return false;
  const code = String(err.code ?? "");
  const msg = String(err.message ?? "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    /plano_acao_medidas.*does not exist/i.test(msg) ||
    /Could not find the table/i.test(msg)
  );
}

export const getMedidasPreventivasEmpresa = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    z.object({ empresaId: z.string().min(1) }).parse(raw),
  )
  .handler(async ({ data, context }): Promise<{ state: MedidasPreventivasState; encontrado: boolean }> => {
    const db = resolveServerDb(context.supabase);
    await garantirAutorizacaoEmpresaServer(context.userId, data.empresaId, context.supabase);

    const { data: dedRow, error: dedErr } = await db
      .from("plano_acao_medidas")
      .select("empresa_id,state,version,updated_at")
      .eq("empresa_id", data.empresaId)
      .maybeSingle();

    if (!dedErr) {
      if (!dedRow) {
        return { state: criarEstadoInicialMedidas(), encontrado: false };
      }
      const parsed =
        typeof dedRow.state === "string"
          ? parseMedidasJson(dedRow.state)
          : (dedRow.state as Partial<MedidasPreventivasState> | null);
      return {
        state: {
          acoes: Array.isArray(parsed?.acoes) ? parsed!.acoes : [],
          controles: Array.isArray(parsed?.controles) ? parsed!.controles : [],
          rejeitadas: Array.isArray(parsed?.rejeitadas) ? parsed!.rejeitadas : [],
          catalogoCustom: Array.isArray(parsed?.catalogoCustom) ? parsed!.catalogoCustom : [],
          ...(Array.isArray(parsed?.excluidosIds) ? { excluidosIds: parsed!.excluidosIds } : {}),
        },
        encontrado: true,
      };
    }

    if (!isTabelaPlanoAusente(dedErr)) throw dedErr;

    const { data: rows, error: cmErr } = await db
      .from("control_measures")
      .select("id,description,updated_at")
      .eq("empresa_id", data.empresaId)
      .eq("status", STATUS_PLANO_MEDIDAS_STATE)
      .order("updated_at", { ascending: false })
      .limit(1);

    if (cmErr) throw cmErr;
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) {
      return { state: criarEstadoInicialMedidas(), encontrado: false };
    }
    return {
      state: parseMedidasJson(row.description) ?? criarEstadoInicialMedidas(),
      encontrado: true,
    };
  });

export const salvarMedidasPreventivasEmpresa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    raw as { empresaId: string; state: MedidasPreventivasState },
  )
  .handler(async ({ data, context }): Promise<{ ok: true; atualizadoEm: string }> => {
    if (!data?.empresaId?.trim()) {
      throw new Error("Selecione uma empresa para salvar as medidas do Plano de Ação.");
    }
    const db = resolveServerDb(context.supabase);
    await garantirAutorizacaoEmpresaServer(context.userId, data.empresaId, context.supabase);

    const normalizado: MedidasPreventivasState = {
      acoes: Array.isArray(data.state?.acoes) ? data.state.acoes : [],
      controles: Array.isArray(data.state?.controles) ? data.state.controles : [],
      rejeitadas: Array.isArray(data.state?.rejeitadas) ? data.state.rejeitadas : [],
      catalogoCustom: Array.isArray(data.state?.catalogoCustom) ? data.state.catalogoCustom : [],
      ...(Array.isArray(data.state?.excluidosIds) && data.state.excluidosIds.length > 0
        ? { excluidosIds: data.state.excluidosIds }
        : {}),
    };
    const nowIso = new Date().toISOString();

    const { data: existingDed, error: dedSelErr } = await db
      .from("plano_acao_medidas")
      .select("version")
      .eq("empresa_id", data.empresaId)
      .maybeSingle();

    const tabelaAusente = isTabelaPlanoAusente(dedSelErr);

    if (!tabelaAusente) {
      if (dedSelErr) throw dedSelErr;
      const nextVersion = existingDed?.version ? Number(existingDed.version) + 1 : 1;
      const { data: savedDed, error: saveDedErr } = existingDed
        ? await db
            .from("plano_acao_medidas")
            .update({
              state: normalizado,
              version: nextVersion,
              updated_by: context.userId,
            })
            .eq("empresa_id", data.empresaId)
            .eq("version", Number(existingDed.version))
            .select("updated_at")
            .maybeSingle()
        : await db
            .from("plano_acao_medidas")
            .insert({
              empresa_id: data.empresaId,
              state: normalizado,
              version: 1,
              updated_by: context.userId,
            })
            .select("updated_at")
            .single();

      if (saveDedErr) throw saveDedErr;
      if (!savedDed) {
        throw new Error(
          "Conflito de edição simultânea detectado no Plano de Ação. Recarregue os dados antes de salvar novamente.",
        );
      }
      return { ok: true, atualizadoEm: String(savedDed.updated_at ?? nowIso) };
    }

    const jsonDesc = JSON.stringify(normalizado);

    const { data: existentes, error: selErr } = await db
      .from("control_measures")
      .select("id")
      .eq("empresa_id", data.empresaId)
      .eq("status", STATUS_PLANO_MEDIDAS_STATE)
      .order("updated_at", { ascending: false })
      .limit(1);

    if (selErr) throw selErr;
    const targetId = Array.isArray(existentes) && existentes[0]?.id ? String(existentes[0].id) : null;

    const res = targetId
      ? await db
          .from("control_measures")
          .update({
            description: jsonDesc,
            perigo: `Plano de Ação SST (${normalizado.acoes.length} ação/ões aprovada(s))`,
            validated: true,
            validated_at: nowIso,
            validated_by: context.userId,
          })
          .eq("id", targetId)
          .eq("empresa_id", data.empresaId)
          .select("id,updated_at")
          .single()
      : await db
          .from("control_measures")
          .insert({
            empresa_id: data.empresaId,
            dominio: "plano_acao_medidas",
            perigo: `Plano de Ação SST (${normalizado.acoes.length} ação/ões aprovada(s))`,
            control_type: "recomendada",
            status: STATUS_PLANO_MEDIDAS_STATE,
            description: jsonDesc,
            validated: true,
            validated_at: nowIso,
            validated_by: context.userId,
            created_by: context.userId,
          })
          .select("id,updated_at")
          .single();

    if (res.error) throw res.error;
    return { ok: true, atualizadoEm: String(res.data?.updated_at ?? nowIso) };
  });
