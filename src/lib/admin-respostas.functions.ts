import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { CampanhaComEmpresa } from "./campanhas";
import type { Answers, Dimension } from "./copsoq";
import { carregarDimensoesServidor } from "./respostas-dimensoes.server";
import {
  executarOcultacaoRespostaServer,
  montarPayloadPainelAdmin,
  type EmpresaComOwner,
  type PainelAdminDados,
} from "./admin-respostas-server";
import type { Resposta } from "./respostas";
import { grupoSelecionado, separarPorVersao } from "./versoes-respostas";
import { idsRespostasOcultas, semOcultas } from "@/lib/respostas-ocultas";

/**
 * Endpoint server-side para as rotas `/admin`, `/admin/relatorio` e `/admin/comparativo`.
 * Aplica autorização explícita por empresa e papel no servidor:
 * - Somente `admin` ou `tecnico` (restrito às suas empresas) recebe `respostas` individuais.
 * - `visualizador` e `consultor` sem papel técnico recebem `respostas: []` e apenas `resumos`
 *   agregados com proteção de grupos `< 3` e anti-inferência estatística.
 */
export const getDadosPainelAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PainelAdminDados> => {
    const { userId } = context;

    const [{ data: profile }, { data: roleRows }] = await Promise.all([
      supabaseAdmin.from("profiles").select("empresa_id").eq("user_id", userId).maybeSingle(),
      supabaseAdmin.from("user_roles").select("role").eq("user_id", userId),
    ]);

    const roles = (roleRows ?? []).map((r) => String(r.role));
    const profileEmpresaId = profile?.empresa_id ?? null;
    const ehAdmin = roles.includes("admin");

    let empQuery = supabaseAdmin
      .from("empresas")
      .select(
        "id,codigo,nome,created_at,owner_user_id,logo_url,cnpj,razao_social,telefone,email,endereco,cidade,estado,responsavel_nome,responsavel_cargo,cnae,grau_risco,num_trabalhadores,resp_formacao,resp_registro",
      )
      // Arquivada sai do painel (as respostas continuam guardadas no banco).
      .is("archived_at", null)
      .order("created_at", { ascending: false });
    if (!ehAdmin) {
      if (profileEmpresaId) {
        empQuery = empQuery.or(`owner_user_id.eq.${userId},id.eq.${profileEmpresaId}`);
      } else {
        empQuery = empQuery.eq("owner_user_id", userId);
      }
    }

    const { data: empRows, error: empErr } = await empQuery;
    if (empErr) throw empErr;

    const empresas: EmpresaComOwner[] = (empRows ?? []).map((row) => ({
      id: row.id,
      codigo: row.codigo,
      nome: row.nome,
      criadoEm: row.created_at,
      owner_user_id: row.owner_user_id ?? null,
      logo_url: row.logo_url ?? null,
      cnpj: row.cnpj ?? null,
      razao_social: row.razao_social ?? null,
      telefone: row.telefone ?? null,
      email: row.email ?? null,
      endereco: row.endereco ?? null,
      cidade: row.cidade ?? null,
      estado: row.estado ?? null,
      responsavel_nome: row.responsavel_nome ?? null,
      responsavel_cargo: row.responsavel_cargo ?? null,
      cnae: row.cnae ?? null,
      grau_risco: row.grau_risco ?? null,
      num_trabalhadores: row.num_trabalhadores ?? null,
      resp_formacao: row.resp_formacao ?? null,
      resp_registro: row.resp_registro ?? null,
    }));

    const empIds = empresas.map((e) => e.id);
    if (empIds.length === 0) {
      return montarPayloadPainelAdmin({
        userId,
        roles,
        profileEmpresaId,
        empresas: [],
        campanhas: [],
        respostas: [],
        dimensoesPorVersao: new Map(),
        versoesCatalogo: [],
      });
    }

    const empMap = new Map(empresas.map((e) => [e.id, e]));

    async function fetchAllRespostas() {
      const pageSize = 1000;
      const rows: any[] = [];
      for (let from = 0; ; from += pageSize) {
        let q = supabaseAdmin
          .from("respostas")
          .select(
            "id,empresa_id,codigo_empresa,nome_empresa,setor,funcao,answers,created_at,campanha_id,versao_id",
          )
          .order("created_at", { ascending: false })
          // Desempate estável: sem ele, linhas com o mesmo created_at podem
          // repetir ou faltar entre as páginas.
          .order("id")
          .range(from, from + pageSize - 1);
        if (!ehAdmin) {
          q = q.in("empresa_id", empIds);
        }
        const { data, error } = await q;
        if (error) throw error;
        const batch = data ?? [];
        rows.push(...batch);
        if (batch.length < pageSize) break;
      }
      // Admin lê todas as respostas: tira só as de empresas arquivadas.
      let visiveis = rows;
      if (ehAdmin) {
        const { data: arq, error: arqErr } = await supabaseAdmin
          .from("empresas")
          .select("id")
          .not("archived_at", "is", null);
        if (arqErr) throw arqErr;
        const arquivadas = new Set((arq ?? []).map((e) => e.id));
        if (arquivadas.size) visiveis = rows.filter((r) => !arquivadas.has(r.empresa_id));
      }
      // Respostas ocultas ficam guardadas, mas fora dos cálculos.
      return semOcultas(visiveis, await idsRespostasOcultas(supabaseAdmin as any));
    }

    const [{ data: campRows, error: campErr }, respRows, { data: versoesRows }] = await Promise.all(
      [
        supabaseAdmin
          .from("campanhas")
          .select("*")
          .in("empresa_id", empIds)
          .order("created_at", { ascending: false }),
        fetchAllRespostas(),
        supabaseAdmin.from("questionario_versoes").select("id,nome,codigo"),
      ],
    );

    if (campErr) throw campErr;

    const campanhas: CampanhaComEmpresa[] = (campRows ?? []).map((c: any) => {
      const emp = empMap.get(c.empresa_id);
      return {
        ...c,
        empresa_nome: emp?.nome ?? "",
        empresa_codigo: emp?.codigo ?? "",
      };
    });

    const respostas: Resposta[] = (respRows ?? []).map((r) => ({
      id: r.id,
      empresaId: r.empresa_id ?? null,
      codigoEmpresa: r.codigo_empresa,
      nomeEmpresa: r.nome_empresa,
      setor: r.setor ?? "",
      cargo: r.funcao ?? "",
      answers: r.answers as Answers,
      criadoEm: r.created_at,
      campanhaId: r.campanha_id ?? null,
      versaoId: r.versao_id ?? null,
    }));

    // Carrega apenas as estruturas de versão efetivamente referenciadas caso seja modo agregado
    const versaoIds = new Set<string>();
    for (const emp of empresas) {
      const respsEmp = respostas.filter(
        (r) => r.empresaId === emp.id || r.codigoEmpresa === emp.codigo,
      );
      const grupo = grupoSelecionado(separarPorVersao(respsEmp), null);
      if (grupo?.versaoId) versaoIds.add(grupo.versaoId);
    }

    const dimensoesPorVersao = new Map<string, Dimension[]>();
    if (!roles.includes("admin") && !roles.includes("tecnico") && versaoIds.size > 0) {
      await Promise.all(
        [...versaoIds].map(async (vid) => {
          dimensoesPorVersao.set(vid, await carregarDimensoesServidor(vid));
        }),
      );
    }

    return montarPayloadPainelAdmin({
      userId,
      roles,
      profileEmpresaId,
      empresas,
      campanhas,
      respostas,
      dimensoesPorVersao,
      versoesCatalogo: (versoesRows ?? []) as Array<{ id: string; nome: string; codigo?: string }>,
    });
  });

