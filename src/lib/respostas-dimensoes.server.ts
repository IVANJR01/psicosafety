import { resolveServerDb } from "@/integrations/supabase/server-db.server";
import {
  COPSOQ_II_BR_DIMENSOES_POR_DOMINIO,
  LIKERT_FREQ,
  LIKERT_GRAU,
  VERSAO_COPSOQ_II_BR_CODIGO,
  type Dimension,
  type LikertOption,
  type Question,
} from "./copsoq";

export async function carregarDimensoesServidor(
  versaoId: string,
  contextSupabase?: any,
): Promise<Dimension[]> {
  if (versaoId === VERSAO_COPSOQ_II_BR_CODIGO) {
    return COPSOQ_II_BR_DIMENSOES_POR_DOMINIO;
  }

  const db = resolveServerDb(contextSupabase);

  const { data: versaoMeta } = await db
    .from("questionario_versoes")
    .select("codigo")
    .eq("id", versaoId)
    .maybeSingle();

  if (versaoMeta?.codigo === VERSAO_COPSOQ_II_BR_CODIGO) {
    return COPSOQ_II_BR_DIMENSOES_POR_DOMINIO;
  }

  const dimsRes = await db
    .from("questionario_dimensoes")
    .select("id,slug,titulo,descricao,ordem")
    .eq("versao_id", versaoId)
    .order("ordem");
  if (dimsRes.error) {
    throw dimsRes.error;
  }

  const dimRows = dimsRes.data ?? [];
  if (dimRows.length === 0) {
    return [];
  }

  const dimIds = dimRows.map((d: any) => d.id);
  const qsRes = await db
    .from("questionario_perguntas")
    .select("id,dimensao_id,codigo,texto,escala,reverse,ordem")
    .in("dimensao_id", dimIds)
    .order("ordem");
  if (qsRes.error) {
    throw qsRes.error;
  }

  const pergRows = qsRes.data ?? [];
  const pergIds = pergRows.map((q: any) => q.id);
  const opsRes =
    pergIds.length > 0
      ? await db
          .from("questionario_opcoes")
          .select("pergunta_id,valor,rotulo,ordem")
          .in("pergunta_id", pergIds)
          .order("ordem")
      : { data: [], error: null };

  if (opsRes.error) {
    throw opsRes.error;
  }

  const opsByPergunta = new Map<string, LikertOption[]>();
  for (const o of opsRes.data ?? []) {
    const arr = opsByPergunta.get(o.pergunta_id) ?? [];
    arr.push({ value: o.valor, label: o.rotulo });
    opsByPergunta.set(o.pergunta_id, arr);
  }

  return dimRows.map((d: any) => ({
    id: d.slug,
    title: d.titulo,
    description: d.descricao,
    questions: pergRows
      .filter((q: any) => q.dimensao_id === d.id)
      .map((q: any) => {
        const scale =
          q.escala === "freq"
            ? LIKERT_FREQ
            : q.escala === "grau"
              ? LIKERT_GRAU
              : (opsByPergunta.get(q.id) ?? []).sort((a, b) => b.value - a.value);
        return { id: q.codigo, text: q.texto, scale, reverse: q.reverse } satisfies Question;
      }),
  }));
}
