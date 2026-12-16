import type { Dimension } from "./copsoq";
import type { Resposta } from "./respostas";

export type SugestaoUnificacaoSetor = {
  chaveNormalizada: string;
  variacoes: string[];
};

export type RelatorioQualidadeColeta = {
  totalRespostas: number;
  suspeitasStraightLiningIds: string[];
  taxaStraightLiningPct: number;
  respostasIncompletasIds: string[];
  sugestoesUnificacaoSetor: SugestaoUnificacaoSetor[];
};

function normalizarNomeSetorChave(nome: string): string {
  return String(nome ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s\-_/]+/g, " ")
    .trim()
    .toUpperCase();
}

/**
 * Analisa qualidade amostral de forma 100% determinística (sem excluir dados
 * automaticamente) para alertar o responsável técnico sobre:
 * 1. Possível straight-lining (todas as respostas numéricas idênticas mesmo em instrumentos com itens invertidos/longos);
 * 2. Respostas muito incompletas (< 50% das perguntas esperadas);
 * 3. Nomes de setores que diferem apenas em maiúsculas, acentos ou espaços extras.
 */
export function analisarQualidadeColeta(
  respostas: ReadonlyArray<Resposta>,
  dimensoes: ReadonlyArray<Dimension>,
): RelatorioQualidadeColeta {
  const totalPerguntas = dimensoes.reduce((acc, d) => acc + d.questions.length, 0);
  const temItensMistos =
    dimensoes.some((d) => d.questions.some((q) => q.reverse)) &&
    dimensoes.some((d) => d.questions.some((q) => !q.reverse));

  const suspeitasStraightLiningIds: string[] = [];
  const respostasIncompletasIds: string[] = [];
  const setoresPorChave = new Map<string, Set<string>>();

  for (const r of respostas) {
    const setorOrig = String(r.setor ?? "").trim();
    if (setorOrig) {
      const chave = normalizarNomeSetorChave(setorOrig);
      const set = setoresPorChave.get(chave) ?? new Set<string>();
      set.add(setorOrig);
      setoresPorChave.set(chave, set);
    }

    const valores = Object.values(r.answers ?? {}).filter(
      (v): v is number => typeof v === "number" && Number.isFinite(v),
    );

    if (totalPerguntas > 0 && valores.length < Math.ceil(totalPerguntas * 0.5)) {
      respostasIncompletasIds.push(r.id);
    }

    if (valores.length >= 10) {
      const distintos = new Set(valores);
      if (distintos.size === 1 && (temItensMistos || valores.length >= 15)) {
        suspeitasStraightLiningIds.push(r.id);
      }
    }
  }

  const sugestoesUnificacaoSetor: SugestaoUnificacaoSetor[] = [];
  for (const [chave, variacoes] of setoresPorChave.entries()) {
    if (variacoes.size > 1) {
      sugestoesUnificacaoSetor.push({
        chaveNormalizada: chave,
        variacoes: Array.from(variacoes).sort(),
      });
    }
  }

  const totalRespostas = respostas.length;
  const taxaStraightLiningPct =
    totalRespostas > 0
      ? Math.round((suspeitasStraightLiningIds.length / totalRespostas) * 100)
      : 0;

  return {
    totalRespostas,
    suspeitasStraightLiningIds,
    taxaStraightLiningPct,
    respostasIncompletasIds,
    sugestoesUnificacaoSetor,
  };
}
