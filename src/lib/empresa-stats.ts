import { DIMENSIONS, dimensionRiskScoreOuNulo, type Dimension } from "./copsoq";
import { severidadeFromScore, type Severidade } from "./recomendacoes";
import {
  SEVERIDADE_DIM,
  faixaPxS,
  probFromScorePct,
  severidadeDaDimensao,
  type Nivel,
} from "./risco-matriz";
import type { Resposta } from "./storage";
import { MIN_RESPOSTAS_GES } from "./anonimato";

// `Nivel` e `SEVERIDADE_DIM` eram redefinidos aqui — cópia idêntica da de
// `risco-matriz.ts`. Re-exportados para não quebrar quem já importa deste
// módulo; a definição passa a ser uma só.
export { SEVERIDADE_DIM, type Nivel };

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

export function classifyRisco(p: Nivel, s: Nivel) {
  const r = p * s;
  const label = faixaPxS(r);
  return { nivel: r, label, color: COR_FAIXA[label] };
}

/**
 * Classificação P×S de UMA dimensão a partir do percentual (de um setor, de um
 * grupo ou da empresa toda): probabilidade pelo percentual × severidade da
 * dimensão. É a escala da página Classificação NR-01 e do plano de ação do PGR,
 * usada também no painel e nos heatmaps para que o mesmo número não apareça
 * como "Alto" numa tela e "Tolerável" na outra.
 */
export function riscoDaDimensao(dimId: string, scorePct: number) {
  const r = classifyRisco(probFromScore(scorePct), severidadeDaDimensao(dimId));
  // Amarelo e verde-claro pedem texto escuro para ter contraste.
  const textoEscuro = r.label === "MODERADO" || r.label === "TRIVIAL";
  return { ...r, texto: textoEscuro ? "#1f2937" : "#ffffff" };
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

export type DimAgg = {
  dim: Dimension;
  score: number;
  severidade: Severidade;
  prob: Nivel;
  sev: Nivel;
  risco: ReturnType<typeof classifyRisco>;
  n: number;
};

export function aggregateDimensions(respostas: Resposta[]): DimAgg[] {
  return DIMENSIONS.map((d) => {
    const scores = respostas
      .map((r) => dimensionRiskScoreOuNulo(d, r.answers))
      .filter((v): v is number => v !== null);
    const score = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
    const sev = severidadeDaDimensao(d.id);
    const prob = probFromScore(score);
    return {
      dim: d,
      score,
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
  /** Menos de MIN_RESPOSTAS_GES respostas: o resultado do setor identificaria
   *  quem respondeu. As telas e o PGR mostram só "amostra insuficiente". */
  amostraInsuficiente: boolean;
  // n = quantas respostas do setor cobrem a dimensão; 0 = sem dados (o score
  // 0 nesse caso não é "risco baixo", e as telas mostram "—").
  porDim: { dimId: string; dimTitle: string; score: number; n: number }[];
};

export function aggregateBySetor(respostas: Resposta[]): SetorRow[] {
  const buckets = new Map<string, Resposta[]>();
  respostas.forEach((r) => {
    const k = r.setor || "(sem setor)";
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k)!.push(r);
  });
  const out: SetorRow[] = [];
  buckets.forEach((arr, setor) => {
    const porDim = DIMENSIONS.map((d) => {
      const scores = arr
        .map((r) => dimensionRiskScoreOuNulo(d, r.answers))
        .filter((v): v is number => v !== null);
      const score = scores.length
        ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
        : 0;
      return { dimId: d.id, dimTitle: d.title, score, n: scores.length };
    });
    out.push({ setor, n: arr.length, amostraInsuficiente: arr.length < MIN_RESPOSTAS_GES, porDim });
  });
  return out.sort((a, b) => a.setor.localeCompare(b.setor));
}
