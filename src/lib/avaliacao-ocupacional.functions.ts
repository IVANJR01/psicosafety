import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  garantirAutorizacaoEmpresaServer,
  resolveServerDb,
} from "@/integrations/supabase/server-db.server";
import {
  autorizarAcessoEmpresaCampo,
  ehErroEsquemaAusente,
  MARCADOR_CAMPO_EXCLUSIVO,
  STATUS_AVALIACAO_INTERNA,
  STATUS_EFETIVO_INTERNO,
  validarInputAvaliacaoOcupacional,
  validarInputEfetivoGes,
  type InputSalvarAvaliacaoOcupacional,
  type InputSalvarEfetivoGes,
  type RegistroAvaliacaoOcupacional,
  type RegistroEfetivoGes,
} from "./avaliacao-ocupacional-server";

export type RegistrosCampoEmpresaResult = {
  efetivos: RegistroEfetivoGes[];
  avaliacoes: RegistroAvaliacaoOcupacional[];
  armazenamento: "tabelas_dedicadas" | "compatibilidade_control_measures";
};

function parseJsonSeguro<T>(raw: unknown): T | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function lerEfetivosDoModuloSetores(
  empresaId: string,
  db: any,
): Promise<RegistroEfetivoGes[]> {
  try {
    const { data, error } = await db
      .from("empresa_setores")
      .select("id,empresa_id,ges,nome,num_trabalhadores,created_at")
      .eq("empresa_id", empresaId)
      .eq("status", "active");
    if (error) {
      if (ehErroEsquemaAusente(error)) return [];
      throw error;
    }
    return (data ?? [])
      .filter((r: any) => Number.isInteger(Number(r.num_trabalhadores)) && Number(r.num_trabalhadores) > 0)
      .map((r: any) => ({
        id: `setor:${r.id}`,
        empresaId: String(r.empresa_id),
        setorId: String(r.id),
        ges: String(r.ges || r.nome || "").trim(),
        setorNome: String(r.nome || r.ges || "").trim(),
        numTrabalhadores: Number(r.num_trabalhadores),
        atualizadoEm: r.created_at ?? null,
      }));
  } catch (err) {
    if (ehErroEsquemaAusente(err)) return [];
    throw err;
  }
}

