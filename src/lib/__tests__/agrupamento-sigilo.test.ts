import { describe, expect, it } from "vitest";
import {
  agruparGruposPequenos,
  ehGrupoAgrupado,
  ROTULO_DEMAIS_FUNCOES,
  ROTULO_DEMAIS_SETORES,
} from "@/lib/agrupamento-sigilo";
import { aggregateBySetor } from "@/lib/empresa-stats";
import { DIMENSIONS } from "@/lib/copsoq";
import type { Resposta } from "@/lib/storage";

// DADOS FICTÍCIOS.
const grupos = (pares: Array<[string, number]>) =>
  new Map(pares.map(([k, n]) => [k, Array.from({ length: n }, (_, i) => `${k}-${i}`)]));

describe("agruparGruposPequenos (Guia MTE, p. 10: manter o anonimato)", () => {
  it("soma os grupos < 3 num só, com 3 ou mais respostas, e mantém os demais", () => {
    const r = agruparGruposPequenos(
      grupos([
        ["Costura", 15],
        ["Loja", 1],
        ["RH", 2],
        ["Atelier", 2],
      ]),
      ROTULO_DEMAIS_SETORES,
    );
    expect(r.map((g) => [g.chave, g.itens.length])).toEqual([
      ["Costura", 15],
      ["Demais setores agrupados (Atelier, Loja, RH)", 5],
    ]);
    expect(r[1].agrupados).toEqual(["Atelier", "Loja", "RH"]);
  });

  it("um único grupo pequeno não é agrupado (continua protegido)", () => {
    const r = agruparGruposPequenos(
      grupos([
        ["Costura", 15],
        ["Loja", 2],
      ]),
      ROTULO_DEMAIS_SETORES,
    );
    expect(r.map((g) => g.chave)).toEqual(["Costura", "Loja"]);
  });

  it("pequenos que somados não chegam a 3 não são agrupados", () => {
    const r = agruparGruposPequenos(
      grupos([
        ["Costura", 15],
        ["Loja", 1],
        ["RH", 1],
      ]),
      ROTULO_DEMAIS_FUNCOES,
    );
    expect(r.some((g) => g.agrupados)).toBe(false);
  });

  it("não altera as listas de entrada", () => {
    const entrada = grupos([
      ["A", 1],
      ["B", 2],
    ]);
    const copia = structuredClone([...entrada.entries()]);
    agruparGruposPequenos(entrada, ROTULO_DEMAIS_SETORES);
    expect([...entrada.entries()]).toEqual(copia);
  });

  it("reconhece o rótulo dos grupos agrupados", () => {
    expect(ehGrupoAgrupado("Demais setores agrupados (A, B)")).toBe(true);
    expect(ehGrupoAgrupado("Demais funções agrupadas (A, B)")).toBe(true);
    expect(ehGrupoAgrupado("Costura")).toBe(false);
  });
});

describe("aggregateBySetor mantém cada setor na própria linha", () => {
  it("setores < 3 não são somados em 'Demais setores agrupados'", () => {
    const resp = (setor: string, n: number) =>
      Array.from({ length: n }, (_, i) => {
        const answers: Record<string, number> = {};
        for (const d of DIMENSIONS) for (const q of d.questions) answers[q.id] = 3;
        return { id: `${setor}${i}`, setor, answers } as unknown as Resposta;
      });
    const linhas = aggregateBySetor(
      [...resp("Costura", 15), ...resp("Loja", 1), ...resp("RH", 2)],
      DIMENSIONS,
    );
    expect(linhas.map((l) => [l.setor, l.n])).toEqual([
      ["Costura", 15],
      ["Loja", 1],
      ["RH", 2],
    ]);
    expect(linhas.some((l) => l.setor.startsWith("Demais setores agrupados"))).toBe(false);
  });
});
