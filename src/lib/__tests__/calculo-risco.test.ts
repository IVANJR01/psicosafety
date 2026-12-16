import { describe, expect, it } from "vitest";
import { DIMENSIONS, dimensionRiskScore, dimensionRiskScoreOuNulo } from "@/lib/copsoq";
import {
  aggregateBySetor,
  aggregateDimensions,
  distribFaixas,
  riscoDaDimensao,
  dimRef,
} from "@/lib/empresa-stats";
import { faixaPxS, probFromScorePct } from "@/lib/risco-matriz";
import { formatGes } from "@/lib/exports/aep-data";
import type { Resposta } from "@/lib/storage";
import { getRecomendacoesPorFaixa } from "@/lib/recomendacoes";

const ofensivos = DIMENSIONS.find((d) => d.id === "ofensivos")!;

/** Resposta em que todas as perguntas de `dim` têm risco `risco` (1 = menor, 5 = maior). */
function respostaCom(dimId: string, risco: number, setor = "Produção"): Resposta {
  const answers: Record<string, number> = {};
  for (const d of DIMENSIONS)
    for (const q of d.questions) {
      const r = d.id === dimId ? risco : 3;
      answers[q.id] = q.reverse ? 6 - r : r;
    }
  return { setor, answers } as unknown as Resposta;
}

describe("dimensionRiskScoreOuNulo", () => {
  it("devolve null para quem não respondeu a dimensão", () => {
    expect(dimensionRiskScoreOuNulo(ofensivos, {})).toBeNull();
  });

  it("devolve 0 (e não null) para quem marcou a opção de menor risco em tudo", () => {
    expect(dimensionRiskScoreOuNulo(ofensivos, respostaCom("ofensivos", 1).answers)).toBe(0);
  });

  it("devolve 100 para o maior risco, respeitando itens invertidos", () => {
    for (const d of DIMENSIONS)
      expect(dimensionRiskScoreOuNulo(d, respostaCom(d.id, 5).answers)).toBe(100);
  });

  it("dimensionRiskScore troca o null por 0 (uso fora de médias)", () => {
    expect(dimensionRiskScore(ofensivos, {})).toBe(0);
  });
});

describe("aggregateDimensions — média inclui quem respondeu 'sem risco' (PR #38)", () => {
  // 95 pessoas marcam "Nunca" (risco 0) e 5 marcam "Às vezes" (risco 50).
  const lista = [
    ...Array.from({ length: 95 }, () => respostaCom("ofensivos", 1)),
    ...Array.from({ length: 5 }, () => respostaCom("ofensivos", 3)),
  ];
  const agg = aggregateDimensions(lista, DIMENSIONS).find((a) => a.dim.id === "ofensivos")!;

  it("calcula a média sobre as 100 respostas, não só sobre as 5 com risco", () => {
    expect(agg.n).toBe(100);
    expect(agg.score).toBe(3); // (95×0 + 5×50) / 100 = 2,5 → 3
  });

  it("mantém classificação P×S pendente enquanto não houver avaliação ocupacional em campo", () => {
    expect(agg.criticidade.label).toBe("BAIXO");
    expect(agg.probPreliminar).toBeNull();
    expect(agg.sevReferencia).toBe(4);
    expect(agg.classificacaoOcupacionalConfirmada).toBe(false);
    expect(agg.risco.nivel).toBe(0);
    expect(agg.risco.label).toBe("AVALIAÇÃO PENDENTE");
  });

  it("dimensão sem nenhuma resposta fica com n = 0", () => {
    const vazio = aggregateDimensions(
      [{ setor: "X", answers: {} } as unknown as Resposta],
      DIMENSIONS,
    );
    expect(vazio.every((a) => a.n === 0)).toBe(true);
  });
});

describe("aggregateBySetor", () => {
  it("marca n = 0 na dimensão sem respostas do setor (tela mostra 'sem dados', não 0%)", () => {
    const r = respostaCom("ofensivos", 1);
    for (const q of ofensivos.questions) delete r.answers[q.id];
    const [setor] = aggregateBySetor([r], DIMENSIONS);
    const of = setor.porDim.find((d) => d.dimId === "ofensivos")!;
    expect(of.n).toBe(0);
  });
});

describe("matriz P×S", () => {
  it("probabilidade pelas faixas do percentual", () => {
    expect([0, 20, 21, 40, 41, 60, 61, 80, 81, 100].map(probFromScorePct)).toEqual([
      1, 1, 2, 2, 3, 3, 4, 4, 5, 5,
    ]);
  });

  it("faixas da matriz sem sobreposição", () => {
    expect([1, 3, 4, 8, 9, 12, 13, 15, 16, 25].map(faixaPxS)).toEqual([
      "TRIVIAL",
      "TRIVIAL",
      "TOLERÁVEL",
      "TOLERÁVEL",
      "MODERADO",
      "MODERADO",
      "SUBSTANCIAL",
      "SUBSTANCIAL",
      "INTOLERÁVEL",
      "INTOLERÁVEL",
    ]);
  });

  it("riscoDaDimensao usa a severidade da dimensão (painel e heatmaps, PR #45)", () => {
    // 57%: P3. Todos os domínios têm S4 (transtorno mental → nível 4): 3×4 = 12.
    expect(riscoDaDimensao(dimRef("organizacao", DIMENSIONS), 57).label).toBe("MODERADO");
    expect(riscoDaDimensao(dimRef("ofensivos", DIMENSIONS), 57).label).toBe("MODERADO");
    // 85%: P5 × S4 = 20.
    expect(riscoDaDimensao(dimRef("relacoes", DIMENSIONS), 85).label).toBe("INTOLERÁVEL");
  });

  it("distribFaixas permanece zerada até confirmação ocupacional em campo", () => {
    const aggs = aggregateDimensions([respostaCom("ofensivos", 1)], DIMENSIONS);
    const total = distribFaixas(aggs).reduce((s, f) => s + f.value, 0);
    expect(total).toBe(0);
  });
});

describe("formatGes (PR #40)", () => {
  it.each([
    ["1", "GES 01"],
    ["08", "GES 08"],
    ["GES 01", "GES 01"],
    ["ges-3", "GES 03"],
    ["GES02", "GES 02"],
    ["Gestão", "GES Gestão"],
    ["", ""],
  ])("%j → %j", (entrada, saida) => {
    expect(formatGes(entrada)).toBe(saida);
  });
});

describe("medidas do plano pela faixa P×S (auditoria técnica do AEP)", () => {
  it("TRIVIAL não recebe medida (a matriz diz 'nenhuma ação')", () => {
    expect(getRecomendacoesPorFaixa("interface", "TRIVIAL")).toEqual([]);
  });

  it("TOLERÁVEL recebe a medida de menor intensidade, não a de risco alto", () => {
    const titulos = getRecomendacoesPorFaixa("relacoes", "TOLERÁVEL").map((a) => a.titulo);
    expect(titulos.join(" ")).not.toMatch(/360|mentoria/i);
  });

  it("indicador de saúde nunca recebe medida clínica (CAT, afastamento, triagem)", () => {
    for (const faixa of ["TOLERÁVEL", "MODERADO", "SUBSTANCIAL", "INTOLERÁVEL"] as const) {
      const texto = getRecomendacoesPorFaixa("saude", faixa)
        .map((a) => `${a.titulo} ${a.detalhe}`)
        .join(" ");
      expect(texto).not.toMatch(/\bCAT\b|afastamento|triagem/i);
    }
  });
});
