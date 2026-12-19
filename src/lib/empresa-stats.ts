import {
  agruparGruposPequenos,
  ehGrupoAgrupado,
  ROTULO_DEMAIS_SETORES,
} from "./agrupamento-sigilo";
import { dimensionRiskScoreOuNulo, type Dimension } from "./copsoq";
import { severidadeFromScore, type Severidade } from "./recomendacoes";
import {
  AVALIACAO_PENDENTE,
  NOTA_TRIAGEM_PRELIMINAR,
  FAIXAS_CRITICIDADE,
  criticidadeFromScorePct,
  rotuloSemClassificacao,
  SEVERIDADE_DIM,
  faixaPxS,
  probFromScorePct,
  severidadeEfetiva,
  type DimRef,
  type FaixaCriticidade,
  type Nivel,
} from "./risco-matriz";
import type { Resposta } from "./storage";

// `Nivel` e `SEVERIDADE_DIM` eram redefinidos aqui — cópia idêntica da de
// `risco-matriz.ts`. Re-exportados para não quebrar quem já importa deste
// módulo; a definição passa a ser uma só.
export {
  SEVERIDADE_DIM,
  FAIXAS_CRITICIDADE,
  NOTA_TRIAGEM_PRELIMINAR,
  criticidadeFromScorePct,
  type FaixaCriticidade,
  type Nivel,
};

/**
 * Faixa preliminar correspondente (P1–P5) a partir do percentual do questionário.
 * ATENÇÃO: critério interno de triagem; NÃO representa a probabilidade ocupacional (P)
 * definitiva exigida pela NR-01 (item 1.5.4) sem avaliação das exigências reais e controles.
 */
export function probFromScore(score: number): Nivel {
  return probFromScorePct(score);
}

// Mesma faixa de `risco-matriz.classifyRisco`, em hexadecimal para os
// gráficos. Antes os cortes (>=16, >=13, >=9, >=4) estavam escritos de novo
// aqui; agora vêm de `faixaPxS` e só as cores pertencem a este módulo.
const COR_FAIXA: Record<ReturnType<typeof faixaPxS>, string> = {
  INTOLERÁVEL: "#dc2626",
  SUBSTANCIAL: "#f97316",
  MODERADO: "#eab308",
  TOLERÁVEL: "#22c55e",
  TRIVIAL: "#86efac",
};

/** Texto do selo de risco nas telas: "12 — MODERADO" ou a pendência. */
/**
 * Domínio (com as perguntas) a partir do id, NA ESTRUTURA INFORMADA.
 *
 * A estrutura é obrigatória: é a da versão do questionário em que as respostas
 * foram dadas (ver `versoes-respostas.ts`). Buscar no questionário carregado
 * hoje enquadraria uma resposta antiga pela redação atual da pergunta.
 */
export function dimRef(id: string, dimensoes: readonly DimRef[]): DimRef {
  return dimensoes.find((d) => d.id === id) ?? { id, questions: [] };
}

export function rotuloRisco(r: { nivel: number; label: string }, dim: DimRef): string {
  return r.label === AVALIACAO_PENDENTE ? rotuloSemClassificacao(dim) : `${r.nivel} — ${r.label}`;
}

/** Cinza neutro: domínio não mapeado não tem faixa (avaliação pendente). */
export const COR_PENDENTE = "#9ca3af";

export function classifyRisco(
  p: Nivel,
  s: Nivel | null,
): {
  nivel: number;
  label: ReturnType<typeof faixaPxS> | typeof AVALIACAO_PENDENTE;
  color: string;
} {
  if (s === null) return { nivel: 0, label: AVALIACAO_PENDENTE, color: COR_PENDENTE };
  const r = p * s;
  const label = faixaPxS(r);
  return { nivel: r, label, color: COR_FAIXA[label] };
}

/**
 * Simulação preliminar da matriz P×S a partir do percentual (uso restrito a testes
 * de consistência matemática). Para exibição em painéis e PGR enquanto a avaliação
 * ocupacional está pendente, utilizar `triagemDaDimensao`.
 */
export function riscoDaDimensao(dim: DimRef, scorePct: number) {
  const r = classifyRisco(probFromScore(scorePct), severidadeEfetiva(dim));
  return { ...r, texto: corTextoFaixa(r.label) };
}

/**
 * Resultado de TRIAGEM PSICOSSOCIAL do questionário, separado da avaliação ocupacional P×S.
 * - `criticidade`: faixa do questionário (BAIXO 0–49%, MÉDIO 50–79%, ALTO 80–100%).
 * - `probPreliminar`: faixa preliminar de triagem (P1–P5), condicionada à validação de controles/exigências em campo.
 * - `sevReferencia`: severidade de referência metodológica (`S`), condicionada à confirmação do perigo em campo.
 * - `avaliacaoOcupacionalConfirmada`: `false` até validação ocupacional em campo.
 */
export function triagemDaDimensao(dim: DimRef, scorePct: number) {
  const criticidade = criticidadeFromScorePct(scorePct);
  const probPreliminar = probFromScore(scorePct);
  const sevReferencia = severidadeEfetiva(dim);
  const status =
    sevReferencia === null
      ? rotuloSemClassificacao(dim)
      : `Triagem ${criticidade.label} — P×S pendente em campo`;
  return {
    ...criticidade,
    probPreliminar,
    sevReferencia,
    avaliacaoOcupacionalConfirmada: false as const,
    status,
  };
}

