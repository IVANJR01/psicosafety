import { describe, expect, it } from "vitest";
import { analisarQualidadeColeta } from "@/lib/coleta-qualidade";
import { DIMENSIONS } from "@/lib/copsoq";
import type { Resposta } from "@/lib/respostas";

describe("análise determinística de qualidade de coleta (IA-03)", () => {
  it("detecta straight-lining, preenchimento incompleto e variação de nomes de setor sem excluir dados", () => {
    const todasPerguntas = DIMENSIONS.flatMap((d) => d.questions);
    const monoAnswers: Record<string, number> = {};
    for (const q of todasPerguntas) monoAnswers[q.id] = 3;

    const variadoAnswers: Record<string, number> = {};
    todasPerguntas.forEach((q, idx) => {
      variadoAnswers[q.id] = (idx % 5) + 1;
    });

    const respostas: Resposta[] = [
      {
        id: "r-mono",
        codigoEmpresa: "EMP",
        nomeEmpresa: "Empresa",
        setor: "Costura",
        cargo: "Costureira",
        answers: monoAnswers,
        criadoEm: "2026-12-10T10:00:00Z",
      },
      {
        id: "r-normal",
        codigoEmpresa: "EMP",
        nomeEmpresa: "Empresa",
        setor: "COSTURA ",
        cargo: "Costureira",
        answers: variadoAnswers,
        criadoEm: "2026-12-10T10:05:00Z",
      },
      {
        id: "r-parcial",
        codigoEmpresa: "EMP",
        nomeEmpresa: "Empresa",
        setor: "Loja",
        cargo: "Vendedor",
        answers: { [todasPerguntas[0].id]: 2, [todasPerguntas[1].id]: 4 },
        criadoEm: "2026-12-10T10:10:00Z",
      },
    ];

    const res = analisarQualidadeColeta(respostas, DIMENSIONS);
    expect(res.totalRespostas).toBe(3);
    expect(res.suspeitasStraightLiningIds).toEqual(["r-mono"]);
    expect(res.respostasIncompletasIds).toEqual(["r-parcial"]);
    expect(res.taxaStraightLiningPct).toBe(33);
    expect(res.sugestoesUnificacaoSetor).toEqual([
      { chaveNormalizada: "COSTURA", variacoes: ["COSTURA", "Costura"] },
    ]);
  });
});
