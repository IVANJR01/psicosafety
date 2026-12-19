import { describe, expect, it } from "vitest";
import { DIMENSIONS } from "@/lib/copsoq";
import { buildAepDataset, gesMapKey } from "@/lib/exports/aep-data";
import type { Resposta } from "@/lib/storage";

/*
 * Um GES com menos de 3 respostas que não tem com quem somar não pode entrar
 * nos totais da empresa: total − GES publicados revelaria o grupo.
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

  it("os fatores gerais usam só os grupos publicáveis", () => {
    expect(ds.temGesIsolado).toBe(true);
    for (const f of ds.fatoresGerais) {
      const doGes = gesA.fatores.find((x) => x.dim.id === f.dim.id)!;
      expect(f.scorePct).toBe(doGes.scorePct);
      expect(f.n).toBe(doGes.n);
    }
  });

  it("o grupo isolado não entra no Top 10, nas contagens nem no setor mais crítico", () => {
    expect(ds.top10.some((f) => /GES 02|— B/.test(f.dim.title))).toBe(false);
    expect(ds.setorMaisCritico?.n).not.toBe(1);
    expect(ds.contagemNiveis.Crítico).toBe(0);
  });

  it("sem grupo isolado, nada muda", () => {
    const ok = montar([...respostas("A", 5, 2), ...respostas("B", 4, 5)]);
    expect(ok.temGesIsolado).toBe(false);
    expect(ok.fatoresGerais.find((f) => f.n > 0)!.n).toBe(9);
  });

  it("dois GES pequenos ficam separados e os dois saem do consolidado", () => {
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
    expect(dois.temGesIsolado).toBe(true);
    expect(dois.fatoresGerais.find((f) => f.n > 0)!.n).toBe(5);
    expect(dois.estatisticaQuestionario.every((l) => !l.label.includes("Demais setores"))).toBe(
      true,
    );
  });
});