export const getRegistrosCampoEmpresa = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    z
      .object({
        empresaId: z.string().min(1),
        campanhaId: z.string().nullable().optional(),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }): Promise<RegistrosCampoEmpresaResult> => {
    const db = resolveServerDb(context.supabase);
    await garantirAutorizacaoEmpresaServer(context.userId, data.empresaId, context.supabase);

    const efetivosSetores = await lerEfetivosDoModuloSetores(data.empresaId, db);

    // 1. Tenta tabelas dedicadas (após migration aplicada)
    try {
      const [efRes, avRes] = await Promise.all([
        db
          .from("ges_efetivos")
          .select("*")
          .eq("empresa_id", data.empresaId)
          .order("ges", { ascending: true }),
        (() => {
          let q = db
            .from("avaliacoes_ocupacionais")
            .select("*")
            .eq("empresa_id", data.empresaId)
            .order("data_avaliacao", { ascending: false });
          if (data.campanhaId) {
            q = q.or(`campanha_id.eq.${data.campanhaId},campanha_id.is.null`);
          }
          return q;
        })(),
      ]);

      if (!efRes.error && !avRes.error) {
        const efetivosDedicados: RegistroEfetivoGes[] = (efRes.data ?? []).map((r: any) => ({
          id: String(r.id),
          empresaId: String(r.empresa_id),
          setorId: r.setor_id ?? null,
          ges: String(r.ges ?? ""),
          setorNome: String(r.setor_nome ?? r.ges ?? ""),
          numTrabalhadores: Number(r.num_trabalhadores ?? 0),
          observacao: r.observacao ?? undefined,
          atualizadoEm: r.updated_at ?? r.created_at ?? null,
        }));

        const avaliacoesDedicadas: RegistroAvaliacaoOcupacional[] = (avRes.data ?? []).map((r: any) => ({
          id: String(r.id),
          empresaId: String(r.empresa_id),
          campanhaId: r.campanha_id ?? null,
          ges: String(r.ges ?? ""),
          setorNome: r.setor_nome ?? null,
          localTrabalho: r.local_trabalho ?? undefined,
          atividade: r.atividade ?? undefined,
          origemPerigo: r.origem_perigo === "campo_exclusivo" ? "campo_exclusivo" : "catalogo_mte",
          fonteIdentificacao: r.fonte_identificacao ?? undefined,
          fonteCircunstancia: r.fonte_circunstancia ?? undefined,
          trabalhadoresExpostos:
            r.trabalhadores_expostos != null ? Number(r.trabalhadores_expostos) : null,
          dimId: r.dim_id ?? null,
          perigo: String(r.perigo ?? ""),
          agente: String(r.agente ?? ""),
          consequencia: String(r.consequencia ?? ""),
          prob: Number(r.prob) as 1 | 2 | 3 | 4 | 5,
          sev: Number(r.sev) as 1 | 2 | 3 | 4 | 5,
          probSemControles: r.prob_sem_controles != null ? (Number(r.prob_sem_controles) as 1 | 2 | 3 | 4 | 5) : null,
          probResidual: r.prob_residual != null ? (Number(r.prob_residual) as 1 | 2 | 3 | 4 | 5) : null,
          sevResidual: r.sev_residual != null ? (Number(r.sev_residual) as 1 | 2 | 3 | 4 | 5) : null,
          evidencias: Array.isArray(r.evidencias) ? r.evidencias.map(String) : [],
          evidenciaDetalhe: r.evidencia_detalhe ?? undefined,
          observacoes: r.observacoes ?? undefined,
          condicoesReais: r.condicoes_reais ?? undefined,
          frequenciaExposicao: r.frequencia_exposicao ?? undefined,
          duracaoExposicao: r.duracao_exposicao ?? undefined,
          eficaciaControles: r.eficacia_controles ?? undefined,
          controlesExistentes: String(r.controles_existentes ?? ""),
          controlesAvaliados: Array.isArray(r.controles_avaliados) ? r.controles_avaliados : undefined,
          decisaoTecnica: r.decisao_tecnica ?? undefined,
          statusAvaliacao: r.status_avaliacao ?? undefined,
          anexos: Array.isArray(r.anexos) ? r.anexos : undefined,
          historico: Array.isArray(r.historico) ? r.historico : undefined,
          justificativa: String(r.justificativa ?? ""),
          medidasRecomendadas: Array.isArray(r.medidas_recomendadas)
            ? r.medidas_recomendadas.map(String)
            : undefined,
          acoesPlano: Array.isArray(r.acoes_plano) ? r.acoes_plano : undefined,
          responsavelNome: String(r.responsavel_nome ?? ""),
          dataAvaliacao: String(r.data_avaliacao ?? ""),
          atualizadoEm: r.updated_at ?? r.created_at ?? null,
        }));

        return {
          efetivos: efetivosDedicados.length > 0 ? efetivosDedicados : efetivosSetores,
          avaliacoes: avaliacoesDedicadas,
          armazenamento: "tabelas_dedicadas",
        };
      }
      if (!ehErroEsquemaAusente(efRes.error) && !ehErroEsquemaAusente(avRes.error)) {
        throw efRes.error || avRes.error;
      }
    } catch (err) {
      if (!ehErroEsquemaAusente(err)) throw err;
    }

    // 2. Fallback compatível antes da migration usando control_measures com marcadores internos `__*`
    const { data: cmRows, error: cmErr } = await db
      .from("control_measures")
      .select("*")
      .eq("empresa_id", data.empresaId)
      .in("status", [STATUS_EFETIVO_INTERNO, STATUS_AVALIACAO_INTERNA])
      .order("updated_at", { ascending: false });

    if (cmErr) throw cmErr;

    const efetivosFallback: RegistroEfetivoGes[] = [];
    const avaliacoesFallback: RegistroAvaliacaoOcupacional[] = [];

    for (const row of cmRows ?? []) {
      if (row.status === STATUS_EFETIVO_INTERNO) {
        const payload = parseJsonSeguro<{
          ges?: string;
          setorNome?: string;
          setorId?: string | null;
          numTrabalhadores?: number;
          observacao?: string;
        }>(row.description);
        if (!payload || !Number.isFinite(Number(payload.numTrabalhadores))) continue;
        efetivosFallback.push({
          id: String(row.id),
          empresaId: String(row.empresa_id),
          setorId: row.setor_id ?? payload.setorId ?? null,
          ges: String(payload.ges ?? row.dominio ?? ""),
          setorNome: String(payload.setorNome ?? payload.ges ?? row.dominio ?? ""),
          numTrabalhadores: Number(payload.numTrabalhadores),
          observacao: payload.observacao,
          atualizadoEm: row.updated_at ?? row.created_at ?? null,
        });
      } else if (row.status === STATUS_AVALIACAO_INTERNA) {
        if (data.campanhaId && row.campanha_id && row.campanha_id !== data.campanhaId) continue;
        const payload = parseJsonSeguro<Partial<RegistroAvaliacaoOcupacional>>(row.description);
        if (!payload || !payload.perigo) continue;
        avaliacoesFallback.push({
          id: String(row.id),
          empresaId: String(row.empresa_id),
          campanhaId: row.campanha_id ?? null,
          ges: String(payload.ges ?? ""),
          setorNome: payload.setorNome ?? null,
          localTrabalho: payload.localTrabalho,
          atividade: payload.atividade,
          origemPerigo: payload.origemPerigo === "campo_exclusivo" ? "campo_exclusivo" : "catalogo_mte",
          fonteIdentificacao: payload.fonteIdentificacao,
          fonteCircunstancia: payload.fonteCircunstancia,
          trabalhadoresExpostos: payload.trabalhadoresExpostos ?? null,
          dimId:
            payload.dimId ??
            (row.dominio && row.dominio !== MARCADOR_CAMPO_EXCLUSIVO ? row.dominio : null),
          perigo: String(payload.perigo),
          agente: String(payload.agente ?? ""),
          consequencia: String(payload.consequencia ?? ""),
          prob: Number(payload.prob ?? 1) as 1 | 2 | 3 | 4 | 5,
          sev: Number(payload.sev ?? 1) as 1 | 2 | 3 | 4 | 5,
          probSemControles: payload.probSemControles ?? null,
          probResidual: payload.probResidual ?? null,
          sevResidual: payload.sevResidual ?? null,
          evidencias: Array.isArray(payload.evidencias) ? payload.evidencias : [],
          evidenciaDetalhe: payload.evidenciaDetalhe,
          observacoes: payload.observacoes,
          condicoesReais: payload.condicoesReais,
          frequenciaExposicao: payload.frequenciaExposicao,
          duracaoExposicao: payload.duracaoExposicao,
          eficaciaControles: payload.eficaciaControles,
          controlesExistentes: String(payload.controlesExistentes ?? ""),
          controlesAvaliados: Array.isArray(payload.controlesAvaliados)
            ? payload.controlesAvaliados
            : undefined,
          decisaoTecnica: payload.decisaoTecnica,
          statusAvaliacao: payload.statusAvaliacao,
          anexos: Array.isArray(payload.anexos) ? payload.anexos : undefined,
          historico: Array.isArray(payload.historico) ? payload.historico : undefined,
          justificativa: String(payload.justificativa ?? ""),
          medidasRecomendadas: Array.isArray(payload.medidasRecomendadas)
            ? payload.medidasRecomendadas
            : undefined,
          acoesPlano: Array.isArray(payload.acoesPlano) ? payload.acoesPlano : undefined,
          responsavelNome: String(payload.responsavelNome ?? row.responsible_name ?? ""),
          dataAvaliacao: String(payload.dataAvaliacao ?? row.implementation_date ?? ""),
          atualizadoEm: row.updated_at ?? row.created_at ?? null,
        });
      }
    }

    const mergedEfetivos =
      efetivosFallback.length > 0 ? efetivosFallback : efetivosSetores;

    return {
      efetivos: mergedEfetivos,
      avaliacoes: avaliacoesFallback,
      armazenamento: "compatibilidade_control_measures",
    };
  });

