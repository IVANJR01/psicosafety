import { describe, expect, it, vi } from "vitest";
import {
  DIMENSIONS,
  LIKERT_FREQ,
  dimensionRiskScoreOuNulo,
  indicadoresComplementaresDoQuestionario,
  type Dimension,
} from "@/lib/copsoq";
import * as pdfLoader from "@/lib/pdf-loader";
import { gerarRelatorioAEPpdf } from "@/lib/exports/aep-pdf";
import { gerarPgrPdf, gerarPgrPdfGerencial } from "@/lib/pgr-pdf";
import {
  autorizarConsultaEmpresa,
  montarResumoGerencialEmpresa,
} from "@/lib/empresa-resumo-server";
import {
  autorizarExclusaoRespostaExcepcional,
  montarPayloadPainelAdmin,
} from "@/lib/admin-respostas-server";
import { ESCALA_SEVERIDADE, SEVERIDADE_DIM, faixaPxS } from "@/lib/risco-matriz";
import {
  aggregateDimensions,
  criticidadeFromScorePct,
  distribCriticidade,
  triagemDaDimensao,
} from "@/lib/empresa-stats";
import { isPerfilTecnicoSst } from "@/lib/auth";
import {
  NOTA_DORT,
  NOTA_SEPARACAO_P_S,
  nivelDaConsequencia,
  buildAepDataset,
  dominiosNaoContemplados,
  fundamentacaoSeveridade,
  gesAvaliacaoQualitativa,
  suprimirSubgruposFuncoes,
  mteParaDim,
  rotuloNivelPxS,
  rotuloProbabilidade,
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
  const enquadraveis = DIMENSIONS.filter((d) => d.id !== "saude");

  it("tem uma linha por domínio enquadrável, com todas as colunas preenchidas", () => {
    expect(linhas).toHaveLength(enquadraveis.length);
    for (const l of linhas) {
      expect(l.dominio).toBeTruthy();
      expect(l.perigo).toBeTruthy();
      expect(l.consequencia).toBeTruthy();
      expect(l.justificativa.length).toBeGreaterThan(20);
      expect(l.criterioRevisao.length).toBeGreaterThan(20);
    }
  });

  it("usa a mesma severidade da matriz (não muda a matriz P×S)", () => {
    for (const d of enquadraveis) {
      const l = linhas.find((x) => x.dominio === d.title)!;
      expect(l.severidade).toBe(SEVERIDADE_DIM[d.id]);
    }
  });

  it("usa o mesmo perigo e consequência do inventário", () => {
    for (const d of enquadraveis) {
      const l = linhas.find((x) => x.dominio === d.title)!;
      expect(l.perigo).toBe(mteParaDim(d.id).perigo);
      expect(l.consequencia).toBe(mteParaDim(d.id).consequencia);
    }
  });

  it("Saúde e bem-estar não aparece no Anexo II (não é perigo)", () => {
    expect(linhas.some((l) => l.canonico === "saude")).toBe(false);
  });

  it("domínio não mapeado não aparece no Anexo II", () => {
    expect(fundamentacaoSeveridade([{ id: "xyz", title: "Domínio novo" }])).toEqual([]);
  });

  it("vem no dataset do AEP só para os domínios do instrumento aplicado", () => {
    const ds = dataset(semDemandas, [resposta(semDemandas, 3)]);
    expect(ds.fundamentacaoSeveridade.map((l) => l.dominio)).toEqual(
      semDemandas.filter((d) => d.id !== "saude").map((d) => d.title),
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
    expect(org.riscoConfirmado).toBeNull();
    expect(itf.riscoConfirmado).toBeNull();
    expect(itf.scorePct).toBeGreaterThan(org.scorePct);
    expect(ds.setores[0].fatorPrincipal!.dim.id).toBe("interface");
  });
});

