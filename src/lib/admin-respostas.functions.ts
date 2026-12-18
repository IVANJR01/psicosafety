import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { CampanhaComEmpresa } from "./campanhas";
import type { Answers, Dimension } from "./copsoq";
import { carregarDimensoesServidor } from "./respostas-dimensoes.server";
import {
  executarExclusaoRespostaServer,
  montarPayloadPainelAdmin,
  type EmpresaComOwner,
  type PainelAdminDados,
} from "./admin-respostas-server";
import type { Resposta } from "./respostas";
import { grupoSelecionado, separarPorVersao } from "./versoes-respostas";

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
      return rows;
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
 * Exclusão excepcional de resposta órfã (sem setor atribuído) pelo painel técnico:
 * - Exige papel explícito `admin` em `user_roles` (técnico SST, consultor e visualizador recebem 403).
 * - Rejeita divergência de `empresaId` (anti-IDOR / integridade organizacional).
 * - Executa exclusivamente via RPC transacional `excluir_resposta_excepcional_auditada`,
 *   que grava em `respostas_exclusao_audit` e remove em `respostas` sob lock `FOR UPDATE`
 *   na mesma transação SQL (sem fallback de exclusão sem auditoria).
 */
export const excluirRespostaExcepcionalAdmin = createServerFn({ method: "POST" })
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

    return executarExclusaoRespostaServer(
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
            "excluir_resposta_excepcional_auditada" as any,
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
