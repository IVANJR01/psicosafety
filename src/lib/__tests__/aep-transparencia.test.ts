import { describe, expect, it } from "vitest";
import { DIMENSIONS } from "@/lib/copsoq";
import { ESCALA_SEVERIDADE, SEVERIDADE_DIM, faixaPxS } from "@/lib/risco-matriz";
import {
  NOTA_DORT,
  NOTA_SAUDE_PROVISORIA,
  NOTA_SEPARACAO_P_S,
  nivelDaConsequencia,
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

  it("Saúde e bem-estar: indicador complementar, não perigo nem diagnóstico", () => {
    const saude = linhas.find((l) => l.dominio === "Saúde e bem-estar")!;
    expect(saude.severidade).toBe(4);
    expect(saude.perigo).toMatch(/não é perigo do Guia MTE/);
    expect(saude.justificativa).toMatch(/não perigo ocupacional nem diagnóstico/i);
    expect(saude.justificativa).toMatch(/não comprova transtorno mental/i);
    expect(saude.criterioRevisao).toMatch(/perigo de origem/i);
  });

  it("domínio não mapeado: avaliação técnica pendente, sem S nem consequência presumida", () => {
    const [l] = fundamentacaoSeveridade([{ id: "xyz", title: "Domínio novo" }]);
    expect(l.severidade).toBeNull();
    expect(l.nivelEscala).toBe("Avaliação técnica pendente");
    expect(l.consequencia).toBe("A identificar em campo");
    expect(l.perigo).toMatch(/perigo a identificar em campo/);
    expect(l.justificativa).toMatch(/não mapeado/i);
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

  it("a nota do anexo declara a regra: exposição e controles alteram P, não S", () => {
    expect(NOTA_SEPARACAO_P_S).toMatch(/consequência potencial/);
    expect(NOTA_SEPARACAO_P_S).toMatch(/alteram a Probabilidade \(P\), não a Severidade/);
  });
});

describe("3c. correspondência consequência potencial → nível da escala (Opção A)", () => {
  const linhas = fundamentacaoSeveridade(DIMENSIONS);

  it("transtorno mental corresponde ao nível 4 — transtornos psicológicos", () => {
    expect(nivelDaConsequencia("Transtorno mental")).toBe(4);
    expect(nivelDaConsequencia("Transtorno mental; DORT")).toBe(4);
    expect(ESCALA_SEVERIDADE[4]).toBe("transtornos psicológicos");
  });

  it("consequência sem correspondência definida não recebe nível presumido", () => {
    expect(nivelDaConsequencia("DORT")).toBeNull();
    expect(nivelDaConsequencia("Fadiga")).toBeNull();
  });

  it("todo S do anexo é o nível da escala da consequência impressa na mesma linha", () => {
    for (const l of linhas) {
      expect(l.severidade, l.dominio).toBe(nivelDaConsequencia(l.consequencia));
      expect(l.severidade).not.toBeNull();
      expect(l.nivelEscala).toBe(`${l.severidade} — ${ESCALA_SEVERIDADE[l.severidade!]}`);
    }
  });

  it("a tabela de severidade por domínio não tem valor sem correspondência na escala", () => {
    for (const [dim, s] of Object.entries(SEVERIDADE_DIM))
      expect(s, dim).toBe(nivelDaConsequencia(mteParaDim(dim).consequencia));
  });

  it("Comportamentos ofensivos: S4 de referência; S5 só com justificativa específica", () => {
    const l = linhas.find((x) => x.dominio === "Comportamentos ofensivos")!;
    expect(l.severidade).toBe(4);
    expect(l.criterioRevisao).toMatch(/S5 \(adoecimento grave\) só se o responsável técnico/);
    expect(l.criterioRevisao).toMatch(/justificativa registrada no PGR/);
    expect(l.criterioRevisao).toMatch(/ocorrência alteram P, não S/);
  });

  it("DORT: linhas com DORT trazem o tratamento explícito; as demais não", () => {
    for (const l of linhas) {
      if (/dort/i.test(l.consequencia)) expect(l.tratamentoDort, l.dominio).toBe(NOTA_DORT);
      else expect(l.tratamentoDort, l.dominio).toBeUndefined();
    }
    expect(linhas.some((l) => l.tratamentoDort)).toBe(true);
    expect(NOTA_DORT).toMatch(/não é classificada na escala/);
    expect(NOTA_DORT).toMatch(/NR-17/);
  });
});

describe("fator principal do GES em empate de P×S", () => {
  it("vence o maior percentual, não a ordem do questionário", () => {
    // Organização vem antes de Interface no questionário. Organização com
    // ~44% (P3) e Interface com ~56% (P3): 3×4 = 12 nos dois.
    const answers: Record<string, number> = {};
    for (const d of semDemandas)
      for (const q of d.questions) {
        const risco = d.id === "organizacao" ? 2.75 : d.id === "interface" ? 3.25 : 1;
        answers[q.id] = q.reverse ? 6 - risco : risco;
      }
    const r = { id: "r", setor: "Limpeza", cargo: "Auxiliar", answers } as unknown as Resposta;
    const ds = dataset(semDemandas, [r]);
    const org = ds.setores[0].fatores.find((f) => f.dim.id === "organizacao")!;
    const itf = ds.setores[0].fatores.find((f) => f.dim.id === "interface")!;
    expect(org.risco.valor).toBe(itf.risco.valor);
    expect(itf.scorePct).toBeGreaterThan(org.scorePct);
    expect(ds.setores[0].fatorPrincipal!.dim.id).toBe("interface");
  });
});

describe("Saúde e bem-estar: classificação mantida, de caráter provisório (Opção A)", () => {
  it("continua classificada com S4 pela matriz (decisão do responsável)", () => {
    const [l] = fundamentacaoSeveridade(DIMENSIONS.filter((d) => d.id === "saude"));
    expect(l.canonico).toBe("saude");
    expect(l.severidade).toBe(4);
    // P2 × S4 = 8 → TOLERÁVEL, como nas cinco linhas da M G Holanda.
    expect(faixaPxS(2 * 4)).toBe("TOLERÁVEL");
  });

  it("o texto definido pelo responsável está íntegro", () => {
    expect(NOTA_SAUDE_PROVISORIA).toMatch(
      /^Caráter provisório da classificação de Saúde e bem-estar:/,
    );
    expect(NOTA_SAUDE_PROVISORIA).toMatch(/caráter provisório e orientador/);
    expect(NOTA_SAUDE_PROVISORIA).toMatch(
      /não constituindo, isoladamente, identificação definitiva do perigo ocupacional, diagnóstico clínico ou comprovação de adoecimento/,
    );
    expect(NOTA_SAUDE_PROVISORIA).toMatch(
      /perigo de origem deverá ser investigado e confirmado em campo/,
    );
    expect(NOTA_SAUDE_PROVISORIA).toMatch(/classificação de risco deverá ser reavaliada/);
  });

  it("o dataset do AEP com Saúde respondida tem a linha de fundamentação que dispara a nota", () => {
    const ds = dataset(DIMENSIONS, [resposta(DIMENSIONS, 3)]);
    expect(ds.fundamentacaoSeveridade.some((f) => f.canonico === "saude")).toBe(true);
    const saude = ds.fatoresGerais.find((f) => f.dim.id === "saude")!;
    expect(saude.pendente).toBe(false);
    expect(saude.risco.valor).toBe(saude.prob * 4);
  });
});
