import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  LIKERT_FREQ,
  LIKERT_GRAU,
  type Dimension,
  type LikertOption,
  type Question,
} from "./copsoq";

export async function carregarDimensoesServidor(versaoId: string): Promise<Dimension[]> {
  const [dimsRes, qsRes, opsRes] = await Promise.all([
    supabaseAdmin
      .from("questionario_dimensoes")
      .select("id,slug,titulo,descricao,ordem")
      .eq("versao_id", versaoId)
      .order("ordem"),
    supabaseAdmin
      .from("questionario_perguntas")
      .select("id,dimensao_id,codigo,texto,escala,reverse,ordem")
      .order("ordem"),
    supabaseAdmin
      .from("questionario_opcoes")
      .select("pergunta_id,valor,rotulo,ordem")
      .order("ordem"),
  ]);
  if (dimsRes.error || qsRes.error || opsRes.error) {
    throw dimsRes.error || qsRes.error || opsRes.error;
  }

  const opsByPergunta = new Map<string, LikertOption[]>();
  for (const o of opsRes.data ?? []) {
    const arr = opsByPergunta.get(o.pergunta_id) ?? [];
    arr.push({ value: o.valor, label: o.rotulo });
    opsByPergunta.set(o.pergunta_id, arr);
  }

  return (dimsRes.data ?? []).map((d) => ({
    id: d.slug,
    title: d.titulo,
    description: d.descricao,
    questions: (qsRes.data ?? [])
      .filter((q) => q.dimensao_id === d.id)
      .map((q) => {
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
