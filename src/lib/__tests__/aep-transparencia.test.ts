import { describe, expect, it } from "vitest";
import { DIMENSIONS } from "@/lib/copsoq";
import { SEVERIDADE_DIM, SEVERIDADE_PADRAO, faixaPxS } from "@/lib/risco-matriz";
import {
  NOTA_SEPARACAO_P_S,
  buildAepDataset,
  dominiosNaoContemplados,
  fundamentacaoSeveridade,
  mteParaDim,
  rotuloNivelPxS,
} from "@/lib/exports/aep-data";
import type { Resposta } from "@/lib/storage";

// Instrumento como o aplicado à M G Holanda: sem o domínio Demandas.
const semDemandas = DIMENSIONS.filter((d) => d.id !== "demandas");

function resposta(dims: typeof DIMENSIONS, valor: number, extra: Record<string, unknown> = {}) {
  const answers: Record<string, number> = {};
  for (const d of dims) for (const q of d.questions) answers[q.id] = valor;
  return {
    id: "r",
    setor: "Costura",
    cargo: "Costureira",
    answers,
    ...extra,
  } as unknown as Resposta;
}

function dataset(dims: typeof DIMENSIONS, respostas: Resposta[]) {
  return buildAepDataset({
    empresa: null,
    empresaNome: "Teste",
    setorFiltro: "",
    campanhaNome: "",
    responsavelTecnico: "",
    respostas,
    agruparPorGes: false,
    dimensoes: dims,
  });
}

describe("1. domínio de referência não contemplado no instrumento", () => {
  it("aponta Demandas quando o questionário aplicado não tem o domínio", () => {
    expect(dominiosNaoContemplados(semDemandas)).toEqual(["Demandas no trabalho"]);
  });

  it("não aponta nada quando o instrumento tem todos os domínios de referência", () => {
    expect(dominiosNaoContemplados(DIMENSIONS)).toEqual([]);
  });

  it("reconhece o domínio pelo título quando o banco usa outro slug", () => {
    const outroSlug = DIMENSIONS.map((d) =>
      d.id === "demandas" ? { ...d, id: "demandas_trabalho" } : d,
    );
    expect(dominiosNaoContemplados(outroSlug)).toEqual([]);
  });

  it("não classifica o domínio ausente: ele não entra nos fatores (nem como 0%)", () => {
    const ds = dataset(semDemandas, [resposta(semDemandas, 3)]);
    expect(ds.dominiosNaoContemplados).toEqual(["Demandas no trabalho"]);
    expect(ds.fatoresGerais.some((f) => f.dim.id === "demandas")).toBe(false);
  });

  it("distingue 'sem respostas' (está no instrumento) de 'não contemplado'", () => {
    // Instrumento completo, mas ninguém respondeu Demandas.
    const r = resposta(semDemandas, 3);
    const ds = dataset(DIMENSIONS, [r]);
    expect(ds.dominiosNaoContemplados).toEqual([]);
    const demandas = ds.fatoresGerais.find((f) => f.dim.id === "demandas");
    expect(demandas?.n).toBe(0);
  });
});

describe("2. classificação P×S provisória para GES com menos de 3 respostas", () => {
  it("acrescenta a ressalva com 1 ou 2 respostas", () => {
    expect(rotuloNivelPxS("MODERADO", 1)).toBe("MODERADO\n— provisório");
    expect(rotuloNivelPxS("TRIVIAL", 2)).toBe("TRIVIAL\n— provisório");
  });

  it("não altera o rótulo com 3 ou mais respostas", () => {
    expect(rotuloNivelPxS("TOLERÁVEL", 3)).toBe("TOLERÁVEL");
    expect(rotuloNivelPxS("TOLERÁVEL", 18)).toBe("TOLERÁVEL");
  });

  it("mantém a faixa matemática como início do rótulo (pontuação inalterada)", () => {
    // P4 × S3 = 12 → MODERADO, como no GES 05 — Limpeza.
    const faixa = faixaPxS(4 * 3);
    expect(faixa).toBe("MODERADO");
    expect(rotuloNivelPxS(faixa, 1).startsWith(faixa)).toBe(true);
  });
});