/**
 * Cor do texto sobre a cor da faixa, com contraste WCAG AA (≥ 4,5:1). Só o
 * vermelho do INTOLERÁVEL comporta texto branco (4,8:1); nas demais o branco
 * ficava entre 1,4 e 2,8:1 — ilegível para quem enxerga mal — e o texto escuro
 * dá 5,2 a 10,5:1.
 */
export function corTextoFaixa(label: string): string {
  return label === "INTOLERÁVEL" ? "#ffffff" : "#1f2937";
}

/** Faixas da matriz, da mais grave para a mais leve, com a cor dos gráficos. */
export const FAIXAS_PXS = (
  [
    ["INTOLERÁVEL", "16–25"],
    ["SUBSTANCIAL", "13–15"],
    ["MODERADO", "9–12"],
    ["TOLERÁVEL", "4–8"],
    ["TRIVIAL", "1–3"],
  ] as const
).map(([label, faixa]) => ({ label, faixa, color: COR_FAIXA[label] }));

/** Quantas dimensões (com respostas) caem em cada faixa P×S. */
export function distribFaixas(aggs: DimAgg[]) {
  return FAIXAS_PXS.map((f) => ({
    name: f.label,
    value: aggs.filter((a) => a.n > 0 && a.risco.label === f.label).length,
    color: f.color,
  }));
}

/** Quantas dimensões (com respostas) caem em cada faixa de triagem psicossocial. */
export function distribCriticidade(aggs: DimAgg[]) {
  return FAIXAS_CRITICIDADE.map((f) => ({
    name: `${f.label} (${f.faixa})`,
    label: f.label,
    value: aggs.filter((a) => a.n > 0 && a.criticidade.label === f.label).length,
    color: f.color,
  }));
}

export type DimAgg = {
  dim: Dimension;
  /** Criticidade psicossocial consolidada do questionário (0–100%). */
  score: number;
  /** Faixa de triagem psicossocial do questionário (BAIXO / MÉDIO / ALTO). */
  criticidade: ReturnType<typeof criticidadeFromScorePct>;
  /** Faixa preliminar P1–P5 (triagem do questionário, não é P ocupacional definitivo). */
  probPreliminar: Nivel;
  /** Severidade de referência metodológica (condicionada à confirmação do perigo em campo). */
  sevReferencia: Nivel | null;
  /** Indica explicitamente que P×S ocupacional não foi confirmado apenas pelo questionário. */
  classificacaoOcupacionalConfirmada: false;
  severidade: Severidade;
  /** @deprecated Simulação preliminar da matriz; não apresentar como P×S definitivo do PGR. */
  prob: Nivel;
  /** @deprecated Alias de `sevReferencia`. */
  sev: Nivel | null;
  /** @deprecated Simulação preliminar P×S; não apresentar como P×S definitivo do PGR. */
  risco: ReturnType<typeof classifyRisco>;
  n: number;
};

/**
 * `dimensoes` é a estrutura da versão em que TODAS as `respostas` foram dadas.
 * Não misture versões: separe antes com `separarPorVersao`.
 */
export function aggregateDimensions(respostas: Resposta[], dimensoes: Dimension[]): DimAgg[] {
  return dimensoes.map((d) => {
    const scores = respostas
      .map((r) => dimensionRiskScoreOuNulo(d, r.answers))
      .filter((v): v is number => v !== null);
    const score = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
    const sev = severidadeEfetiva(d);
    const prob = probFromScore(score);
    return {
      dim: d,
      score,
      criticidade: criticidadeFromScorePct(score),
      probPreliminar: prob,
      sevReferencia: sev,
      classificacaoOcupacionalConfirmada: false,
      severidade: severidadeFromScore(score),
      prob,
      sev,
      risco: classifyRisco(prob, sev),
      n: scores.length,
    };
  });
}

export type SetorRow = {
  setor: string;
  n: number;
  // n = quantas respostas do setor cobrem a dimensão; 0 = sem dados (o score
  // 0 nesse caso não é "risco baixo", e as telas mostram "—").
  porDim: { dimId: string; dimTitle: string; score: number; n: number }[];
};

export function aggregateBySetor(respostas: Resposta[], dimensoes: Dimension[], individuais = false): SetorRow[] {
  const buckets = new Map<string, Resposta[]>();
  respostas.forEach((r) => {
    const k = r.setor || "(sem setor)";
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k)!.push(r);
  });
  const out: SetorRow[] = [];
  // Setores com menos de 3 respostas são somados em "Demais setores agrupados"
  // (ver agrupamento-sigilo.ts): todos têm resultado, ninguém é identificado.
  const grupos = individuais
    ? [...buckets].map(([chave, itens]) => ({ chave, itens }))
    : agruparGruposPequenos(buckets, ROTULO_DEMAIS_SETORES);
  grupos.forEach(({ chave: setor, itens: arr }) => {
    const porDim = (individuais && arr.length < 3 ? [] : dimensoes).map((d) => {
      const scores = arr
        .map((r) => dimensionRiskScoreOuNulo(d, r.answers))
        .filter((v): v is number => v !== null);
      const score = scores.length
        ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
        : 0;
      return { dimId: d.id, dimTitle: d.title, score, n: scores.length };
    });
    out.push({ setor, n: arr.length, porDim });
  });
  return out.sort(
    (a, b) =>
      Number(ehGrupoAgrupado(a.setor)) - Number(ehGrupoAgrupado(b.setor)) ||
      a.setor.localeCompare(b.setor),
  );
}
