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
import { gerarPgrPdf } from "@/lib/pgr-pdf";
import { ESCALA_SEVERIDADE, SEVERIDADE_DIM, faixaPxS } from "@/lib/risco-matriz";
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
    expect(org.risco.valor).toBe(itf.risco.valor);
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
      // GES Apoio (< 3 respostas) aparece somente em nota qualitativa, sem cargo individual ou contagem/escore
      expect(conteudoCompleto).not.toContain("FuncaoPequenaGes");
      expect(conteudoNormalizado).toContain("Apoio");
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
      expect(conteudoNormalizado).toContain("Faixa preliminar correspondente:");
      expect(conteudoNormalizado).toContain(
        "Probabilidade e severidade ocupacionais ainda não definidas.",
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

    // Caso 1: i1 ruim (valor 1 -> invertido = 100%) mas i2/i3 mínimos (valor 1 -> 0%) -> Interface principal = 0%
    expect(dimensionRiskScoreOuNulo(dimInterface, { i1: 1, i2: 1, i3: 1 })).toBe(0);
    // Caso 2: of1/of2 máximos (valor 5 -> 100%) com canal seguro ótimo (of6=5 -> invertido=0%) não dilui ocorrências
    expect(dimensionRiskScoreOuNulo(dimOfensivos, { of1: 5, of2: 5, of6: 5 })).toBe(100);

    const comp = indicadoresComplementaresDoQuestionario(
      [dimInterface, dimOfensivos],
      [
        {
          answers: { i1: 1, i2: 1, i3: 1, of1: 5, of2: 5, of6: 5 },
        },
      ],
    );
    expect(comp).toHaveLength(2);
    expect(comp.find((c) => c.tipo === "satisfacao")).toMatchObject({
      codigo: "i1",
      percentual: 100,
    });
    expect(comp.find((c) => c.tipo === "protecao")).toMatchObject({
      codigo: "of6",
      percentual: 100,
    });
  });

  it("gerarPgrPdf omite escores quantitativos de setores < 3 e total exato quando há mistura", async () => {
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
      expect(textoNorm).toContain("Limpeza");
      expect(textoNorm).toContain("avaliação qualitativa");
      // Limpeza teve score máximo (5 -> 100%); não deve aparecer 100% na tabela de setores
      expect(textoNorm).not.toContain("Limpeza 1 100%");
      expect(textoNorm).not.toContain("Total de respondentes: 5");
    } finally {
      loaderSpy.mockRestore();
    }
  });
});
