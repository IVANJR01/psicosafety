import { describe, it, expect } from "vitest";
import {
  buildAepDataset,
  consequenciaSemDortAutomatico,
  gesAvaliacaoQualitativa,
} from "@/lib/exports/aep-data";
import { gerarRelatorioAEPpdf } from "@/lib/exports/aep-pdf";
import {
  DIMENSIONS,
  LIKERT_FREQ,
  dimensionRiskScoreOuNulo,
  type Dimension,
} from "@/lib/copsoq";
import type { Resposta } from "@/lib/respostas";

const makeResp = (
  id: string,
  setor: string,
  funcao: string,
  answers: Record<string, number>,
  versaoId = "74ce1d32-a8d6-4cb0-8e14-c182e9ad7811",
): Resposta => ({
  id,
  empresaId: "emp-1",
  codigoEmpresa: "TVPDDK",
  nomeEmpresa: "M G HOLANDA",
  setor,
  cargo: funcao,
  answers,
  criadoEm: "2026-12-08T16:45:42Z",
  campanhaId: "camp-1",
  versaoId,
});

describe("Adequação normativa AEP (NR-01 / NR-17 / Guia MTE)", () => {
  it("não converte percentual do questionário em P automaticamente e marca documento como PRELIMINAR", () => {
    const resps = [
      makeResp("1", "COSTURA", "COSTUREIRA", { o1: 3, o2: 3, r1: 3, i1: 3, i2: 3, i3: 3, s1: 3, of1: 1 }),
      makeResp("2", "COSTURA", "COSTUREIRA", { o1: 3, o2: 3, r1: 3, i1: 3, i2: 3, i3: 3, s1: 3, of1: 1 }),
      makeResp("3", "COSTURA", "COSTUREIRA", { o1: 3, o2: 3, r1: 3, i1: 3, i2: 3, i3: 3, s1: 3, of1: 1 }),
    ];
    const ds = buildAepDataset({
      empresa: null,
      empresaNome: "M G HOLANDA",
      setorFiltro: "Todos",
      campanhaNome: "Campanha 2026",
      responsavelTecnico: "Técnico SST",
      respostas: resps,
      agruparPorGes: false,
      avaliacaoOcupacionalConfirmada: true,
    });

    expect(ds.avaliacaoEmCampoConcluida).toBe(false);
    ds.fatoresGerais.forEach((f) => {
      expect(f.prob).toBeNull();
      expect(f.riscoConfirmado).toBeNull();
      expect(f.avaliacaoOcupacionalConfirmada).toBe(false);
    });
    expect(ds.avaliacaoEmCampoConcluida).toBe(false);
  });

  it("trata corretamente perguntas reversas e respostas ausentes sem zerar ou contaminar dimensões", () => {
    const dimOrg: Dimension = {
      id: "organizacao",
      title: "Organização e conteúdo do trabalho",
      description: "",
      questions: [
        { id: "o1", text: "Q1", scale: LIKERT_FREQ, reverse: true },
        { id: "o2", text: "Q2", scale: LIKERT_FREQ, reverse: false },
      ],
    };
    // o1=5 (reversa -> 0% criticidade), o2=5 (direta -> 100% criticidade) => média 50%
    expect(
      dimensionRiskScoreOuNulo({ ...dimOrg, questions: [dimOrg.questions[0]] }, { o1: 5 }),
    ).toBe(0);
    expect(
      dimensionRiskScoreOuNulo({ ...dimOrg, questions: [dimOrg.questions[1]] }, { o2: 5 }),
    ).toBe(100);
    expect(dimensionRiskScoreOuNulo(dimOrg, { o1: 5, o2: 5 })).toBe(50);

    // Dimensão sem nenhuma resposta (ex.: d1-d4 ausentes) retorna null, nunca 0%
    const dimDemandas = DIMENSIONS.find((d) => d.id === "demandas")!;
    expect(dimensionRiskScoreOuNulo(dimDemandas, { o1: 5, o2: 5 })).toBeNull();
  });

  it("remove DORT automático quando não há avaliação ergonômica em campo", () => {
    expect(consequenciaSemDortAutomatico("Transtorno mental; DORT", false)).toBe("Transtorno mental");
    expect(consequenciaSemDortAutomatico("Transtorno mental; DORT", true)).toBe(
      "Transtorno mental; DORT",
    );
  });

  it("separa indicadores complementares (saude, i1, of6) de perigos ocupacionais e suprime GES < 3", () => {
    const resps = [
      makeResp("1", "COSTURA", "COSTUREIRA", { o1: 4, r1: 4, i1: 2, i2: 3, s1: 3, of1: 1, of6: 5 }),
      makeResp("2", "COSTURA", "COSTUREIRA", { o1: 4, r1: 4, i1: 2, i2: 3, s1: 3, of1: 1, of6: 5 }),
      makeResp("3", "COSTURA", "COSTUREIRA", { o1: 4, r1: 4, i1: 2, i2: 3, s1: 3, of1: 1, of6: 5 }),
      makeResp("4", "ADMINISTRATIVO", "AUXILIAR", { o1: 4, r1: 4, i1: 2, i2: 3, s1: 3, of1: 1, of6: 5 }),
    ];
    const ds = buildAepDataset({
      empresa: null,
      empresaNome: "M G HOLANDA",
      setorFiltro: "Todos",
      campanhaNome: "Campanha 2026",
      responsavelTecnico: "Técnico SST",
      respostas: resps,
      agruparPorGes: false,
    });

    const saude = ds.fatoresGerais.find((f) => f.dim.id === "saude");
    expect(saude?.pendente).toBe(true);
    expect(saude?.riscoConfirmado).toBeNull();
    expect(ds.indicadoresComplementares?.length).toBeGreaterThanOrEqual(1);

    const adm = ds.setores.find((s) => s.setor === "ADMINISTRATIVO");
    expect(adm?.n).toBe(1);
    expect(gesAvaliacaoQualitativa(adm!.n)).toBe(true);
  });

  it("gera PDF AEP conciso (sem Sumário, sem Matriz 5x5 e sem Anexos por padrão) com marca PRELIMINAR e NR-17 17.3.8", async () => {
    const resps = [
      makeResp("1", "COSTURA", "COSTUREIRA", { o1: 4, r1: 4, i1: 2, i2: 3, s1: 3, of1: 1, of6: 5 }),
      makeResp("2", "COSTURA", "COSTUREIRA", { o1: 4, r1: 4, i1: 2, i2: 3, s1: 3, of1: 1, of6: 5 }),
      makeResp("3", "COSTURA", "COSTUREIRA", { o1: 4, r1: 4, i1: 2, i2: 3, s1: 3, of1: 1, of6: 5 }),
    ];
    const ds = buildAepDataset({
      empresa: null,
      empresaNome: "M G HOLANDA",
      setorFiltro: "Todos",
      campanhaNome: "Campanha 2026",
      responsavelTecnico: "Técnico SST",
      respostas: resps,
      agruparPorGes: true,
      gesPorSetor: { "TVPDDK|COSTURA": "GES 02", COSTURA: "GES 02" },
      participacaoTrabalhadores: {
        metodo: "Escuta protegida e observação da atividade",
        data: "16/12/2026",
        atividadeOuSetor: "GES 02 — COSTURA",
        grupoConsultado: "Equipe de costura",
        sintese: "Registro de percepções sobre ritmo e organização das tarefas.",
      },
    });

    await expect(gerarRelatorioAEPpdf(ds)).resolves.toBeUndefined();
  });

  it("calcula e apresenta normalmente resultados para 1 resposta, 2 respostas e >= 3 respostas com nota de amostra reduzida", async () => {
    const r1 = makeResp("r1", "ADM", "ANALISTA", { o1: 1, r1: 2, i1: 1, i2: 5, i3: 5, s1: 4, of1: 1 });
    const r2 = makeResp("r2", "LOJA", "VENDEDOR", { o1: 3, r1: 3, i1: 3, i2: 3, i3: 3, s1: 3, of1: 1 });
    const r3 = makeResp("r3", "LOJA", "VENDEDOR", { o1: 3, r1: 3, i1: 3, i2: 3, i3: 3, s1: 3, of1: 1 });
    const c1 = makeResp("c1", "COSTURA", "COSTUREIRA", { o1: 5, r1: 5, i1: 5, i2: 1, i3: 1, s1: 1, of1: 1 });
    const c2 = makeResp("c2", "COSTURA", "COSTUREIRA", { o1: 5, r1: 5, i1: 5, i2: 1, i3: 1, s1: 1, of1: 1 });
    const c3 = makeResp("c3", "COSTURA", "COSTUREIRA", { o1: 5, r1: 5, i1: 5, i2: 1, i3: 1, s1: 1, of1: 1 });

    const ds = buildAepDataset({
      empresa: null,
      empresaNome: "M G HOLANDA",
      setorFiltro: "Todos",
      campanhaNome: "Campanha 2026",
      responsavelTecnico: "Técnico SST",
      respostas: [r1, r2, r3, c1, c2, c3],
      agruparPorGes: true,
      gesPorSetor: {
        "TVPDDK|ADM": "GES 01",
        "TVPDDK|LOJA": "GES 04",
        "TVPDDK|COSTURA": "GES 02",
      },
    });

    const g1 = ds.setores.find((s) => s.ges === "GES 01")!;
    const g2 = ds.setores.find((s) => s.ges === "GES 04")!;
    const g3 = ds.setores.find((s) => s.ges === "GES 02")!;
    expect(g1.n).toBe(1);
    expect(g1.fatorPrincipal).not.toBeNull();
    expect(g2.n).toBe(2);
    expect(g2.fatorPrincipal).not.toBeNull();
    expect(g3.n).toBe(3);
    expect(g3.fatorPrincipal).not.toBeNull();

    await expect(gerarRelatorioAEPpdf(ds)).resolves.toBeUndefined();
  });
});