export const salvarEfetivoGes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => raw as InputSalvarEfetivoGes)
  .handler(async ({ data, context }): Promise<RegistroEfetivoGes> => {
    const db = resolveServerDb(context.supabase);
    const validado = validarInputEfetivoGes(data);
    await garantirAutorizacaoEmpresaServer(context.userId, validado.empresaId, context.supabase);

    // Best-effort em empresa_setores.num_trabalhadores se coluna já existir
    if (validado.setorId) {
      try {
        await db
          .from("empresa_setores")
          .update({ num_trabalhadores: validado.numTrabalhadores })
          .eq("id", validado.setorId)
          .eq("empresa_id", validado.empresaId);
      } catch {
        // Coluna ainda não migrada em produção: segue normalmente
      }
    }

    // 1. Tenta tabela dedicada ges_efetivos
    try {
      const payloadDb = {
        empresa_id: validado.empresaId,
        setor_id: validado.setorId,
        ges: validado.ges,
        setor_nome: validado.setorNome,
        num_trabalhadores: validado.numTrabalhadores,
        observacao: validado.observacao || null,
        updated_by: context.userId,
      };
      const { data: saved, error } = data.id && !data.id.startsWith("setor:")
        ? await db
            .from("ges_efetivos")
            .update(payloadDb)
            .eq("id", data.id)
            .eq("empresa_id", validado.empresaId)
            .select("*")
            .single()
        : await db
            .from("ges_efetivos")
            .upsert(payloadDb, { onConflict: "empresa_id,ges,setor_nome" })
            .select("*")
            .single();

      if (!error && saved) {
        return {
          id: String(saved.id),
          empresaId: String(saved.empresa_id),
          setorId: saved.setor_id ?? null,
          ges: String(saved.ges),
          setorNome: String(saved.setor_nome),
          numTrabalhadores: Number(saved.num_trabalhadores),
          observacao: saved.observacao ?? undefined,
          atualizadoEm: saved.updated_at ?? saved.created_at ?? null,
        };
      }
      if (error && !ehErroEsquemaAusente(error)) throw error;
    } catch (err) {
      if (!ehErroEsquemaAusente(err)) throw err;
    }

    // 2. Fallback compatível em control_measures
    const { data: existentes } = await db
      .from("control_measures")
      .select("id,description")
      .eq("empresa_id", validado.empresaId)
      .eq("status", STATUS_EFETIVO_INTERNO)
      .eq("dominio", validado.ges);

    const match = (existentes ?? []).find((r: any) => {
      const p = parseJsonSeguro<{ setorNome?: string }>(r.description);
      return (p?.setorNome ?? "").toLowerCase() === validado.setorNome.toLowerCase();
    });

    const jsonDesc = JSON.stringify({
      ges: validado.ges,
      setorNome: validado.setorNome,
      setorId: validado.setorId,
      numTrabalhadores: validado.numTrabalhadores,
      observacao: validado.observacao || undefined,
    });

    const targetId =
      data.id && !data.id.startsWith("setor:") ? data.id : match?.id;

    const res = targetId
      ? await db
          .from("control_measures")
          .update({
            setor_id: validado.setorId,
            dominio: validado.ges,
            perigo: `Efetivo real — ${validado.setorNome}`,
            description: jsonDesc,
          })
          .eq("id", targetId)
          .eq("empresa_id", validado.empresaId)
          .select("*")
          .single()
      : await db
          .from("control_measures")
          .insert({
            empresa_id: validado.empresaId,
            setor_id: validado.setorId,
            dominio: validado.ges,
            perigo: `Efetivo real — ${validado.setorNome}`,
            control_type: "recomendada",
            status: STATUS_EFETIVO_INTERNO,
            description: jsonDesc,
            created_by: context.userId,
          })
          .select("*")
          .single();

    if (res.error) throw res.error;
    return {
      id: String(res.data.id),
      empresaId: validado.empresaId,
      setorId: validado.setorId,
      ges: validado.ges,
      setorNome: validado.setorNome,
      numTrabalhadores: validado.numTrabalhadores,
      observacao: validado.observacao || undefined,
      atualizadoEm: res.data.updated_at ?? res.data.created_at ?? null,
    };
  });

