import { describe, expect, it, vi } from "vitest";
import * as pdfLoader from "@/lib/pdf-loader";
import { DIMENSIONS } from "@/lib/copsoq";
import { gerarRelatorioAEPpdf, ordenarMedidasOrganizacionaisPrimeiro } from "@/lib/exports/aep-pdf";
import {
  assertAgrupamentoGesAplicado,
  buildAepDataset,
  ROTULO_DEMAIS_SETORES,
  classificacaoProvisoria,
  conteudoMinimoInventario,
  dominiosDoInstrumentoPorFator,
  gesMapKey,
  MARCA_PROVISORIA,
  MTE_MAPA,
  textoClassificacaoProvisoria,
} from "@/lib/exports/aep-data";
import type { Resposta } from "@/lib/storage";

/*
 * Conformidade do AEP com o Guia MTE (2025) e a NR-01, item 1.5.7.3.2.
 * DADOS FICTÍCIOS.
 */

// risco 1..5 por domínio (1 = menor). Produção: demandas alta (75%).
function respostas(setor: string, n: number, riscos: Record<string, number>, outros = 2) {
  return Array.from({ length: n }, (_, j) => {
    const answers: Record<string, number> = {};
    for (const d of DIMENSIONS)
      for (const q of d.questions) {
        const r = riscos[d.id] ?? outros;
        answers[q.id] = q.reverse ? 6 - r : r;
      }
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

function dataset() {
  const rs = [...respostas("Produção", 6, { demandas: 4 }), ...respostas("Apoio", 2, {})];
  return buildAepDataset({
    empresa: null,
    empresaNome: "Empresa Fictícia",
    setorFiltro: "",
    campanhaNome: "",
    responsavelTecnico: "",
    respostas: rs,
    agruparPorGes: true,
    gesPorSetor: { [gesMapKey("FIC", "Produção")]: "01", [gesMapKey("FIC", "Apoio")]: "02" },
    gesCadastrados: [
      { codigoEmpresa: "FIC", setor: "Produção", ges: "01" },
      { codigoEmpresa: "FIC", setor: "Apoio", ges: "02" },
    ],
    dimensoes: DIMENSIONS,
  });
}

async function textoDoPdf() {
  const textos: string[] = [];
  const orig = pdfLoader.carregarJsPdf;
  const spy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
    const { jsPDF: Real, autoTable } = await orig();
    class J extends Real {
      constructor(o?: ConstructorParameters<typeof Real>[0]) {
        super(o);
        const t = this.text.bind(this) as (...a: unknown[]) => J;
        this.text = ((s: string | string[], ...r: unknown[]) => {
          textos.push(...(Array.isArray(s) ? s : [s]).map(String));
          return t(s, ...r);
        }) as unknown as J["text"];
        this.save = (() => this) as unknown as J["save"];
      }
    }
    return { jsPDF: J as unknown as typeof Real, autoTable };
  });
  try {
    await gerarRelatorioAEPpdf(dataset(), {
      throwOnError: true,
      incluirGraficos: false,
      incluirPlanoAcao: true,
      incluirAnexos: true,
    });
  } finally {
    spy.mockRestore();
  }
  return textos.join(" ").replace(/\s+/g, " ");
}

describe("classificação provisória P × S (NR-01, 1.5.7.3.2 'i')", () => {
  it("GES representativo recebe P × S marcado como provisório", () => {
    const prod = dataset().setores.find((s) => s.setor === "Produção")!;
    const fp = prod.fatorPrincipal!;
    expect(classificacaoProvisoria(fp)).toEqual({ p: 4, s: 4, valor: 16, faixa: "INTOLERÁVEL" });
    const txt = textoClassificacaoProvisoria(fp)!;
    expect(txt).toContain("P4 × S4 = 16 — INTOLERÁVEL");
    expect(txt).toContain(MARCA_PROVISORIA);
  });

  it("fator sem enquadramento (Saúde e bem-estar) não recebe classificação", () => {
    const prod = dataset().setores.find((s) => s.setor === "Produção")!;
    const saude = prod.fatores.find((f) => f.dim.id === "saude")!;
    expect(classificacaoProvisoria(saude)).toBeNull();
    expect(textoClassificacaoProvisoria(saude)).toBeNull();
  });
});

describe("conteúdo mínimo do inventário (1.5.7.3.2)", () => {
  it("lista os 9 itens, a–i, sem declarar atendido o que o questionário não levanta", () => {
    const itens = conteudoMinimoInventario({ temControlesInformados: false });
    expect(itens.map((i) => i.item)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h", "i"]);
    const sit = Object.fromEntries(itens.map((i) => [i.item, i.situacao]));
    expect(sit.a).toBe("Pendente"); // processos e ambientes
    expect(sit.g).toBe("Pendente"); // caracterização da exposição
    expect(sit.f).toBe("Pendente"); // sem controles informados
    expect(sit.i).toBe("Provisório"); // classificação provisória
    expect(sit.e).toBe("Parcial"); // falta o total de trabalhadores por GES
    expect(sit.h).toBe("Parcial"); // só psicossocial, não é a ergonomia toda
    const comTotal = conteudoMinimoInventario({
      temControlesInformados: false,
      temTotalPorGes: true,
    });
    expect(comTotal.find((i) => i.item === "e")!.situacao).toBe("Atendido");
  });

  it("controles informados pela empresa tornam o item f parcial, não atendido", () => {
    const f = conteudoMinimoInventario({ temControlesInformados: true }).find(
      (i) => i.item === "f",
    )!;
    expect(f.situacao).toBe("Parcial");
  });
});

describe("Anexo I: domínios do questionário aplicado", () => {
  it("usa os títulos reais do instrumento e marca fatores não contemplados", () => {
    const mapa = dominiosDoInstrumentoPorFator(DIMENSIONS);
    expect(mapa.get("Excesso de demandas no trabalho (sobrecarga)")).toContain(
      DIMENSIONS.find((d) => d.id === "demandas")!.title,
    );
    expect(mapa.get("Trabalho remoto e isolado")).toEqual([]);
    // Nenhum nome genérico que não existe no questionário.
    const todos = [...mapa.values()].flat();
    expect(todos).not.toContain("Valores / Capital Social");
    expect(todos).not.toContain("Exigências no Trabalho");
    expect(mapa.size).toBe(MTE_MAPA.length);
  });
});

describe("plano: medidas organizacionais antes das individuais (Guia MTE, p. 15)", () => {
  it("acolhimento e PAE vão para o fim", () => {
    const ord = ordenarMedidasOrganizacionaisPrimeiro([
      { titulo: "Canal confidencial de acolhimento" },
      { titulo: "Redistribuir tarefas" },
      { titulo: "Programa de apoio ao empregado (PAE)" },
      { titulo: "Revisar dimensionamento da equipe" },
    ]);
    expect(ord.map((a) => a.titulo)).toEqual([
      "Redistribuir tarefas",
      "Revisar dimensionamento da equipe",
      "Canal confidencial de acolhimento",
      "Programa de apoio ao empregado (PAE)",
    ]);
  });
});

describe("PDF do AEP conforme o Guia MTE", () => {
  it("traz classificação provisória, conteúdo mínimo e base normativa correta", async () => {
    const t = await textoDoPdf();
    // Sete seções, nesta ordem (versão enxuta, sem sumário nem anexos).
    const secoes = [
      "IDENTIFICAÇÃO DA EMPRESA",
      "METODOLOGIA E PRESERVAÇÃO DE SIGILO",
      "CARACTERIZAÇÃO DOS GES E RESULTADO DO QUESTIONÁRIO",
      "CRITÉRIOS DE AVALIAÇÃO",
      "INVENTÁRIO DE RISCOS PSICOSSOCIAIS POR SETOR",
      "PLANO DE AÇÃO",
      "ENCERRAMENTO, ASSINATURAS E GUARDA",
    ].map((x) => t.indexOf(x));
    expect(secoes.every((i) => i > 0)).toBe(true);
    expect([...secoes].sort((a, b) => a - b)).toEqual(secoes);
    expect(t).toMatch(/P\d × S\d = \d+/);
    expect(t).toContain("(P provisório)");
    // Plano com responsável e acompanhamento (NR-01, 1.5.5.2.2).
    expect(t).toContain("Responsável");
    expect(t).toContain("Acompanhamento");
    expect(t).toContain("Aferição de eficácia");
    expect(t).not.toContain("Como conferir");
    expect(t).toContain("revista em até 2 anos");
    expect(t).toContain("20 anos (NR-01, 1.5.7.3.3)");
    expect(t).toContain("1.5.7.3.2");
    expect(t).not.toMatch(/SUMÁRIO|INTRODUÇÃO|Anexo I|Manual MTE 2026|Nº Trab\./);
    // Capa sem período nem versão; GES < 3 sem nota.
    expect(t.slice(0, t.indexOf("01 IDENTIFICAÇÃO"))).not.toMatch(/Coleta|Questionário:/);
    expect(t).toContain("Pendente de avaliação em campo (sigilo — n < 3)");
    // Matriz em ordem crescente de S em cada linha; legenda de S separada.
    expect(t).toContain("P3 — Possível 3 6 9 12 15");
    expect(t).toContain("P2 — Pouco provável 2 4 6 8 10");
    expect(t).toContain("P1 — Rara 1 2 3 4 5");
    expect(t).toContain(
      "S: 3 = estresse ocupacional; 4 = transtornos psicológicos / DORT; 5 = adoecimento ou lesão grave.",
    );
    expect(t).toContain("(5 - média) / 4 × 100");
  });
});

describe("GES com menos de 3 respostas: cada GES na própria linha", () => {
  const gesMap = (setores: string[]) =>
    Object.fromEntries(
      setores.map((s, i) => [gesMapKey("FIC", s), String(i + 1).padStart(2, "0")]),
    );
  const montar = (grupos: Array<[string, number]>) => {
    const nomes = grupos.map(([s]) => s);
    return buildAepDataset({
      empresa: null,
      empresaNome: "Empresa Fictícia",
      setorFiltro: "",
      campanhaNome: "",
      responsavelTecnico: "",
      respostas: grupos.flatMap(([s, n]) => respostas(s, n, { demandas: 3 })),
      agruparPorGes: true,
      gesPorSetor: gesMap(nomes),
      gesCadastrados: nomes.map((s, i) => ({
        codigoEmpresa: "FIC",
        setor: s,
        ges: String(i + 1).padStart(2, "0"),
      })),
      dimensoes: DIMENSIONS,
    });
  };

  it("mantém cada GES pequeno separado e sem agrupamento", () => {
    const ds = montar([
      ["Administrativo", 2],
      ["Costura", 18],
      ["Separação", 2],
      ["Loja", 1],
      ["Limpeza", 2],
    ]);
    expect(ds.setores.map((s) => [s.setor, s.n])).toEqual([
      ["Administrativo", 2],
      ["Costura", 18],
      ["Separação", 2],
      ["Loja", 1],
      ["Limpeza", 2],
    ]);
    expect(ds.setores.some((s) => s.agrupados)).toBe(false);
    expect(ds.setores.some((s) => s.label.startsWith(ROTULO_DEMAIS_SETORES))).toBe(false);
    expect(ds.estatisticaQuestionario.map((l) => [l.label, l.n, l.dominios === null])).toEqual([
      ["GES 01 — Administrativo", 2, true],
      ["GES 02 — Costura", 18, false],
      ["GES 03 — Separação", 2, true],
      ["GES 04 — Loja", 1, true],
      ["GES 05 — Limpeza", 2, true],
    ]);
    // Os GES pequenos ficam fora do consolidado, para não revelar o grupo por subtração.
    expect(ds.temGesIsolado).toBe(true);
    expect(ds.fatoresGerais.find((f) => f.n > 0)?.n).toBe(18);
    expect(() => assertAgrupamentoGesAplicado(ds)).not.toThrow();
  });

  it("um único GES pequeno segue em avaliação qualitativa", () => {
    const ds = montar([
      ["Costura", 18],
      ["Loja", 2],
    ]);
    expect(ds.setores.find((s) => s.setor === "Loja")?.n).toBe(2);
    expect(ds.setores.some((s) => s.agrupados)).toBe(false);
    expect(ds.estatisticaQuestionario.find((l) => l.n === 2)?.dominios).toBeNull();
  });

  it("GES pequenos continuam separados mesmo quando somados não chegam a 3", () => {
    const ds = montar([
      ["Costura", 18],
      ["Loja", 1],
      ["Limpeza", 1],
    ]);
    expect(ds.setores.map((s) => s.setor).sort()).toEqual(["Costura", "Limpeza", "Loja"]);
    expect(ds.setores.some((s) => s.agrupados)).toBe(false);
  });
});
