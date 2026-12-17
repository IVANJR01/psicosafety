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
    expect(t).toContain("INVENTÁRIO PRELIMINAR DE RISCOS E SUBSÍDIOS AO PGR");
    expect(t).toContain("P4 × S4 = 16 INTOLERÁVEL");
    expect(t).toContain("Toda classificação abaixo é PROVISÓRIA");
    // Só o exigido: plano com responsável e acompanhamento (NR-01, 1.5.5.2.2).
    expect(t).toContain("Responsável");
    expect(t).toContain("Como conferir");
    expect(t).toContain("PLANO DE AÇÃO PRELIMINAR");
    expect(t).toContain("Portaria MTE nº 1.419/2024");
    // Fator do Guia sem pergunta no instrumento é citado pelo nome.
    expect(t).toContain("Fatores do Guia MTE sem pergunta respondida nesta coleta");
    expect(t).toContain("Trabalho remoto e isolado");
    expect(t).toContain("revista em até 2 anos");
    expect(t).not.toContain("ciclo anual");
    // Relatório enxuto: sem sumário, ranking repetido e anexos I e II.
    expect(t).not.toMatch(/SUMÁRIO|INTRODUÇÃO|RESULTADO DA AVALIAÇÃO|CONCLUSÕES E RECOMENDAÇÕES PRELIMINARES|Anexo I/);
    // Citação sem fonte verificável e coluna que repetia o nº de respostas.
    expect(t).not.toContain("Manual MTE 2026");
    expect(t).not.toContain("Nº Trab.");
    // GES < 3 respostas continua sem P, S ou P×S.
    expect(t).toContain("Avaliação qualitativa em campo, sem P × S");
  });
});

describe("GES com menos de 3 respostas: grupo 'Demais setores agrupados'", () => {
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

  it("soma os GES pequenos num grupo com resultado e P × S provisório", () => {
    const ds = montar([
      ["Administrativo", 2],
      ["Costura", 18],
      ["Separação", 2],
      ["Loja", 1],
      ["Limpeza", 2],
    ]);
    expect(ds.setores.map((s) => s.n)).toEqual([18, 7]);
    const demais = ds.setores[1];
    expect(demais.label.startsWith(ROTULO_DEMAIS_SETORES)).toBe(true);
    expect(demais.agrupados?.map((a) => a.setor)).toEqual([
      "Administrativo",
      "Separação",
      "Loja",
      "Limpeza",
    ]);
    expect(classificacaoProvisoria(demais.fatorPrincipal!)).not.toBeNull();
    // A guarda de agrupamento por GES aceita o grupo (confere os GES que o compõem).
    expect(() => assertAgrupamentoGesAplicado(ds)).not.toThrow();
  });

  it("um único GES pequeno não é agrupado: segue em avaliação qualitativa", () => {
    const ds = montar([
      ["Costura", 18],
      ["Loja", 2],
    ]);
    expect(ds.setores.find((s) => s.setor === "Loja")?.n).toBe(2);
    expect(ds.setores.some((s) => s.agrupados)).toBe(false);
  });

  it("GES pequenos que somados não chegam a 3 respostas não são agrupados", () => {
    const ds = montar([
      ["Costura", 18],
      ["Loja", 1],
      ["Limpeza", 1],
    ]);
    expect(ds.setores.some((s) => s.agrupados)).toBe(false);
  });
});
