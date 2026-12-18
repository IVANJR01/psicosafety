import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Answers } from "./copsoq";
import { carregarDimensoesServidor } from "./respostas-dimensoes.server";
import {
  autorizarConsultaEmpresa,
  montarResumoGerencialEmpresa,
  type ResumoGerencialEmpresa,
} from "./empresa-resumo-server";
import type { Resposta } from "./respostas";
import { grupoSelecionado, separarPorVersao } from "./versoes-respostas";
import { buscarTodas } from "@/lib/paginacao";
import { idsRespostasOcultas, semOcultas } from "@/lib/respostas-ocultas";

/**
 * Endpoint server-side agregado para o Portal da Empresa.
 * Lê `public.respostas` exclusivamente via `supabaseAdmin` no servidor após
 * validar o JWT, a propriedade/vínculo da empresa e o papel do usuário antes de
 * qualquer consulta de respostas, retornando apenas métricas agregadas sem
 * inferência estatística e setores com `>= 3` respostas.
 */
export const getResumoGerencialEmpresa = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        empresaId: z.string().uuid().optional(),
        versaoId: z.string().uuid().nullable().optional(),
      })
      .optional()
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<ResumoGerencialEmpresa> => {
    const { userId } = context;

    const [{ data: profile }, { data: roleRows }] = await Promise.all([
      supabaseAdmin.from("profiles").select("empresa_id").eq("user_id", userId).maybeSingle(),
      supabaseAdmin.from("user_roles").select("role").eq("user_id", userId),
    ]);

    const roles = (roleRows ?? []).map((r) => String(r.role));
    const profileEmpresaId = profile?.empresa_id ?? null;
    const requestedEmpresaId = data?.empresaId ?? null;
    const targetEmpresaId = requestedEmpresaId ?? profileEmpresaId;

    if (!targetEmpresaId) {
      throw new Response("Forbidden: Nenhuma empresa vinculada ao usuário", { status: 403 });
    }

    const { data: empresaRow, error: empErr } = await supabaseAdmin
      .from("empresas")
      .select("id,codigo,nome,owner_user_id")
      .eq("id", targetEmpresaId)
      .maybeSingle();

    if (empErr) throw empErr;
    if (!empresaRow) {
      throw new Response("Not Found: Empresa não encontrada", { status: 404 });
    }

    const authCheck = autorizarConsultaEmpresa({
      roles,
      userId,
      profileEmpresaId,
      requestedEmpresaId,
      targetEmpresaId,
      empresaOwnerUserId: (empresaRow as { owner_user_id?: string | null }).owner_user_id ?? null,
    });
    if (!authCheck.ok) {
      throw new Response(`Forbidden: ${authCheck.motivo}`, { status: 403 });
    }

    const [respRows, { data: versoesRows }] = await Promise.all([
      buscarTodas((de, ate) =>
        supabaseAdmin
          .from("respostas")
          .select(
            "id,empresa_id,codigo_empresa,nome_empresa,setor,funcao,answers,created_at,campanha_id,versao_id",
          )
          .eq("empresa_id", targetEmpresaId)
          .order("created_at", { ascending: false })
          .order("id")
          .range(de, ate),
      ),
      supabaseAdmin.from("questionario_versoes").select("id,nome,codigo"),
    ]);

    // Respostas ocultas ficam guardadas, mas fora do resumo, do portal e do PGR.
    const ocultas = await idsRespostasOcultas(supabaseAdmin as any);
    const todasRespostas: Resposta[] = semOcultas(respRows ?? [], ocultas).map((r) => ({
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

    const sep = separarPorVersao(todasRespostas);
    const grupo = grupoSelecionado(sep, data?.versaoId ?? null);
    const dimensoesDaVersao = grupo ? await carregarDimensoesServidor(grupo.versaoId) : [];

    return montarResumoGerencialEmpresa({
      empresa: {
        id: empresaRow.id,
        codigo: empresaRow.codigo,
        nome: empresaRow.nome,
      },
      todasRespostas,
      dimensoesDaVersao,
      versoesCatalogo: (versoesRows ?? []) as Array<{ id: string; nome: string; codigo?: string }>,
      versaoEscolhida: data?.versaoId ?? null,
    });
  });