/**
 * OCULTA uma resposta órfã (sem setor atribuído). Regra nº 1: nenhuma resposta
 * é apagada. A resposta fica guardada, sai dos cálculos e pode voltar com
 * `reexibirRespostaAdmin`.
 * - Exige papel explícito `admin` em `user_roles`.
 * - Rejeita divergência de `empresaId` (anti-IDOR).
 * - Executa só via RPC transacional `ocultar_resposta_auditada` (proposta em
 *   supabase/propostas/respostas_ocultar_em_vez_de_apagar.sql), que grava a
 *   auditoria na mesma transação.
 */
export const ocultarRespostaExcepcionalAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        respostaId: z.string().uuid(),
        empresaId: z.string().uuid().optional(),
        motivo: z.string().min(10).max(500),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;

    return executarOcultacaoRespostaServer(
      {
        fetchUserRoles: async (uid) => {
          const { data: roleRows, error } = await supabaseAdmin
            .from("user_roles")
            .select("role")
            .eq("user_id", uid);
          if (error) throw error;
          return (roleRows ?? []).map((r) => String(r.role));
        },
        fetchRespostaMeta: async (rid) => {
          const { data: row, error } = await supabaseAdmin
            .from("respostas")
            .select("id,empresa_id,setor")
            .eq("id", rid)
            .maybeSingle();
          if (error) throw error;
          return row
            ? { id: row.id, empresa_id: row.empresa_id ?? null, setor: row.setor ?? null }
            : null;
        },
        executarRpcAtomica: async (args) => {
          const { data: rpcData, error } = await supabaseAdmin.rpc(
            "ocultar_resposta_auditada" as any,
            args,
          );
          return {
            data:
              (rpcData as { ok: boolean; audit_id?: string | null; resposta_id?: string } | null) ??
              null,
            error: error
              ? { code: error.code, message: error.message, details: error.details }
              : null,
          };
        },
      },
      {
        userId,
        respostaId: data.respostaId,
        empresaId: data.empresaId ?? null,
        motivo: data.motivo,
      },
    );
  });

