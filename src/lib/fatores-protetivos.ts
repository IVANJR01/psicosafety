import {
  ITEM_COPSOQ_BY_CODIGO,
  ehDimensaoPersonalidadeComplementar,
  ehItemCanalProtecao,
  escorePerguntasOuNulo,
  type Answers,
  type Dimension,
  type Question,
} from "@/lib/copsoq";

export const RESSALVA_FATOR_PROTETIVO =
  "Condição favorável percebida pelos trabalhadores no questionário. Não comprova isoladamente a existência de programa de prevenção nem substitui a verificação da eficácia dos controles existentes.";

export type CategoriaFatorProtetivo =
  | "apoio_social"
  | "apoio_lideranca"
  | "reconhecimento"
  | "feedback_comunicacao"
  | "autonomia"
  | "cooperacao"
  | "desenvolvimento_significado"
  | "clareza_atribuicoes"
  | "canal_relato";

export type FatorProtetivoCalculado = {
  id: string;
  nome: string;
  categoria: CategoriaFatorProtetivo;
  itensCodigos: string[];
  favorabilidadePct: number;
  media1a5: number;
  n: number;
  nivelPercepcao: "Forte percepção favorável" | "Percepção favorável moderada" | "Baixa percepção de recurso";
  ressalva: string;
  /** Nunca equivale automaticamente a controle eficaz. */
  comprovaControleEficaz: false;
};

const norm = (t: string) =>
  (t || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

function classificarCategoriaItemProtetivo(
  dim: Dimension,
  q: Question,
): { categoria: CategoriaFatorProtetivo; nome: string } | null {
  const txt = norm(q.text);
  const dimTxt = norm(`${dim.id} ${dim.title}`);

  if (ehItemCanalProtecao(q)) {
    return {
      categoria: "canal_relato",
      nome: "Percepção de canal seguro para relato",
    };
  }
  if (/colegas.*apoio|apoio.*colegas|ajuda e apoio dos seus colegas/.test(txt)) {
    return { categoria: "apoio_social", nome: "Apoio social dos colegas" };
  }
  if (/cooperacao|confiam uns nos outros|comunidade/.test(txt)) {
    return { categoria: "cooperacao", nome: "Cooperação e confiança horizontal" };
  }
  if (/lideranca.*apoio|apoio da lideranca|bem-estar dos trabalhadores/.test(txt)) {
    return { categoria: "apoio_lideranca", nome: "Apoio social da liderança" };
  }
  if (/comunicacao|feedback|planejar o trabalho|organiza bem o trabalho/.test(txt)) {
    return { categoria: "feedback_comunicacao", nome: "Qualidade da liderança e comunicação" };
  }
  if (/respeitado|reconhec|valoriz|conflitos sao tratados de forma justa|resolvidos de maneira justa|distribuidas de forma justa/.test(txt)) {
    return { categoria: "reconhecimento", nome: "Reconhecimento, respeito e justiça percebida" };
  }
  if (/autonomia|influencia|decidir/.test(txt)) {
    return { categoria: "autonomia", nome: "Autonomia e influência no trabalho" };
  }
  if (/esperado de voce|tarefas sao bem definidas|informacoes claras|antecedencia/.test(txt)) {
    return { categoria: "clareza_atribuicoes", nome: "Clareza das atribuições e previsibilidade" };
  }
  if (/aprender coisas novas|considera seu trabalho importante|tem um sentido/.test(txt)) {
    return {
      categoria: "desenvolvimento_significado",
      nome: "Desenvolvimento e significado do trabalho",
    };
  }
  if (
    q.reverse &&
    !dimTxt.includes("saude") &&
    !dimTxt.includes("interface") &&
    !ehDimensaoPersonalidadeComplementar(dim)
  ) {
    return { categoria: "clareza_atribuicoes", nome: `Recurso percebido — ${dim.title}` };
  }
  return null;
}

/**
 * Extrai fatores protetivos percebidos a partir das respostas ao questionário,
 * apresentando favorabilidade (0–100%, onde 100% = máxima presença percebida
 * do recurso) separada dos fatores de risco e sem considerá-los controles eficazes.
 */
export function extrairFatoresProtetivos(
  dimensoes: ReadonlyArray<Dimension>,
  respostas: ReadonlyArray<{ answers: Answers }>,
): FatorProtetivoCalculado[] {
  if (respostas.length === 0) return [];

  const grupos = new Map<
    CategoriaFatorProtetivo,
    { nome: string; questions: Question[] }
  >();

  for (const dim of dimensoes) {
    if (ehDimensaoPersonalidadeComplementar(dim)) continue;
    for (const q of dim.questions) {
      if (!q.reverse && !ehItemCanalProtecao(q)) continue;
      if (ITEM_COPSOQ_BY_CODIGO.get(q.id)?.direcaoPontuacao === "maior_ponto_maior_risco") continue;
      const hit = classificarCategoriaItemProtetivo(dim, q);
      if (!hit) continue;
      const atual = grupos.get(hit.categoria);
      if (atual) {
        if (!atual.questions.some((x) => x.id === q.id)) {
          atual.questions.push(q);
        }
      } else {
        grupos.set(hit.categoria, { nome: hit.nome, questions: [q] });
      }
    }
  }

  const out: FatorProtetivoCalculado[] = [];
  for (const [categoria, info] of grupos.entries()) {
    const riscos = respostas
      .map((r) => escorePerguntasOuNulo(info.questions, r.answers))
      .filter((v): v is number => v !== null);
    if (riscos.length === 0) continue;

    const riscoMedio = riscos.reduce((a, b) => a + b, 0) / riscos.length;
    const favorabilidadePct = Math.max(0, Math.min(100, Math.round(100 - riscoMedio)));
    const media1a5 = Math.round((1 + (favorabilidadePct / 100) * 4) * 100) / 100;
    const nivelPercepcao =
      favorabilidadePct >= 70
        ? "Forte percepção favorável"
        : favorabilidadePct >= 50
          ? "Percepção favorável moderada"
          : "Baixa percepção de recurso";

    out.push({
      id: categoria,
      nome: info.nome,
      categoria,
      itensCodigos: info.questions.map((q) => q.id),
      favorabilidadePct,
      media1a5,
      n: riscos.length,
      nivelPercepcao,
      ressalva: RESSALVA_FATOR_PROTETIVO,
      comprovaControleEficaz: false,
    });
  }

  return out.sort((a, b) => b.favorabilidadePct - a.favorabilidadePct);
}