describe("3. fundamentação da severidade", () => {
  const linhas = fundamentacaoSeveridade(DIMENSIONS);

  it("tem uma linha por domínio avaliado, com todas as colunas preenchidas", () => {
    expect(linhas).toHaveLength(DIMENSIONS.length);
    for (const l of linhas) {
      expect(l.dominio).toBeTruthy();
      expect(l.perigo).toBeTruthy();
      expect(l.consequencia).toBeTruthy();
      expect(l.justificativa.length).toBeGreaterThan(20);
      expect(l.criterioRevisao.length).toBeGreaterThan(20);
    }
  });

  it("usa a mesma severidade da matriz (não muda a matriz P×S)", () => {
    for (const d of DIMENSIONS) {
      const l = linhas.find((x) => x.dominio === d.title)!;
      expect(l.severidade).toBe(SEVERIDADE_DIM[d.id]);
    }
  });

  it("usa o mesmo perigo e consequência do inventário", () => {
    for (const d of DIMENSIONS) {
      const l = linhas.find((x) => x.dominio === d.title)!;
      expect(l.perigo).toBe(mteParaDim(d.id).perigo);
      expect(l.consequencia).toBe(mteParaDim(d.id).consequencia);
    }
  });

  it("Saúde e bem-estar: S4 como referência revisável, não diagnóstico", () => {
    const saude = linhas.find((l) => l.dominio === "Saúde e bem-estar")!;
    expect(saude.severidade).toBe(4);
    expect(saude.justificativa).toMatch(/não diagnóstico/i);
    expect(saude.justificativa).toMatch(/não comprova transtorno mental/i);
    expect(saude.criterioRevisao).toMatch(/perigo de origem confirmado em campo/i);
  });

  it("domínio fora da tabela recebe a severidade padrão com justificativa de precaução", () => {
    const [l] = fundamentacaoSeveridade([{ id: "xyz", title: "Domínio novo" }]);
    expect(l.severidade).toBe(SEVERIDADE_PADRAO);
    expect(l.justificativa).toMatch(/precaução/i);
  });

  it("vem no dataset do AEP só para os domínios do instrumento aplicado", () => {
    const ds = dataset(semDemandas, [resposta(semDemandas, 3)]);
    expect(ds.fundamentacaoSeveridade.map((l) => l.dominio)).toEqual(
      semDemandas.map((d) => d.title),
    );
  });
});

describe("3b. Anexo II não mistura Severidade (S) com Probabilidade (P)", () => {
  const linhas = [
    ...fundamentacaoSeveridade(DIMENSIONS),
    ...fundamentacaoSeveridade([{ id: "xyz", title: "Domínio novo" }]),
  ];
  // Fatores de exposição: pertencem a P.
  const FATOR_DE_P = /exposi|frequ|eventual|recorr|ocorr|jornada|control/i;

  it("todo critério de revisão fala da consequência potencial", () => {
    for (const l of linhas) expect(l.criterioRevisao).toMatch(/consequência potencial/i);
  });

  it("nenhum critério manda subir ou baixar S por exposição, frequência ou ocorrência", () => {
    for (const l of linhas) {
      // Cada frase que cita um fator de exposição tem de atribuí-lo a P.
      for (const frase of l.criterioRevisao.split(/(?<=[.;])\s+/)) {
        if (FATOR_DE_P.test(frase)) expect(frase, l.dominio).toMatch(/altera(m)? P, não S/);
      }
      expect(l.criterioRevisao).not.toMatch(/reduzir se a exposi/i);
      expect(l.criterioRevisao).not.toMatch(/afastar a ocorrência/i);
    }
  });

  it("Comportamentos ofensivos mantém S5 sem ocorrência confirmada", () => {
    const l = linhas.find((x) => x.dominio === "Comportamentos ofensivos")!;
    expect(l.severidade).toBe(5);
    expect(l.criterioRevisao).toMatch(/^Manter S5/);
    expect(l.criterioRevisao).not.toMatch(/^Reduzir/);
  });

  it("a nota do anexo declara a regra: exposição e controles alteram P, não S", () => {
    expect(NOTA_SEPARACAO_P_S).toMatch(/consequência potencial/);
    expect(NOTA_SEPARACAO_P_S).toMatch(/alteram a Probabilidade \(P\), não a Severidade/);
  });
});