async function exigirAdmin(userId: string) {
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (error) throw error;
  if (!(data ?? []).some((r) => String(r.role) === "admin")) {
    throw new Response("Restrito ao perfil Administrador.", { status: 403 });
  }
}

/** Respostas ocultas (guardadas, fora dos cálculos), para o admin reexibir. */
export const listarRespostasOcultasAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await exigirAdmin(context.userId);
    const { data, error } = await supabaseAdmin
      .from("respostas_ocultas" as any)
      .select("resposta_id,motivo,ocultada_em")
      .order("ocultada_em", { ascending: false })
      .limit(500);
    // Tabela ainda não criada: a proposta não foi aplicada, nada está oculto.
    if (error) return { disponivel: false as const, ocultas: [] };
    const linhas = (data ?? []) as unknown as Array<{
      resposta_id: string;
      motivo: string;
      ocultada_em: string;
    }>;
    const ids = linhas.map((l) => l.resposta_id);
    const { data: resp } = ids.length
      ? await supabaseAdmin.from("respostas").select("id,nome_empresa,created_at").in("id", ids)
      : { data: [] as Array<{ id: string; nome_empresa: string; created_at: string }> };
    const porId = new Map((resp ?? []).map((r) => [r.id, r]));
    return {
      disponivel: true as const,
      ocultas: linhas.map((l) => ({
        id: l.resposta_id,
        empresa: porId.get(l.resposta_id)?.nome_empresa ?? "—",
        respondidaEm: porId.get(l.resposta_id)?.created_at ?? null,
        motivo: l.motivo,
        ocultadaEm: l.ocultada_em,
      })),
    };
  });

/** Devolve uma resposta oculta aos cálculos, com registro na auditoria. */
export const reexibirRespostaAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({ respostaId: z.string().uuid(), motivo: z.string().trim().min(10).max(500) })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await exigirAdmin(context.userId);
    const { data: rpc, error } = await supabaseAdmin.rpc("reexibir_resposta_auditada" as any, {
      p_resposta_id: data.respostaId,
      p_motivo: data.motivo,
      p_admin_user_id: context.userId,
    });
    if (error) {
      throw new Response(
        /could not find the function/i.test(error.message ?? "") || error.code === "PGRST202"
          ? "A opção de reexibir ainda não está ativa no banco: aplique a proposta respostas_ocultar_em_vez_de_apagar.sql."
          : `Não foi possível reexibir: ${error.message}`,
        { status: 500 },
      );
    }
    return { ok: true, auditId: (rpc as { audit_id?: string } | null)?.audit_id ?? null };
  });
