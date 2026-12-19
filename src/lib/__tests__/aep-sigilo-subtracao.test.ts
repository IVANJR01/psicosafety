import { describe, expect, it } from "vitest";
import { DIMENSIONS } from "@/lib/copsoq";
import { buildAepDataset, gesMapKey } from "@/lib/exports/aep-data";
import type { Resposta } from "@/lib/storage";

/*
 * Cada GES entra no consolidado e no inventário, inclusive com 1 ou 2 respostas.
 * DADOS FICTÍCIOS.
 */
function respostas(setor: string, n: number, risco: number) {
  return Array.from({ length: n }, (_, j) => {
    const answers: Record<string, number> = {};
    for (const d of DIMENSIONS)
      for (const q of d.questions) answers[q.id] = q.reverse ? 6 - risco : risco;
    return {
      id: `${setor}-${j}`,
      codigoEmpresa: "FIC",
      nomeEmpresa: "Empresa Fictícia",
      setor,
      cargo: "Operador",
      answers,
      criadoEm: "2026-11-10T10:00:00Z",
      versaoId: "v1",
    } as unknown as Resposta;
  });
}

function montar(rs: Resposta[]) {
  return buildAepDataset({
    empresa: null,
    empresaNome: "Empresa Fictícia",
    setorFiltro: "",
    campanhaNome: "",
    responsavelTecnico: "",
    respostas: rs,
    agruparPorGes: true,
    gesPorSetor: { [gesMapKey("FIC", "A")]: "01", [gesMapKey("FIC", "B")]: "02" },
    gesCadastrados: [
      { codigoEmpresa: "FIC", setor: "A", ges: "01" },
      { codigoEmpresa: "FIC", setor: "B", ges: "02" },
    ],
  });
}

describe("AEP — sigilo contra reconstrução por subtração", () => {
  // GES 01 com 5 respostas de risco baixo; GES 02 com 1 resposta de risco máximo.
  const ds = montar([...respostas("A", 5, 2), ...respostas("B", 1, 5)]);
  const gesA = ds.setores.find((s) => s.n === 5)!;

  it("os fatores gerais incluem o GES com 1 resposta", () => {
    expect(ds.temGesIsolado).toBe(false);
    expect(ds.fatoresGerais.find((f) => f.n > 0)!.n).toBe(6);
    expect(gesA.n).toBe(5);
  });

  it("o GES com 1 resposta entra no inventário e pode ser o mais crítico", () => {
    expect(ds.gesInventario.find((g) => g.n === 1)?.perigos?.length).toBeGreaterThan(0);
    expect(ds.setorMaisCritico?.n).toBe(1);
  });

  it("sem grupo isolado, nada muda", () => {
    const ok = montar([...respostas("A", 5, 2), ...respostas("B", 4, 5)]);
    expect(ok.temGesIsolado).toBe(false);
    expect(ok.fatoresGerais.find((f) => f.n > 0)!.n).toBe(9);
  });

  it("dois GES pequenos ficam separados e os dois entram no consolidado", () => {
    const dois = buildAepDataset({
      empresa: null,
      empresaNome: "Empresa Fictícia",
      setorFiltro: "",
      campanhaNome: "",
      responsavelTecnico: "",
      respostas: [...respostas("A", 5, 2), ...respostas("B", 1, 5), ...respostas("C", 2, 5)],
      agruparPorGes: true,
      gesPorSetor: {
        [gesMapKey("FIC", "A")]: "01",
        [gesMapKey("FIC", "B")]: "02",
        [gesMapKey("FIC", "C")]: "03",
      },
      gesCadastrados: [
        { codigoEmpresa: "FIC", setor: "A", ges: "01" },
        { codigoEmpresa: "FIC", setor: "B", ges: "02" },
        { codigoEmpresa: "FIC", setor: "C", ges: "03" },
      ],
    });
    expect(dois.setores.map((s) => [s.setor, s.n])).toEqual([
      ["A", 5],
      ["B", 1],
      ["C", 2],
    ]);
    expect(dois.temGesIsolado).toBe(false);
    expect(dois.fatoresGerais.find((f) => f.n > 0)!.n).toBe(8);
    expect(dois.estatisticaQuestionario.every((l) => !l.label.includes("Demais setores"))).toBe(
      true,
    );
  });
});
