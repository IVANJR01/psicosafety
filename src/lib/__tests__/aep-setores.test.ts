import { describe, it, expect } from "vitest";
import { buildAepDataset } from "@/lib/exports/aep-data";
import { gerarRelatorioAEPpdf } from "@/lib/exports/aep-pdf";
import type { Resposta } from "@/lib/respostas";

const mk = (
  id: string,
  setor: string,
  cargo: string,
  answers: Record<string, number>,
): Resposta => ({
  id,
  empresaId: "emp-1",
  codigoEmpresa: "EMP1",
  nomeEmpresa: "Empresa Setorial",
  setor,
  cargo,
  answers,
  criadoEm: "2026-12-10T10:00:00Z",
  campanhaId: "camp-1",
  versaoId: "74ce1d32-a8d6-4cb0-8e14-c182e9ad7811",
});

describe("Avaliação psicossocial por SETOR (12 cenários obrigatórios)", () => {
  it("1 e 3: empresa com apenas um setor e um GES sem duplicação", () => {
    const resps = [
      mk("1", "COSTURA", "COSTUREIRA", { o1: 4, r1: 4, i1: 4, i2: 2, i3: 2, s1: 2, of1: 1 }),
      mk("2", "COSTURA", "COSTUREIRA", { o1: 4, r1: 4, i1: 4, i2: 2, i3: 2, s1: 2, of1: 1 }),
      mk("3", "COSTURA", "COSTUREIRA", { o1: 4, r1: 4, i1: 4, i2: 2, i3: 2, s1: 2, of1: 1 }),
    ];
    const ds = buildAepDataset({
      empresa: null,
      empresaNome: "Empresa Setorial",
      setorFiltro: "Todos",
      campanhaNome: "C1",
      responsavelTecnico: "Técnico",
      respostas: resps,
      agruparPorGes: true,
      gesPorSetor: { "EMP1|COSTURA": "GES 02" },
    });

    expect(ds.avaliacaoPorSetor).toHaveLength(1);
    const st = ds.avaliacaoPorSetor![0];
    expect(st.setorNome).toBe("COSTURA");
    expect(st.quantidadeGes).toBe(1);
    expect(st.totalRespostas).toBe(3);
    expect(st.consolidacaoValida).toBe(true);
  });

  it("2 e 4: empresa com vários setores e setor com vários GES sem duplicar respostas", () => {
    const resps = [
      mk("1", "ADMINISTRATIVO", "RH", { o1: 4, r1: 4, i1: 4, i2: 2, i3: 2, s1: 2, of1: 1 }),
      mk("2", "ADMINISTRATIVO", "RH", { o1: 4, r1: 4, i1: 4, i2: 2, i3: 2, s1: 2, of1: 1 }),
      mk("3", "ADMINISTRATIVO", "RH", { o1: 4, r1: 4, i1: 4, i2: 2, i3: 2, s1: 2, of1: 1 }),
      mk("4", "PRODUCAO", "OPERADOR", { o1: 2, r1: 2, i1: 2, i2: 4, i3: 4, s1: 4, of1: 1 }),
      mk("5", "PRODUCAO", "OPERADOR", { o1: 2, r1: 2, i1: 2, i2: 4, i3: 4, s1: 4, of1: 1 }),
      mk("6", "PRODUCAO", "OPERADOR", { o1: 2, r1: 2, i1: 2, i2: 4, i3: 4, s1: 4, of1: 1 }),
    ];
    const ds = buildAepDataset({
      empresa: {
        id: "emp-1",
        codigo: "EMP1",
        nome: "Empresa Setorial",
        setoresFull: [
          { id: "s1", nome: "ADMINISTRATIVO", ges: "GES 01", num_trabalhadores: 10 },
          { id: "s2", nome: "ADMINISTRATIVO", ges: "GES 02", num_trabalhadores: 5 },
          { id: "s3", nome: "PRODUCAO", ges: "GES 03", num_trabalhadores: 20 },
        ],
      } as any,
      empresaNome: "Empresa Setorial",
      setorFiltro: "Todos",
      campanhaNome: "C1",
      responsavelTecnico: "Técnico",
      respostas: resps,
      agruparPorGes: true,
      gesPorSetor: { "EMP1|ADMINISTRATIVO": "GES 01", "EMP1|PRODUCAO": "GES 03" },
    });

    expect(ds.avaliacaoPorSetor).toHaveLength(2);
    const totalRespSetores = ds.avaliacaoPorSetor!.reduce((acc, s) => acc + s.totalRespostas, 0);
    expect(totalRespSetores).toBe(ds.totalRespostas);
    const adm = ds.avaliacaoPorSetor!.find((s) => s.setorNome === "ADMINISTRATIVO")!;
    expect(adm.quantidadeGes).toBe(2);
    expect(adm.trabalhadoresVinculados).toBe(15);
  });

  it("5, 6 e 7: GES/setor com 1 resposta, 2 respostas e >= 3 respostas preservando cálculo", () => {
    const resps = [
      mk("1", "SETOR_UM", "CARGO1", { o1: 1, r1: 1, i1: 1, i2: 5, i3: 5, s1: 5, of1: 1 }),
      mk("2", "SETOR_DOIS", "CARGO2", { o1: 3, r1: 3, i1: 3, i2: 3, i3: 3, s1: 3, of1: 1 }),
      mk("3", "SETOR_DOIS", "CARGO2", { o1: 3, r1: 3, i1: 3, i2: 3, i3: 3, s1: 3, of1: 1 }),
      mk("4", "SETOR_TRES", "CARGO3", { o1: 5, r1: 5, i1: 5, i2: 1, i3: 1, s1: 1, of1: 1 }),
      mk("5", "SETOR_TRES", "CARGO3", { o1: 5, r1: 5, i1: 5, i2: 1, i3: 1, s1: 1, of1: 1 }),
      mk("6", "SETOR_TRES", "CARGO3", { o1: 5, r1: 5, i1: 5, i2: 1, i3: 1, s1: 1, of1: 1 }),
    ];
    const ds = buildAepDataset({
      empresa: null,
      empresaNome: "Empresa Setorial",
      setorFiltro: "Todos",
      campanhaNome: "C1",
      responsavelTecnico: "Técnico",
      respostas: resps,
      agruparPorGes: true,
      gesPorSetor: {
        "EMP1|SETOR_UM": "GES 01",
        "EMP1|SETOR_DOIS": "GES 02",
        "EMP1|SETOR_TRES": "GES 03",
      },
    });

    const s1 = ds.avaliacaoPorSetor!.find((s) => s.setorNome === "SETOR_UM")!;
    const s2 = ds.avaliacaoPorSetor!.find((s) => s.setorNome === "SETOR_DOIS")!;
    const s3 = ds.avaliacaoPorSetor!.find((s) => s.setorNome === "SETOR_TRES")!;
    expect(s1.totalRespostas).toBe(1);
    expect(s1.amostraReduzida).toBe(true);
    expect(s1.maioresDominios.length).toBeGreaterThan(0);
    expect(s2.totalRespostas).toBe(2);
    expect(s2.amostraReduzida).toBe(true);
    expect(s3.totalRespostas).toBe(3);
    expect(s3.amostraReduzida).toBe(false);
  });

  it("8, 9, 10, 11 e 12: indicadores descritivos separados, setor sem respostas, dados incompletos e geração de PDF multipágina", async () => {
    const resps = [
      mk("1", "COMERCIAL", "VENDEDOR", { o1: 3, r1: 3, i1: 3, i2: 3, i3: 3, s1: 4, of1: 1 }),
      mk("2", "COMERCIAL", "VENDEDOR", { o1: 3, r1: 3, i1: 3, i2: 3, i3: 3, s1: 4, of1: 1 }),
      mk("3", "COMERCIAL", "VENDEDOR", { o1: 3, r1: 3, i1: 3, i2: 3, i3: 3, s1: 4, of1: 1 }),
      mk("4", "LOGISTICA", "MOTORISTA", { o1: 2, r1: 2, i1: 2, i2: 4, i3: 4, s1: 4, of1: 1 }),
      mk("5", "FINANCEIRO", "ANALISTA", { o1: 5, r1: 5, i1: 5, i2: 1, i3: 1, s1: 1, of1: 1 }),
    ];
    const ds = buildAepDataset({
      empresa: {
        id: "emp-1",
        codigo: "EMP1",
        nome: "Empresa Setorial",
        setoresFull: [
          { id: "s1", nome: "COMERCIAL", ges: "GES 01", num_trabalhadores: null },
          { id: "s2", nome: "LOGISTICA", ges: "GES 02", num_trabalhadores: 8 },
          { id: "s3", nome: "FINANCEIRO", ges: "GES 03", num_trabalhadores: 4 },
          { id: "s4", nome: "ALMOXARIFADO", ges: "GES 04", num_trabalhadores: 3 },
        ],
      } as any,
      empresaNome: "Empresa Setorial",
      setorFiltro: "Todos",
      campanhaNome: "C1",
      responsavelTecnico: "Técnico",
      respostas: resps,
      agruparPorGes: true,
      gesPorSetor: {
        "EMP1|COMERCIAL": "GES 01",
        "EMP1|LOGISTICA": "GES 02",
        "EMP1|FINANCEIRO": "GES 03",
        "EMP1|ALMOXARIFADO": "GES 04",
      },
    });

    const com = ds.avaliacaoPorSetor!.find((s) => s.setorNome === "COMERCIAL")!;
    expect(com.trabalhadoresVinculados).toBeNull();
    expect(com.indicadoresDescritivos.some((i) => i.titulo.includes("Saúde"))).toBe(true);
    const saudeRow = com.quadroTecnico.find((q) => q.dominioId === "saude")!;
    expect(saudeRow.ehDescritivo).toBe(true);
    expect(saudeRow.pxs).toContain("Indicador descritivo");

    const almox = ds.avaliacaoPorSetor!.find((s) => s.setorNome === "ALMOXARIFADO")!;
    expect(almox.semRespostas).toBe(true);
    expect(almox.totalRespostas).toBe(0);

    await expect(gerarRelatorioAEPpdf(ds)).resolves.toBeUndefined();
  });

  it("13: consistência numérica entre 1, 2 e >= 3 respostas sem bloqueio em telas técnicas e PGR técnico", async () => {
    const { aggregateBySetor } = await import("@/lib/empresa-stats");
    const { DIMENSIONS } = await import("@/lib/copsoq");
    const resps = [
      mk("1", "LIMPEZA", "AUX", { o1: 4, r1: 4, i1: 4, i2: 4, i3: 4, s1: 3, of1: 2 }),
      mk("2", "PORTARIA", "PORTEIRO", { o1: 2, r1: 2, i1: 2, i2: 2, i3: 2, s1: 2, of1: 1 }),
      mk("3", "PORTARIA", "PORTEIRO", { o1: 4, r1: 4, i1: 4, i2: 4, i3: 4, s1: 4, of1: 3 }),
      mk("4", "COSTURA", "COSTUREIRA", { o1: 3, r1: 3, i1: 3, i2: 3, i3: 3, s1: 3, of1: 2 }),
      mk("5", "COSTURA", "COSTUREIRA", { o1: 3, r1: 3, i1: 3, i2: 3, i3: 3, s1: 3, of1: 2 }),
      mk("6", "COSTURA", "COSTUREIRA", { o1: 3, r1: 3, i1: 3, i2: 3, i3: 3, s1: 3, of1: 2 }),
    ];

    const aggSetores = aggregateBySetor(resps, DIMENSIONS);
    const ds = buildAepDataset({
      empresa: null,
      empresaNome: "Empresa Teste 1-2-3",
      setorFiltro: "Todos",
      campanhaNome: "C1",
      responsavelTecnico: "Técnico",
      respostas: resps,
      agruparPorGes: true,
      gesPorSetor: {
        "EMP1|LIMPEZA": "GES 01",
        "EMP1|PORTARIA": "GES 02",
        "EMP1|COSTURA": "GES 03",
      },
    });

    for (const nome of ["LIMPEZA", "PORTARIA", "COSTURA"]) {
      const a = aggSetores.find((x) => x.setor === nome)!;
      const b = ds.avaliacaoPorSetor!.find((x) => x.setorNome === nome)!;
      expect(a.n).toBe(b.totalRespostas);
      const orgAgg = a.porDim.find((d) => d.dimId === "organizacao")!.score;
      const orgAep = b.quadroTecnico.find((q) => q.dominioId === "organizacao")!.criticidadePct;
      expect(orgAep).toBe(orgAgg);
    }
  });
});