export const salvarAvaliacaoOcupacional = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => raw as InputSalvarAvaliacaoOcupacional)
  .handler(async ({ data, context }): Promise<RegistroAvaliacaoOcupacional> => {
    const db = resolveServerDb(context.supabase);
    const validado = validarInputAvaliacaoOcupacional(data);
    await garantirAutorizacaoEmpresaServer(context.userId, validado.empresaId, context.supabase);

    // 1. Tenta tabela dedicada avaliacoes_ocupacionais
    try {
      const payloadDb = {
        empresa_id: validado.empresaId,
        campanha_id: validado.campanhaId ?? null,
        ges: validado.ges,
        setor_nome: validado.setorNome ?? null,
        local_trabalho: validado.localTrabalho ?? null,
        atividade: validado.atividade ?? null,
        origem_perigo: validado.origemPerigo,
        fonte_identificacao: validado.fonteIdentificacao ?? null,
        fonte_circunstancia: validado.fonteCircunstancia ?? null,
        trabalhadores_expostos: validado.trabalhadoresExpostos ?? null,
        dim_id: validado.dimId ?? null,
        perigo: validado.perigo,
        agente: validado.agente,
        consequencia: validado.consequencia,
        prob: validado.prob,
        sev: validado.sev,
        prob_sem_controles: validado.probSemControles ?? null,
        prob_residual: validado.probResidual ?? null,
        sev_residual: validado.sevResidual ?? null,
        evidencias: validado.evidencias,
        evidencia_detalhe: validado.evidenciaDetalhe ?? null,
        observacoes: validado.observacoes ?? null,
        condicoes_reais: validado.condicoesReais ?? null,
        frequencia_exposicao: validado.frequenciaExposicao ?? null,
        duracao_exposicao: validado.duracaoExposicao ?? null,
        eficacia_controles: validado.eficaciaControles ?? null,
        controles_existentes: validado.controlesExistentes,
        controles_avaliados: validado.controlesAvaliados ?? [],
        decisao_tecnica: validado.decisaoTecnica ?? null,
        status_avaliacao: validado.statusAvaliacao ?? "concluida",
        anexos: validado.anexos ?? [],
        historico: validado.historico ?? [],
        justificativa: validado.justificativa,
        medidas_recomendadas: validado.medidasRecomendadas ?? [],
        acoes_plano: validado.acoesPlano ?? [],
        responsavel_nome: validado.responsavelNome,
        data_avaliacao: validado.dataAvaliacao,
        updated_by: context.userId,
      };

      const res = data.id
        ? await db
            .from("avaliacoes_ocupacionais")
            .update(payloadDb)
            .eq("id", data.id)
            .eq("empresa_id", validado.empresaId)
            .select("*")
            .single()
        : await db
            .from("avaliacoes_ocupacionais")
            .insert({ ...payloadDb, created_by: context.userId })
            .select("*")
            .single();

      if (!res.error && res.data) {
        return {
          ...validado,
          id: String(res.data.id),
          atualizadoEm: res.data.updated_at ?? res.data.created_at ?? null,
        };
      }
      if (res.error && !ehErroEsquemaAusente(res.error)) throw res.error;
    } catch (err) {
      if (!ehErroEsquemaAusente(err)) throw err;
    }

    // 2. Fallback compatível em control_measures
    const jsonDesc = JSON.stringify(validado);
    const baseRow = {
      empresa_id: validado.empresaId,
      campanha_id: validado.campanhaId ?? null,
      dominio: validado.dimId ?? MARCADOR_CAMPO_EXCLUSIVO,
      perigo: validado.perigo,
      control_type: "recomendada" as const,
      status: STATUS_AVALIACAO_INTERNA,
      description: jsonDesc,
      evidence_description: validado.evidencias.join("; "),
      responsible_name: validado.responsavelNome,
      implementation_date: validado.dataAvaliacao,
      validated: true,
      validated_at: new Date().toISOString(),
      validated_by: context.userId,
      notes: validado.justificativa,
    };

    const res = data.id
      ? await db
          .from("control_measures")
          .update(baseRow)
          .eq("id", data.id)
          .eq("empresa_id", validado.empresaId)
          .eq("status", STATUS_AVALIACAO_INTERNA)
          .select("*")
          .single()
      : await db
          .from("control_measures")
          .insert({ ...baseRow, created_by: context.userId })
          .select("*")
          .single();

    if (res.error) throw res.error;
    return {
      ...validado,
      id: String(res.data.id),
      atualizadoEm: res.data.updated_at ?? res.data.created_at ?? null,
    };
  });

export const excluirAvaliacaoOcupacional = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    z
      .object({
        id: z.string().min(1),
        empresaId: z.string().min(1),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    const db = resolveServerDb(context.supabase);
    await garantirAutorizacaoEmpresaServer(context.userId, data.empresaId, context.supabase);

    try {
      const { error } = await db
        .from("avaliacoes_ocupacionais")
        .delete()
        .eq("id", data.id)
        .eq("empresa_id", data.empresaId);
      if (!error) return { ok: true };
      if (!ehErroEsquemaAusente(error)) throw error;
    } catch (err) {
      if (!ehErroEsquemaAusente(err)) throw err;
    }

    const { error } = await db
      .from("control_measures")
      .delete()
      .eq("id", data.id)
      .eq("empresa_id", data.empresaId)
      .eq("status", STATUS_AVALIACAO_INTERNA);
    if (error) throw error;
    return { ok: true };
  });