describe("revisão técnica dez/2026: auditoria de P, sigilo de GES < 3 e supressão de funções", () => {
  it("rotuloProbabilidade exibe P com o percentual de origem (ex.: P4 (67%))", () => {
    expect(rotuloProbabilidade(4, 67)).toBe("P4 (67%)");
    expect(rotuloProbabilidade(1, 8.4)).toBe("P1 (8%)");
  });

  it("gesAvaliacaoQualitativa separa grupos com menos de 3 respostas", () => {
    expect(gesAvaliacaoQualitativa(1)).toBe(true);
    expect(gesAvaliacaoQualitativa(2)).toBe(true);
    expect(gesAvaliacaoQualitativa(3)).toBe(false);
    expect(gesAvaliacaoQualitativa(18)).toBe(false);
  });

  it("suprimirSubgruposFuncoes aplica supressão primária (<= 3) e secundária complementar", () => {
    const comPequeno = suprimirSubgruposFuncoes([
      { funcao: "Operador(a)", n: 15 },
      { funcao: "Auxiliar", n: 3 },
    ]);
    expect(comPequeno.teveSupressao).toBe(true);
    expect(comPequeno.nomesVisiveis).toEqual(["Operador(a)"]);
    expect(comPequeno.linhasExibicao).toEqual([
      "Operador(a) (qtd. omitida por sigilo)",
      "Demais funções — omitidas por sigilo",
    ]);
    expect(comPequeno.linhasExibicao.join("\n")).not.toMatch(/Auxiliar|\(15\)|\(3\)/);

    const semPequenos = suprimirSubgruposFuncoes([
      { funcao: "Costureira", n: 10 },
      { funcao: "Revisora", n: 8 },
    ]);
    expect(semPequenos.teveSupressao).toBe(false);
    expect(semPequenos.linhasExibicao).toEqual(["Costureira (10)", "Revisora (8)"]);
    expect(semPequenos.nomesVisiveis).toEqual(["Costureira", "Revisora"]);

    // Função única com n > 3 mantém contagem; com 1, 2 ou 3 respostas oculta nome e quantidade
    expect(suprimirSubgruposFuncoes([{ funcao: "Costureira", n: 18 }]).linhasExibicao).toEqual([
      "Costureira (18)",
    ]);
    for (const n of [1, 2, 3]) {
      const r = suprimirSubgruposFuncoes([{ funcao: "Auxiliar", n }]);
      expect(r.teveSupressao).toBe(true);
      expect(r.nomesVisiveis).toEqual([]);
      expect(r.linhasExibicao).toEqual(["Função(ões) omitida(s) por sigilo"]);
      expect(r.linhasExibicao.join("\n")).not.toMatch(new RegExp(`Auxiliar|\\(${n}\\)`));
    }

    // Duas funções suprimidas com 3 respostas cada (total reunido = 6 > 3)
    const duasPequenasComMaior = suprimirSubgruposFuncoes([
      { funcao: "Operador(a)", n: 15 },
      { funcao: "Auxiliar", n: 3 },
      { funcao: "Apoio", n: 3 },
    ]);
    expect(duasPequenasComMaior.linhasExibicao).toEqual([
      "Operador(a) (qtd. omitida por sigilo)",
      "Demais funções — omitidas por sigilo",
    ]);
    expect(duasPequenasComMaior.linhasExibicao.join("\n")).not.toMatch(/Auxiliar|Apoio|<= 3|até 3/);

    const apenasDuasPequenas = suprimirSubgruposFuncoes([
      { funcao: "Auxiliar", n: 3 },
      { funcao: "Apoio", n: 3 },
    ]);
    expect(apenasDuasPequenas.nomesVisiveis).toEqual([]);
    expect(apenasDuasPequenas.linhasExibicao).toEqual(["Função(ões) omitida(s) por sigilo"]);
    expect(apenasDuasPequenas.linhasExibicao.join("\n")).not.toMatch(/Auxiliar|Apoio|<= 3|até 3/);

    // Consolida nomes iguais antes de aplicar o limite
    const consolidado = suprimirSubgruposFuncoes([
      { funcao: "Costureira;", n: 2 },
      { funcao: "Costureira", n: 2 },
    ]);
    expect(consolidado.teveSupressao).toBe(false);
    expect(consolidado.linhasExibicao).toEqual(["Costureira (4)"]);
  });

  it("nome de função suprimida não reaparece em nenhuma seção ou campo do PDF", async () => {
    const textosPdf: string[] = [];
    const savedFiles: string[] = [];
    const origCarregar = pdfLoader.carregarJsPdf;
    const loaderSpy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: RealJsPDF, autoTable } = await origCarregar();
      class SpyJsPDF extends RealJsPDF {
        constructor(options?: ConstructorParameters<typeof RealJsPDF>[0]) {
          super(options);
          const origText = this.text.bind(this) as (...args: unknown[]) => SpyJsPDF;
          this.text = ((text: string | string[], ...rest: unknown[]) => {
            if (Array.isArray(text)) textosPdf.push(...text.map(String));
            else textosPdf.push(String(text));
            return origText(text, ...rest);
          }) as unknown as SpyJsPDF["text"];
          this.save = ((filename?: string) => {
            savedFiles.push(filename ?? "");
            return this;
          }) as unknown as SpyJsPDF["save"];
        }
      }
      return { jsPDF: SpyJsPDF as unknown as typeof RealJsPDF, autoTable };
    });

    try {
      const respostasPdf = [
        ...Array.from({ length: 15 }, (_, i) =>
          resposta(semDemandas, 2, {
            id: `op-${i}`,
            setor: "Costura",
            cargo: "OperadorPrincipal",
          }),
        ),
        ...Array.from({ length: 3 }, (_, i) =>
          resposta(semDemandas, 2, {
            id: `sig-${i}`,
            setor: "Costura",
            cargo: "FuncaoSigilosaAlfa",
          }),
        ),
        ...Array.from({ length: 3 }, (_, i) =>
          resposta(semDemandas, 2, {
            id: `uni-${i}`,
            setor: "Triagem",
            cargo: "FuncaoUnicaSigilosa",
          }),
        ),
        ...Array.from({ length: 2 }, (_, i) =>
          resposta(semDemandas, 2, {
            id: `peq-${i}`,
            setor: "Apoio",
            cargo: "FuncaoPequenaGes",
          }),
        ),
      ] as unknown as Resposta[];

      const ds = buildAepDataset({
        empresa: null,
        empresaNome: "Teste Sigilo Funções",
        setorFiltro: "",
        campanhaNome: "",
        responsavelTecnico: "",
        respostas: respostasPdf,
        gesPorSetor: {
          "|COSTURA": "01",
          "|TRIAGEM": "02",
          "|APOIO": "03",
        },
        gesCadastrados: [
          { codigoEmpresa: "", setor: "Costura", ges: "01" },
          { codigoEmpresa: "", setor: "Triagem", ges: "02" },
          { codigoEmpresa: "", setor: "Apoio", ges: "03" },
        ],
        agruparPorGes: true,
        dimensoes: semDemandas,
      });
      await gerarRelatorioAEPpdf(ds, { throwOnError: true, incluirGraficos: false });

      const conteudoCompleto = textosPdf.join("\n");
      const conteudoNormalizado = conteudoCompleto.replace(/\s+/g, " ");
      expect(conteudoCompleto).toContain("OperadorPrincipal");
      expect(conteudoCompleto).not.toContain("FuncaoSigilosaAlfa");
      expect(conteudoCompleto).not.toContain("FuncaoUnicaSigilosa");
      // GES Apoio (< 3 respostas) aparece nas tabelas (Caracterização, Subsídios PGR e Recomendações) em modo qualitativo, sem cargo individual ou contagem/escore
      expect(conteudoCompleto).not.toContain("FuncaoPequenaGes");
      expect(conteudoNormalizado).toContain("Apoio");
      expect(conteudoNormalizado).toContain("amostra reduzida: 2 resp.; interpretar com cautela");
      expect(conteudoNormalizado).toContain("Amostra reduzida: 2 resp.");
      expect(conteudoNormalizado).not.toContain("2 respostas — resultado provisório");
      expect(conteudoNormalizado).not.toContain("20 respondentes");
      expect(conteudoCompleto).not.toContain("(15)");
      expect(conteudoNormalizado).not.toContain("FuncaoSigilosaAlfa (3)");
      expect(conteudoNormalizado).not.toContain("FuncaoUnicaSigilosa (3)");
      expect(conteudoNormalizado).toContain("Demais funções — omitidas por sigilo");
      expect(conteudoNormalizado).toContain(
        "Subgrupos de funções com até 3 respostas válidas individualmente",
      );
      expect(conteudoNormalizado).toContain("Controles existentes: verificação pendente em campo.");
      expect(conteudoNormalizado).toContain("Indicador interno do questionário:");
      expect(conteudoNormalizado).toContain(
        "Avaliação ocupacional (P×S): Pendente de verificação em campo.",
      );
      expect(conteudoNormalizado).not.toContain("Data: ____");
      expect(savedFiles).toHaveLength(1);
    } finally {
      loaderSpy.mockRestore();
    }
  });

  it("separa i1 (satisfação geral) de i2/i3 e of6 (canal seguro) de of1–of5", () => {
    const dimInterface: Dimension = {
      id: "interface",
      title: "Interface trabalho-indivíduo",
      description: "",
      questions: [
        {
          id: "i1",
          text: "Quão satisfeito você está com o seu trabalho de uma forma geral?",
          scale: LIKERT_FREQ,
          reverse: true,
        },
        {
          id: "i2",
          text: "Você sente que o trabalho consome energia que faria falta para a vida pessoal?",
          scale: LIKERT_FREQ,
        },
        {
          id: "i3",
          text: "Você sente que o trabalho exige tempo que faria falta para a vida pessoal?",
          scale: LIKERT_FREQ,
        },
      ],
    };
    const dimOfensivos: Dimension = {
      id: "ofensivos",
      title: "Comportamentos ofensivos",
      description: "",
      questions: [
        { id: "of1", text: "Já sofreu humilhações no trabalho?", scale: LIKERT_FREQ },
        { id: "of2", text: "Já presenciou assédio moral?", scale: LIKERT_FREQ },
        {
          id: "of6",
          text: "A empresa possui canal seguro para relatar problemas?",
          scale: LIKERT_FREQ,
          reverse: true,
        },
      ],
    };

    // Caso 1: i1 = 1 (Muito insatisfeito -> 100% criticidade de insatisfação) mas i2/i3 mínimos (1 -> 0%)
    expect(dimensionRiskScoreOuNulo(dimInterface, { i1: 1, i2: 1, i3: 1 })).toBe(0);
    // Caso 2: of1/of2 máximos (valor 5 -> 100%) com canal seguro ótimo (of6=5 -> invertido=0%) não dilui ocorrências
    expect(dimensionRiskScoreOuNulo(dimOfensivos, { of1: 5, of2: 5, of6: 5 })).toBe(100);

    const compRuim = indicadoresComplementaresDoQuestionario(
      [dimInterface, dimOfensivos],
      [{ answers: { i1: 1, i2: 1, i3: 1, of1: 5, of2: 5, of6: 5 } }],
    );
    expect(compRuim).toHaveLength(2);
    expect(compRuim.find((c) => c.tipo === "satisfacao")).toMatchObject({
      codigo: "i1",
      percentual: 100,
    });
    expect(compRuim.find((c) => c.tipo === "satisfacao")!.titulo).toContain(
      "Insatisfação geral no trabalho",
    );
    expect(compRuim.find((c) => c.tipo === "protecao")).toMatchObject({
      codigo: "of6",
      percentual: 100,
    });

    // Caso 3: i1 = 5 (Muito satisfeito -> 0% criticidade de insatisfação)
    const compBom = indicadoresComplementaresDoQuestionario(
      [dimInterface],
      [{ answers: { i1: 5, i2: 1, i3: 1 } }],
    );
    expect(compBom.find((c) => c.tipo === "satisfacao")).toMatchObject({
      codigo: "i1",
      percentual: 0,
    });
  });

  it("empresa-stats separa criticidade (triagem) de avaliação ocupacional P×S definitiva", () => {
    expect(criticidadeFromScorePct(49).label).toBe("BAIXO");
    expect(criticidadeFromScorePct(50).label).toBe("MÉDIO");
    expect(criticidadeFromScorePct(79).label).toBe("MÉDIO");
    expect(criticidadeFromScorePct(80).label).toBe("ALTO");

    const t = triagemDaDimensao(semDemandas[0], 65);
    expect(t.label).toBe("MÉDIO");
    expect(t.probPreliminar).toBeNull();
    expect(t.sevReferencia).toBe(4);
    expect(t.avaliacaoOcupacionalConfirmada).toBe(false);
    expect(t.status).toContain("P×S pendente em campo");

    const aggs = aggregateDimensions(
      [resposta(semDemandas, 3)],
      semDemandas,
    );
    expect(aggs[0].classificacaoOcupacionalConfirmada).toBe(false);
    expect(distribCriticidade(aggs).reduce((s, x) => s + x.value, 0)).toBe(aggs.length);
  });

  it("gerarPgrPdf não gera P×S definitivo nem prazos automáticos e oculta setores < 3 por sigilo", async () => {
    const textosPdf: string[] = [];
    const origCarregar = pdfLoader.carregarJsPdf;
    const loaderSpy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: RealJsPDF, autoTable } = await origCarregar();
      class SpyJsPDF extends RealJsPDF {
        constructor(options?: ConstructorParameters<typeof RealJsPDF>[0]) {
          super(options);
          const origText = this.text.bind(this) as (...args: unknown[]) => SpyJsPDF;
          this.text = ((text: string | string[], ...rest: unknown[]) => {
            if (Array.isArray(text)) textosPdf.push(...text.map(String));
            else textosPdf.push(String(text));
            return origText(text, ...rest);
          }) as unknown as SpyJsPDF["text"];
          this.save = (() => this) as unknown as SpyJsPDF["save"];
        }
      }
      return { jsPDF: SpyJsPDF as unknown as typeof RealJsPDF, autoTable };
    });

    try {
      const respostasPgr = [
        ...Array.from({ length: 4 }, (_, i) =>
          resposta(semDemandas, 1, {
            id: `c-${i}`,
            setor: "Costura",
            cargo: "Costureira",
            versaoId: "v1",
          }),
        ),
        resposta(semDemandas, 5, {
          id: "l-1",
          setor: "Limpeza",
          cargo: "Auxiliar",
          versaoId: "v1",
        }),
      ];
      await gerarPgrPdf(
        { id: "e1", nome: "Empresa Teste", codigo: "EMP" } as never,
        respostasPgr,
        semDemandas,
        "Interno v1 (teste)",
      );
      const textoNorm = textosPdf.join(" ").replace(/\s+/g, " ");
      expect(textoNorm).toContain("Omitido por sigilo (setores < 3 respostas)");
      expect(textoNorm).toContain("Costura 4");
      // Em documento gerencial (PGR PDF), setor < 3 não é exposto nominalmente nem em escores
      expect(textoNorm).not.toContain("Limpeza");
      expect(textoNorm).not.toContain("Total de respondentes: 5");
      expect(textoNorm).toContain("avaliação qualitativa em campo");
      // Sem P×S definitivo nem prazos automáticos de 30/90/180/1 ano
      expect(textoNorm).toContain("P e S a definir em campo (ref. met.: S4 — não atribuído)");
      expect(textoNorm).toContain("Pendente de avaliação em campo");
      expect(textoNorm).toContain("Definir no PGR após avaliação em campo");
      expect(textoNorm).not.toMatch(/\b(TOLERÁVEL|MODERADO|SUBSTANCIAL|INTOLERÁVEL)\b/);
      expect(textoNorm).not.toMatch(/até (30|90|180) dias|até 1 ano/i);
    } finally {
      loaderSpy.mockRestore();
    }
  });

  it("isPerfilTecnicoSst exige papel explícito (menor privilégio — sem liberação automática a consultor)", () => {
    expect(isPerfilTecnicoSst(["admin"])).toBe(true);
    expect(isPerfilTecnicoSst(["tecnico"])).toBe(true);
    expect(isPerfilTecnicoSst(["tecnico", "visualizador"])).toBe(true);
    // Sem papel explícito admin/tecnico, nenhum perfil gerencial ou consultor acessa nomes < 3
    expect(isPerfilTecnicoSst([])).toBe(false);
    expect(isPerfilTecnicoSst(["consultor"])).toBe(false);
    expect(isPerfilTecnicoSst(["visualizador"])).toBe(false);
    expect(isPerfilTecnicoSst(["empresa"])).toBe(false);
  });

  it("montarResumoGerencialEmpresa não entrega linhas individuais, cargos nem setores < 3 ao perfil gerencial", async () => {
    const semDemandasComVersao = semDemandas;
    const respostasMgh = [
      ...Array.from({ length: 18 }, (_, i) =>
        resposta(semDemandasComVersao, 1, {
          id: `cost-${i}`,
          setor: "Costura",
          cargo: "Costureira",
          versaoId: "11111111-1111-1111-1111-111111111111",
          criadoEm: "2026-12-08T12:00:00Z",
        }),
      ),
      resposta(semDemandasComVersao, 5, {
        id: "limp-1",
        setor: "Limpeza",
        cargo: "Auxiliar de Serviços Gerais",
        versaoId: "11111111-1111-1111-1111-111111111111",
        criadoEm: "2026-12-08T13:00:00Z",
      }),
      resposta(semDemandasComVersao, 3, {
        id: "sep-1",
        setor: "Separação",
        cargo: "ConferenteUnico",
        versaoId: "11111111-1111-1111-1111-111111111111",
        criadoEm: "2026-12-08T14:00:00Z",
      }),
      resposta(semDemandasComVersao, 2, {
        id: "loja-1",
        setor: "Loja",
        cargo: "AtendenteUnica",
        versaoId: "11111111-1111-1111-1111-111111111111",
        criadoEm: "2026-12-09T10:00:00Z",
      }),
      resposta(semDemandasComVersao, 1, {
        id: "adm-1",
        setor: "Administrativo",
        cargo: "AuxiliarAdmUnico",
        versaoId: "11111111-1111-1111-1111-111111111111",
        criadoEm: "2026-12-09T11:00:00Z",
      }),
    ];

    const resumo = montarResumoGerencialEmpresa({
      empresa: {
        id: "22222222-2222-2222-2222-222222222222",
        codigo: "MGH",
        nome: "M G HOLANDA",
      },
      todasRespostas: respostasMgh,
      dimensoesDaVersao: semDemandasComVersao,
      versoesCatalogo: [
        { id: "11111111-1111-1111-1111-111111111111", nome: "Interno v1", codigo: "interno-v1" },
      ],
    });

    const json = JSON.stringify(resumo);
    // Nenhum setor < 3, nenhum cargo individual e nenhuma resposta individual chega ao payload
    for (const proibido of [
      "Limpeza",
      "Separação",
      "Loja",
      "Administrativo",
      "Auxiliar de Serviços Gerais",
      "ConferenteUnico",
      "AtendenteUnica",
      "AuxiliarAdmUnico",
      "Costureira",
      "answers",
      "cost-0",
      "limp-1",
    ]) {
      expect(json).not.toContain(proibido);
    }

    // Total 22 é suprimido para impedir subtração (22 - 18 = 4)
    expect(resumo.totalRespondentes).toBeNull();
    expect(resumo.contagem).toBeNull();
    expect(resumo.ocultarTotalRespondentes).toBe(true);
    expect(resumo.temSetorSigilo).toBe(true);
    expect(resumo.escopoGeralRestritoASetoresColetivos).toBe(true);
    expect(resumo.setoresAvaliadosCount).toBe(1);
    expect(resumo.setoresColetivos).toHaveLength(1);
    expect(resumo.setoresColetivos[0].setor).toBe("Costura");
    expect(resumo.setoresColetivos[0].n).toBe(18);
    expect(resumo.aggGeral.every((a) => a.n === 18)).toBe(true);
    expect(resumo.aggGeral.every((a) => a.classificacaoOcupacionalConfirmada === false)).toBe(true);

    // Anti-inferência estatística (não-interferência): mudar respostas dos setores < 3
    // de 1 (0%) para 5 (100%) não altera nem 1 bit do payload retornado ao perfil gerencial.
    const respostasOutroExtremo = respostasMgh.map((r) =>
      r.setor === "Costura"
        ? r
        : resposta(semDemandasComVersao, 1, {
            id: r.id,
            setor: r.setor,
            cargo: r.cargo,
            versaoId: r.versaoId,
            criadoEm: r.criadoEm,
          }),
    );
    const resumoExtremo1 = montarResumoGerencialEmpresa({
      empresa: {
        id: "22222222-2222-2222-2222-222222222222",
        codigo: "MGH",
        nome: "M G HOLANDA",
      },
      todasRespostas: respostasOutroExtremo,
      dimensoesDaVersao: semDemandasComVersao,
      versoesCatalogo: [
        { id: "11111111-1111-1111-1111-111111111111", nome: "Interno v1", codigo: "interno-v1" },
      ],
    });
    expect(JSON.stringify(resumo)).toBe(JSON.stringify(resumoExtremo1));

    // O PGR PDF gerencial gera a partir do resumo agregado sem depender de Resposta[]
    const textosPdf: string[] = [];
    const origCarregar = pdfLoader.carregarJsPdf;
    const loaderSpy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: RealJsPDF, autoTable } = await origCarregar();
      class SpyJsPDF extends RealJsPDF {
        constructor(options?: ConstructorParameters<typeof RealJsPDF>[0]) {
          super(options);
          const origText = this.text.bind(this) as (...args: unknown[]) => SpyJsPDF;
          this.text = ((text: string | string[], ...rest: unknown[]) => {
            if (Array.isArray(text)) textosPdf.push(...text.map(String));
            else textosPdf.push(String(text));
            return origText(text, ...rest);
          }) as unknown as SpyJsPDF["text"];
          this.save = (() => this) as unknown as SpyJsPDF["save"];
        }
      }
      return { jsPDF: SpyJsPDF as unknown as typeof RealJsPDF, autoTable };
    });
    try {
      await gerarPgrPdfGerencial(resumo);
      const txt = textosPdf.join(" ").replace(/\s+/g, " ");
      expect(txt).toContain("Costura 18");
      expect(txt).toContain("P e S a definir em campo (ref. met.: S4 — não atribuído)");
      expect(txt).not.toContain("Limpeza");
      expect(txt).not.toMatch(/\b(TOLERÁVEL|MODERADO|SUBSTANCIAL|INTOLERÁVEL)\b/);
      expect(txt).not.toMatch(/até (30|90|180) dias|até 1 ano/i);
    } finally {
      loaderSpy.mockRestore();
    }
  });

  it("autorizarConsultaEmpresa bloqueia IDOR e acesso irrestrito de papel tecnico", () => {
    // Empresa A tenta trocar requestedEmpresaId para Empresa B -> bloqueado (403)
    expect(
      autorizarConsultaEmpresa({
        roles: ["empresa"],
        userId: "u1",
        profileEmpresaId: "emp-a",
        requestedEmpresaId: "emp-b",
        targetEmpresaId: "emp-b",
        empresaOwnerUserId: "other",
      }),
    ).toMatchObject({ ok: false, status: 403 });

    // Papel `tecnico` sem propriedade nem vínculo na empresa B -> bloqueado (403)
    expect(
      autorizarConsultaEmpresa({
        roles: ["tecnico"],
        userId: "u-tec",
        profileEmpresaId: null,
        requestedEmpresaId: "emp-b",
        targetEmpresaId: "emp-b",
        empresaOwnerUserId: "u-outro",
      }),
    ).toMatchObject({ ok: false, status: 403 });

    // Papel `tecnico` proprietário da empresa A -> permitido
    expect(
      autorizarConsultaEmpresa({
        roles: ["tecnico"],
        userId: "u-tec",
        profileEmpresaId: null,
        requestedEmpresaId: "emp-a",
        targetEmpresaId: "emp-a",
        empresaOwnerUserId: "u-tec",
      }),
    ).toEqual({ ok: true });

    // Papel `admin` -> permitido
    expect(
      autorizarConsultaEmpresa({
        roles: ["admin"],
        userId: "u-adm",
        profileEmpresaId: null,
        requestedEmpresaId: "emp-b",
        targetEmpresaId: "emp-b",
        empresaOwnerUserId: "u-outro",
      }),
    ).toEqual({ ok: true });
  });

  it("montarPayloadPainelAdmin impede visualizador e consultor sem papel técnico de receber respostas individuais ou setores < 3", () => {
    const empProp = {
      id: "emp-1",
      codigo: "MGH",
      nome: "M G HOLANDA",
      criadoEm: "2026-12-01T00:00:00Z",
      owner_user_id: "user-consultor",
    };
    const empOutra = {
      id: "emp-2",
      codigo: "OUTRA",
      nome: "Outra Empresa",
      criadoEm: "2026-12-01T00:00:00Z",
      owner_user_id: "user-terceiro",
    };
    const versaoId = "11111111-1111-1111-1111-111111111111";
    const resps = [
      ...Array.from({ length: 4 }, (_, i) =>
        resposta(semDemandas, 1, {
          id: `c-${i}`,
          empresaId: "emp-1",
          codigoEmpresa: "MGH",
          setor: "Costura",
          cargo: "Costureira",
          versaoId,
        }),
      ),
      resposta(semDemandas, 5, {
        id: "l-1",
        empresaId: "emp-1",
        codigoEmpresa: "MGH",
        setor: "LimpezaSigilosa",
        cargo: "AuxiliarUnico",
        versaoId,
      }),
      resposta(semDemandas, 5, {
        id: "o-1",
        empresaId: "emp-2",
        codigoEmpresa: "OUTRA",
        setor: "DiretoriaOutra",
        cargo: "DiretorOutra",
        versaoId,
      }),
    ];
    const dimsMap = new Map([[versaoId, semDemandas]]);
    const versoes = [{ id: versaoId, nome: "Interno v1", codigo: "interno-v1" }];

    // 1. Consultor SEM papel técnico (`tecnico`/`admin`): recebe apenas empresa própria e respostas = []
    const payloadConsultorSemTecnico = montarPayloadPainelAdmin({
      userId: "user-consultor",
      roles: ["consultor"],
      profileEmpresaId: null,
      empresas: [empProp, empOutra],
      campanhas: [],
      respostas: resps,
      dimensoesPorVersao: dimsMap,
      versoesCatalogo: versoes,
    });
    expect(payloadConsultorSemTecnico.modo).toBe("agregado_gerencial");
    expect(payloadConsultorSemTecnico.podeVerQualitativoSst).toBe(false);
    expect(payloadConsultorSemTecnico.ehAdmin).toBe(false);
    expect(payloadConsultorSemTecnico.respostas).toEqual([]);
    expect(payloadConsultorSemTecnico.empresas.map((e) => e.id)).toEqual(["emp-1"]);
    const jsonConsultor = JSON.stringify(payloadConsultorSemTecnico);
    expect(jsonConsultor).not.toContain("LimpezaSigilosa");
    expect(jsonConsultor).not.toContain("AuxiliarUnico");
    expect(jsonConsultor).not.toContain("DiretoriaOutra");
    expect(jsonConsultor).not.toContain("answers");

    // 2. Visualizador vinculado: também recebe respostas = [] e zero setores < 3
    const payloadVisualizador = montarPayloadPainelAdmin({
      userId: "user-vis",
      roles: ["visualizador"],
      profileEmpresaId: "emp-1",
      empresas: [empProp, empOutra],
      campanhas: [],
      respostas: resps,
      dimensoesPorVersao: dimsMap,
      versoesCatalogo: versoes,
    });
    expect(payloadVisualizador.modo).toBe("agregado_gerencial");
    expect(payloadVisualizador.respostas).toEqual([]);
    expect(JSON.stringify(payloadVisualizador)).not.toContain("LimpezaSigilosa");

    // 3. Técnico proprietário: recebe modo técnico APENAS da empresa própria (não da `emp-2`)
    const payloadTecnico = montarPayloadPainelAdmin({
      userId: "user-consultor",
      roles: ["tecnico"],
      profileEmpresaId: null,
      empresas: [empProp, empOutra],
      campanhas: [],
      respostas: resps,
      dimensoesPorVersao: dimsMap,
      versoesCatalogo: versoes,
    });
    expect(payloadTecnico.modo).toBe("tecnico");
    expect(payloadTecnico.podeVerQualitativoSst).toBe(true);
    expect(payloadTecnico.ehAdmin).toBe(false);
    expect(payloadTecnico.respostas.every((r) => r.empresaId === "emp-1")).toBe(true);
    expect(JSON.stringify(payloadTecnico)).not.toContain("DiretoriaOutra");

    // 4. Administrador recebe ehAdmin = true e autorização excepcional somente com motivo e sem setor
    const payloadAdmin = montarPayloadPainelAdmin({
      userId: "user-admin",
      roles: ["admin"],
      profileEmpresaId: null,
      empresas: [empProp, empOutra],
      campanhas: [],
      respostas: resps,
      dimensoesPorVersao: dimsMap,
      versoesCatalogo: versoes,
    });
    expect(payloadAdmin.ehAdmin).toBe(true);
  });

  it("exclusão excepcional é restrita a admin, sem setor preenchido e com motivo auditável", () => {
    expect(
      autorizarExclusaoRespostaExcepcional({
        roles: ["tecnico"],
        setorAtual: "",
        motivo: "Teste realizado em homologação",
      }),
    ).toMatchObject({ ok: false, status: 403 });

    expect(
      autorizarExclusaoRespostaExcepcional({
        roles: ["consultor"],
        setorAtual: "",
        motivo: "Teste realizado em homologação",
      }),
    ).toMatchObject({ ok: false, status: 403 });

    expect(
      autorizarExclusaoRespostaExcepcional({
        roles: ["visualizador"],
        setorAtual: "",
        motivo: "Teste realizado em homologação",
      }),
    ).toMatchObject({ ok: false, status: 403 });

    expect(
      autorizarExclusaoRespostaExcepcional({
        roles: ["admin"],
        setorAtual: "Costura",
        motivo: "Tentativa em resposta categorizada",
      }),
    ).toMatchObject({ ok: false, status: 403 });

    expect(
      autorizarExclusaoRespostaExcepcional({
        roles: ["admin"],
        setorAtual: "",
        motivo: "curto",
      }),
    ).toMatchObject({ ok: false, status: 400 });

    expect(
      autorizarExclusaoRespostaExcepcional({
        roles: ["admin"],
        setorAtual: "   ",
        motivo: "Registro duplicado durante teste controlado de formulário.",
      }),
    ).toEqual({
      ok: true,
      motivoSanitizado: "Registro duplicado durante teste controlado de formulário.",
    });
  });

  it("Etapa 1 e 2: 85% sem avaliação em campo mantém IMP/P×S pendentes e GES >= 3 inclui todos fatores mapeados no Inventário e Plano", async () => {
    const textosPdf: string[] = [];
    const origCarregar = pdfLoader.carregarJsPdf;
    const loaderSpy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: RealJsPDF, autoTable } = await origCarregar();
      class SpyJsPDF extends RealJsPDF {
        constructor(options?: ConstructorParameters<typeof RealJsPDF>[0]) {
          super(options);
          const origText = this.text.bind(this) as (...args: unknown[]) => SpyJsPDF;
          this.text = ((text: string | string[], ...rest: unknown[]) => {
            if (Array.isArray(text)) textosPdf.push(...text.map(String));
            else textosPdf.push(String(text));
            return origText(text, ...rest);
          }) as unknown as SpyJsPDF["text"];
          this.save = (() => this) as unknown as SpyJsPDF["save"];
        }
      }
      return { jsPDF: SpyJsPDF as unknown as typeof RealJsPDF, autoTable };
    });

    try {
      const respostasMulti = Array.from({ length: 4 }, (_, idx) => {
        const answers: Record<string, number> = {};
        for (const d of semDemandas) {
          for (const q of d.questions) {
            // Organização (85%+ via valor 5), Relações (75% via valor 4), Ofensivos (50% via valor 3), Interface (25% via valor 2), Saúde (100% via valor 5)
            const riscoAlvo =
              d.id === "organizacao" || d.id === "saude"
                ? 5
                : d.id === "relacoes"
                  ? 4
                  : d.id === "ofensivos"
                    ? 3
                    : 2;
            answers[q.id] = q.reverse ? 6 - riscoAlvo : riscoAlvo;
          }
        }
        return {
          id: `multi-${idx}`,
          setor: "Costura",
          cargo: "Costureira",
          answers,
        } as unknown as Resposta;
      });

      const ds = buildAepDataset({
        empresa: null,
        empresaNome: "Empresa Multi Fatores",
        setorFiltro: "",
        campanhaNome: "",
        responsavelTecnico: "",
        respostas: respostasMulti,
        gesPorSetor: { "|COSTURA": "01" },
        gesCadastrados: [{ codigoEmpresa: "", setor: "Costura", ges: "01" }],
        agruparPorGes: true,
        dimensoes: semDemandas,
      });

      const org = ds.fatoresGerais.find((f) => f.dim.id === "organizacao")!;
      expect(org.scorePct).toBe(100);
      expect(org.prob).toBeNull();
      expect(org.classifPsico).toBe("Alto");
      expect(org.avaliacaoOcupacionalConfirmada).toBe(false);
      expect(org.riscoConfirmado).toBeNull();
      expect(ds.imp).toMatchObject({ score: null, nivel: "Avaliação pendente" });
      expect(Object.values(ds.contagemNiveis).every((v) => v === 0)).toBe(true);

      await gerarRelatorioAEPpdf(ds, { throwOnError: true, incluirGraficos: false });
      const pdfTexto = textosPdf.join("\n").replace(/\s+/g, " ");

      // Todos os fatores mapeados do GES >= 3 aparecem no Inventário e no Plano
      expect(pdfTexto).toContain("Baixo controle no trabalho/Falta de autonomia");
      expect(pdfTexto).toContain("Más relacionamentos no local de trabalho");
      expect(pdfTexto).toContain("Assédio de qualquer natureza no trabalho");
      expect(pdfTexto).toContain("Excesso de demandas no trabalho (sobrecarga)");
      // Trabalhadores cadastrados não é preenchido com quantidade de respondentes (4)
      expect(pdfTexto).toContain("Não inform.");
      // Escala de Probabilidade não converte percentuais em P1..P5
      expect(pdfTexto).not.toContain("Triagem inicial (questionário)");
      // A partir das seções 09 e 10 não existem rótulos definitivos P×S nem prazos/prioridades automáticos
      const posInv = pdfTexto.lastIndexOf(
        "ETAPA 2 E 3 — IDENTIFICAÇÃO DE PERIGOS E AVALIAÇÃO OCUPACIONAL",
      );
      expect(posInv).toBeGreaterThan(-1);
      const trechoInvEPlano = pdfTexto.slice(posInv);
      expect(trechoInvEPlano).not.toMatch(/\b(INTOLERÁVEL|TOLERÁVEL|SUBSTANCIAL|MODERADO)\b/);
      expect(trechoInvEPlano).toContain("Pendente de avaliação ocupacional");
      expect(trechoInvEPlano).toContain("Definir após avaliação em campo");
      expect(pdfTexto).not.toContain("1ª — Imediata");
      expect(pdfTexto).not.toContain("Imediato (até 30 dias)");
      // Saúde e bem-estar não gera ação nem entra como perigo do inventário
      expect(pdfTexto).not.toContain("Investigar em campo a origem do desgaste");
    } finally {
      loaderSpy.mockRestore();
    }
  });

  it("evita duplicidade de perigo no mesmo GES, separa trabalhadores de respondentes e só calcula P×S quando avaliado em campo", async () => {
    const textosPdf: string[] = [];
    const origCarregar = pdfLoader.carregarJsPdf;
    const loaderSpy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: RealJsPDF, autoTable } = await origCarregar();
      class SpyJsPDF extends RealJsPDF {
        constructor(options?: ConstructorParameters<typeof RealJsPDF>[0]) {
          super(options);
          const origText = this.text.bind(this) as (...args: unknown[]) => SpyJsPDF;
          this.text = ((text: string | string[], ...rest: unknown[]) => {
            if (Array.isArray(text)) textosPdf.push(...text.map(String));
            else textosPdf.push(String(text));
            return origText(text, ...rest);
          }) as unknown as SpyJsPDF["text"];
          this.save = (() => this) as unknown as SpyJsPDF["save"];
        }
      }
      return { jsPDF: SpyJsPDF as unknown as typeof RealJsPDF, autoTable };
    });

    try {
      const dimDemandas = DIMENSIONS.find((d) => d.id === "demandas")!;
      // Simula duas dimensões que mapeiam para o mesmo perigo MTE no mesmo GES
      const dimInterfaceDuplicada: Dimension = {
        ...DIMENSIONS.find((d) => d.id === "interface")!,
        id: "interface_extra",
        title: "Interface complementar",
        questions: [
          {
            id: "ix1",
            text: "Você sente que o trabalho consome energia que faria falta para a vida pessoal?",
            scale: LIKERT_FREQ,
          },
        ],
      };
      const dimsDup = [dimDemandas, dimInterfaceDuplicada];
      const respostasDup = Array.from({ length: 5 }, (_, idx) => {
        const answers: Record<string, number> = { ix1: 4 };
        for (const q of dimDemandas.questions) answers[q.id] = q.reverse ? 1 : 5;
        return {
          id: `dup-${idx}`,
          setor: "Expedicao",
          cargo: "Auxiliar",
          answers,
        } as unknown as Resposta;
      });

      const ds = buildAepDataset({
        empresa: null,
        empresaNome: "Empresa Deduplicada",
        setorFiltro: "",
        campanhaNome: "",
        responsavelTecnico: "",
        respostas: respostasDup,
        gesPorSetor: { "|EXPEDICAO": "01" },
        gesCadastrados: [{ codigoEmpresa: "", setor: "Expedicao", ges: "01" }],
        trabalhadoresPorGes: { "GES 01": 20 },
        avaliacoesOcupacionais: {
          "GES 01|demandas": { prob: 4, sev: 4 },
        },
        agruparPorGes: true,
        dimensoes: dimsDup,
      });

      expect(ds.setores[0].trabalhadoresCadastrados).toBe(20);
      expect(ds.setores[0].n).toBe(5);
      const demandaFator = ds.setores[0].fatores.find((f) => f.dim.id === "demandas")!;
      expect(demandaFator.avaliacaoOcupacionalConfirmada).toBe(true);
      expect(demandaFator.riscoConfirmado).toMatchObject({ valor: 16, nivel5: "INTOLERÁVEL" });

      await gerarRelatorioAEPpdf(ds, { throwOnError: true, incluirGraficos: false });
      const pdfTexto = textosPdf.join("\n").replace(/\s+/g, " ");
      const posInv = pdfTexto.lastIndexOf(
        "ETAPA 2 E 3 — IDENTIFICAÇÃO DE PERIGOS E AVALIAÇÃO OCUPACIONAL",
      );
      const trechoInv = pdfTexto.slice(posInv);

      // Trabalhadores cadastrados (20) e participação (25%) aparecem separados dos 5 respondentes
      expect(pdfTexto).toContain("25%");
      // O perigo "Excesso de demandas no trabalho (sobrecarga)" não deve duplicar na seção 09 dentro do mesmo GES
      const ocorrenciasPerigo = trechoInv.match(/Excesso de demandas no trabalho \(sobrecarga\)/g) ?? [];
      // 1 vez na Seção 09 (Inventário) + 1 vez na Seção 10 (Plano) + 1 vez no Anexo I + 1 vez no Anexo II = exatamente 4 ocorrências (sem linha duplicada na Seção 09)
      expect(ocorrenciasPerigo.length).toBeLessThanOrEqual(4);
      // Avaliação confirmada em campo aparece na seção 09
      expect(trechoInv).toContain("P4 × S4 = 16 (INTOLERÁVEL)");
    } finally {
      loaderSpy.mockRestore();
    }
  });

  it("Pergunta 11 MTE (maio/2026): não bloqueia classificação por n < 3, sinaliza GES 1–2 trab., adverte baixa participação e separa 3 etapas no PDF", async () => {
    const textosPdf: string[] = [];
    const origCarregar = pdfLoader.carregarJsPdf;
    const loaderSpy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: RealJsPDF, autoTable } = await origCarregar();
      class SpyJsPDF extends RealJsPDF {
        constructor(options?: ConstructorParameters<typeof RealJsPDF>[0]) {
          super(options);
          const origText = this.text.bind(this) as (...args: unknown[]) => SpyJsPDF;
          this.text = ((text: string | string[], ...rest: unknown[]) => {
            if (Array.isArray(text)) textosPdf.push(...text.map(String));
            else textosPdf.push(String(text));
            return origText(text, ...rest);
          }) as unknown as SpyJsPDF["text"];
          this.save = (() => this) as unknown as SpyJsPDF["save"];
        }
      }
      return { jsPDF: SpyJsPDF as unknown as typeof RealJsPDF, autoTable };
    });

    try {
      const respostasMtes = [
        // GES 01 — Limpeza: apenas 1 trabalhador e 1 resposta, com evidência técnica direta em campo
        resposta(semDemandas, 4, {
          id: "mte-1",
          setor: "Limpeza",
          cargo: "AuxiliarUnico",
        }),
        // GES 02 — Portaria: 2 trabalhadores e 1 resposta, SEM evidência suficiente em campo
        resposta(semDemandas, 3, {
          id: "mte-2",
          setor: "Portaria",
          cargo: "Porteiro",
        }),
        // GES 03 — Operação: 20 trabalhadores cadastrados e apenas 4 respostas (20% = baixa participação)
        ...Array.from({ length: 4 }, (_, i) =>
          resposta(semDemandas, 2, {
            id: `op-mte-${i}`,
            setor: "Operacao",
            cargo: "Operador",
          }),
        ),
      ];

      const ds = buildAepDataset({
        empresa: null,
        empresaNome: "Empresa Pergunta 11",
        setorFiltro: "",
        campanhaNome: "",
        responsavelTecnico: "",
        respostas: respostasMtes,
        gesPorSetor: {
          "|LIMPEZA": "01",
          "|PORTARIA": "02",
          "|OPERACAO": "03",
        },
        gesCadastrados: [
          { codigoEmpresa: "", setor: "Limpeza", ges: "01" },
          { codigoEmpresa: "", setor: "Portaria", ges: "02" },
          { codigoEmpresa: "", setor: "Operacao", ges: "03" },
        ],
        trabalhadoresPorGes: {
          "GES 01": 1,
          "GES 02": 2,
          "GES 03": 20,
        },
        evidenciasCampoPorGes: {
          "GES 01": [
            {
              perigo: "Excesso de demandas no trabalho (sobrecarga)",
              agente: "Acúmulo de áreas sem substituição de folguista",
              consequencia: "Transtorno mental; DORT",
              evidencias: ["Observação direta da atividade", "Diálogo com o trabalhador"],
              controles: "Sem rodízio ou cobertura formalizada",
              prob: 4,
              sev: 4,
              justificativa: "Exposição contínua observada na rotina sem controle eficaz",
            },
          ],
        },
        agruparPorGes: true,
        dimensoes: semDemandas,
      });

      const ges1 = ds.setores.find((s) => s.ges === "01")!;
      const ges2 = ds.setores.find((s) => s.ges === "02")!;
      const ges3 = ds.setores.find((s) => s.ges === "03")!;

      expect(ges1.microEfetivo).toBe(true);
      expect(ges1.trabalhadoresCadastrados).toBe(1);
      expect(ges2.microEfetivo).toBe(true);
      expect(ges3.participacaoPct).toBe(20);
      expect(ges3.baixaParticipacao).toBe(true);
      // n < 3 não bloqueou a contagem de risco fundamentado em campo para o GES 01
      expect(ds.contagemNiveis.Crítico).toBe(1);

      await gerarRelatorioAEPpdf(ds, { throwOnError: true, incluirGraficos: false });
      const pdfTexto = textosPdf.join("\n").replace(/\s+/g, " ");

      // Confidencialidade mantida para cargos e escores do questionário < 3
      expect(pdfTexto).not.toContain("AuxiliarUnico");
      expect(pdfTexto).not.toContain("Porteiro");
      // Risco fundamentado por observação/diálogo no GES 01 (1 trabalhador) entra no Inventário com P×S
      expect(pdfTexto).toContain("Observação direta da atividade");
      expect(pdfTexto).toContain("P4 × S4 = 16 (INTOLERÁVEL)");
      // GES 02 (1 resposta sem evidência de campo) apresenta resultado calculado com ressalva de amostra reduzida e P×S pendente
      expect(pdfTexto).toContain("Amostra reduzida: 1 resp.");
      expect(pdfTexto).toContain("Avaliação ocupacional (P×S): Pendente de verificação em campo.");
      // Advertência de baixa participação para GES 03 (20%) identificada como parâmetro metodológico interno (não MTE)
      expect(pdfTexto).toContain(
        "Advertência metodológica interna — baixa participação no questionário (< 50%, parâmetro interno do método, não exigido pelo MTE)",
      );
      expect(pdfTexto).toContain("20% (baixa)");
      // Etapas distintas explícitas no PDF
      expect(pdfTexto).toContain("ETAPA 1 — RESULTADOS DO QUESTIONÁRIO PSICOSSOCIAL");
      expect(pdfTexto).toContain("ETAPA 2 E 3 — IDENTIFICAÇÃO DE PERIGOS E AVALIAÇÃO OCUPACIONAL");
    } finally {
      loaderSpy.mockRestore();
    }
  });

  it("auditoria final: 0 respostas não significa ausência de perigo e evidências diretas entram no inventário e no plano com medidas coerentes", async () => {
    const textosPdf: string[] = [];
    const origCarregar = pdfLoader.carregarJsPdf;
    const loaderSpy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: RealJsPDF, autoTable } = await origCarregar();
      class SpyJsPDF extends RealJsPDF {
        constructor(options?: ConstructorParameters<typeof RealJsPDF>[0]) {
          super(options);
          const origText = this.text.bind(this) as (...args: unknown[]) => SpyJsPDF;
          this.text = ((text: string | string[], ...rest: unknown[]) => {
            if (Array.isArray(text)) textosPdf.push(...text.map(String));
            else textosPdf.push(String(text));
            return origText(text, ...rest);
          }) as unknown as SpyJsPDF["text"];
          this.save = (() => this) as unknown as SpyJsPDF["save"];
        }
      }
      return { jsPDF: SpyJsPDF as unknown as typeof RealJsPDF, autoTable };
    });

    try {
      const ds = buildAepDataset({
        empresa: null,
        empresaNome: "Empresa Zero Respostas Com Evidencia",
        setorFiltro: "",
        campanhaNome: "",
        responsavelTecnico: "",
        respostas: Array.from({ length: 4 }, (_, i) =>
          resposta(semDemandas, 2, { id: `op-${i}`, setor: "Costura", cargo: "Operador" }),
        ),
        gesPorSetor: {
          "|COSTURA": "01",
          "|MANUTENCAO": "02",
        },
        gesCadastrados: [
          { codigoEmpresa: "", setor: "Costura", ges: "01" },
          { codigoEmpresa: "", setor: "Manutencao", ges: "02" },
        ],
        trabalhadoresPorGes: {
          "GES 01": 20, // 4/20 = 20% baixa participação no questionário
          "GES 02": 2, // 0 respostas no questionário, 2 trabalhadores
        },
        evidenciasCampoPorGes: {
          "GES 02": [
            {
              perigo: "Excesso de demandas no trabalho (sobrecarga)",
              agente: "Atendimento simultâneo a chamados emergenciais observado em campo",
              consequencia: "Transtorno mental; DORT",
              evidencias: ["Observação da atividade", "Entrevista com trabalhadores"],
              controles: "Sem controle formal de escalonamento",
              prob: 5,
              sev: 4,
              justificativa: "Sobrecarga crítica evidenciada na rotina diária em campo",
            },
          ],
        },
        agruparPorGes: true,
        dimensoes: semDemandas,
      });

      const ges2 = ds.setores.find((s) => s.ges === "02")!;
      expect(ges2).toBeDefined();
      expect(ges2.n).toBe(0);
      expect(ds.contagemNiveis.Crítico).toBe(1);

      await gerarRelatorioAEPpdf(ds, { throwOnError: true, incluirGraficos: false });
      const pdfTexto = textosPdf.join("\n").replace(/\s+/g, " ");

      // GES 02 com 0 respostas no questionário entra no Inventário por evidência de campo
      expect(pdfTexto).toContain("Sem respostas no questionário (0)");
      expect(pdfTexto).toContain("Observação da atividade; Entrevista com trabalhadores");
      expect(pdfTexto).toContain("P5 × S4 = 20 (INTOLERÁVEL)");
      // Medida do plano corresponde ao perigo de sobrecarga ("demandas"), não de "organizacao"
      expect(pdfTexto).toContain("Intervenção imediata na carga");
      expect(pdfTexto).toContain("Canal confidencial de acolhimento");
    } finally {
      loaderSpy.mockRestore();
    }
  });
});
