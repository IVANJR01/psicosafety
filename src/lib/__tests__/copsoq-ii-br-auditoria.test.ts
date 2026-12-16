import { describe, expect, it } from "vitest";
import {
  apurarColetivoCopsoqIIBrPorGes,
  avaliarOcorrenciaOfensivoCopsoqIIBr,
  chaveFontesOfensivo,
  classificarSomaDimensaoCopsoqIIBr,
  COPSOQ_II_BR_DIMENSOES,
  COPSOQ_II_BR_DIMENSOES_POR_DOMINIO,
  COPSOQ_II_BR_DOMINIOS,
  COPSOQ_II_BR_IMPLEMENTACAO_CONCLUIDA,
  COPSOQ_II_BR_ITENS,
  DIMENSIONS,
  dimensoesDaVersao,
  ehDimensaoPersonalidadeComplementar,
  ehItemCanalProtecao,
  ESCALAS_QUADRO3,
  FONTES_EXPOSICAO_OFENSIVOS,
  ITEM_COPSOQ_BY_CODIGO,
  LICENCA_ATRIBUICAO_COPSOQ_II_BR,
  LIMITES_TABELA1_CONFERIDOS_COPSOQ_II_BR,
  OPCOES_OFENSIVOS_QUADRO3,
  perguntasIndicadorPrincipal,
  pontuarDimensaoCopsoqOficial,
  pontuarDimensaoIndividualCopsoqIIBr,
  VERSAO_COPSOQ_II_BR_CODIGO,
  type CategoriaCopsoqIIBr,
  type DimensaoCopsoqIIBrId,
} from "@/lib/copsoq";
import {
  CONFERENCIA_ITENS_COPSOQ_II_BR,
  REFERENCIA_OFICIAL_COPSOQ_II_BR,
  resumirConferenciaCopsoqIIBr,
} from "@/lib/questionario-auditoria";
import { extrairFatoresProtetivos } from "@/lib/fatores-protetivos";
import {
  ALERTA_AMOSTRA_REDUZIDA_GES,
  ALERTA_UNICO_TRABALHADOR_GES,
  calcularIndicadoresParticipacaoGes,
} from "@/lib/apuracao-ges";
import { separarPorVersao } from "@/lib/versoes-respostas";
import { buildAepDataset, gesMapKey } from "@/lib/exports/aep-data";
import { gerarRelatorioAEPpdf } from "@/lib/exports/aep-pdf";
import type { Resposta } from "@/lib/respostas";

const CODIGOS_40_OFICIAIS = [
  "1A", "1B", "2A", "2B", "3A", "3B",
  "4A", "4B", "5A", "5B", "6A", "6B", "7A", "7B",
  "8A", "8B", "9A", "9B", "10A", "10B", "11A", "11B", "12A", "12B",
  "13", "14A", "14B",
  "15A", "15B", "16A", "16B",
  "17", "18A", "18B", "19A", "19B",
  "20", "21", "22", "23",
];

describe("COPSOQ II-Br Oficial (Gonçalves, 2019; Gonçalves et al., 2021; Sato et al., 2026)", () => {
  it("contém exatamente 40 itens, 23 dimensões operacionais e 7 domínios com metadados completos", () => {
    expect(COPSOQ_II_BR_DOMINIOS).toHaveLength(7);
    expect(COPSOQ_II_BR_DIMENSOES).toHaveLength(23);
    expect(COPSOQ_II_BR_ITENS).toHaveLength(40);
    expect(COPSOQ_II_BR_ITENS.map((i) => i.codigoOriginal)).toEqual(CODIGOS_40_OFICIAIS);

    for (const item of COPSOQ_II_BR_ITENS) {
      expect(item.identificador).toBe(`${VERSAO_COPSOQ_II_BR_CODIGO}:${item.codigoOriginal}`);
      expect(item.dominio.length).toBeGreaterThan(3);
      expect(item.dimensao.length).toBeGreaterThan(3);
      expect(item.enunciado.length).toBeGreaterThan(10);
      expect(item.opcoes.length).toBeGreaterThanOrEqual(4);
      expect(item.versao).toBe("copsoq-ii-br-v1");
      expect(item.referenciaBibliografica).toContain("10.1590/2317-6369/30925pt2026v51e21");
    }

    const resumo = resumirConferenciaCopsoqIIBr();
    expect(resumo.totalEsperado).toBe(40);
    expect(resumo.verificadosLiterais).toBe(40);
    expect(resumo.pendentesLiterais).toBe(0);
    expect(resumo.implementacaoConcluida).toBe(true);
    expect(COPSOQ_II_BR_IMPLEMENTACAO_CONCLUIDA).toBe(true);
    expect(CONFERENCIA_ITENS_COPSOQ_II_BR).toHaveLength(40);
  });

  it("distingue estrutura operacional (40/23/7) de validação fatorial (7/11) e licença/atribuição", () => {
    expect(REFERENCIA_OFICIAL_COPSOQ_II_BR.quantidadeItensEsperada).toBe(40);
    expect(REFERENCIA_OFICIAL_COPSOQ_II_BR.quantidadeDimensoesOperacionais).toBe(23);
    expect(REFERENCIA_OFICIAL_COPSOQ_II_BR.quantidadeDominiosOperacionais).toBe(7);
    expect(REFERENCIA_OFICIAL_COPSOQ_II_BR.estruturaFatorialValidacao2021).toContain(
      "7 domínios e 11 dimensões",
    );
    expect(LICENCA_ATRIBUICAO_COPSOQ_II_BR.licencaInstrumento).toContain("CC BY-NC-ND 4.0");
    expect(LICENCA_ATRIBUICAO_COPSOQ_II_BR.licencaArtigo2026).toContain("CC BY 4.0");
  });

  it("implementa fielmente todos os 8 padrões de codificação do Quadro 3 (incluindo 1B invertido)", () => {
    // Grupo A (risco direto): 4 Sempre .. 0 Nunca
    for (const c of ["1A", "2A", "2B", "3A", "3B", "18A", "18B", "19A", "19B"]) {
      const itDef = ITEM_COPSOQ_BY_CODIGO.get(c)!;
      expect(itDef.opcoes).toEqual(ESCALAS_QUADRO3.grupo_a_freq_risco_direto);
      expect(itDef.direcaoPontuacao).toBe("maior_ponto_maior_risco");
      expect(itDef.codificacaoInvertidaNaEscala).toBe(false);
    }

    // Item 1B (codificação invertida na escala): 0 Sempre .. 4 Nunca
    const item1B = ITEM_COPSOQ_BY_CODIGO.get("1B")!;
    expect(item1B.codificacaoInvertidaNaEscala).toBe(true);
    expect(item1B.opcoes).toEqual([
      { valor: 0, rotulo: "Sempre" },
      { valor: 1, rotulo: "Frequentemente" },
      { valor: 2, rotulo: "Às vezes" },
      { valor: 3, rotulo: "Raramente" },
      { valor: 4, rotulo: "Nunca" },
    ]);
    expect(item1B.direcaoPontuacao).toBe("maior_ponto_maior_risco");

    // Grupo B frequência (maior = menor risco): 4 Sempre .. 0 Nunca
    for (const c of ["4A", "4B", "12A", "12B"]) {
      const itDef = ITEM_COPSOQ_BY_CODIGO.get(c)!;
      expect(itDef.opcoes).toEqual(ESCALAS_QUADRO3.grupo_b_freq_protecao);
      expect(itDef.direcaoPontuacao).toBe("maior_ponto_menor_risco");
    }

    // Grupo B grau (maior = menor risco): 4 Em grande parte .. 0 Muito pouco
    for (const c of [
      "5A", "5B", "6A", "6B", "7A", "7B", "8A", "8B", "9A", "9B",
      "10A", "10B", "11A", "11B", "15A", "15B", "16A", "16B",
    ]) {
      const itDef = ITEM_COPSOQ_BY_CODIGO.get(c)!;
      expect(itDef.opcoes).toEqual(ESCALAS_QUADRO3.grupo_b_grau_protecao);
      expect(itDef.direcaoPontuacao).toBe("maior_ponto_menor_risco");
    }

    // Item 13 (Satisfação): 3 Muito satisfeito .. 0 Muito insatisfeito
    expect(ITEM_COPSOQ_BY_CODIGO.get("13")!.opcoes).toEqual([
      { valor: 3, rotulo: "Muito satisfeito" },
      { valor: 2, rotulo: "Satisfeito" },
      { valor: 1, rotulo: "Insatisfeito" },
      { valor: 0, rotulo: "Muito insatisfeito" },
    ]);

    // Itens 14A e 14B: 3 Sim, com certeza .. 0 Não, realmente não (maior = maior risco)
    for (const c of ["14A", "14B"]) {
      const itDef = ITEM_COPSOQ_BY_CODIGO.get(c)!;
      expect(itDef.opcoes).toEqual(ESCALAS_QUADRO3.itens_14_conflito_trabalho_familia);
      expect(itDef.direcaoPontuacao).toBe("maior_ponto_maior_risco");
    }

    // Item 17 (Saúde geral): 4 Excelente .. 0 Ruim
    expect(ITEM_COPSOQ_BY_CODIGO.get("17")!.opcoes).toEqual([
      { valor: 4, rotulo: "Excelente" },
      { valor: 3, rotulo: "Muito boa" },
      { valor: 2, rotulo: "Boa" },
      { valor: 1, rotulo: "Razoável" },
      { valor: 0, rotulo: "Ruim" },
    ]);

    // Itens 20 a 23 (Comportamentos ofensivos): sem pontos numéricos e 4 fontes de exposição
    expect(FONTES_EXPOSICAO_OFENSIVOS).toHaveLength(4);
    for (const c of ["20", "21", "22", "23"]) {
      const itDef = ITEM_COPSOQ_BY_CODIGO.get(c)!;
      expect(itDef.direcaoPontuacao).toBe("sem_pontuacao_registro_ocorrencia");
      expect(itDef.opcoes.map((o) => o.rotulo)).toEqual(OPCOES_OFENSIVOS_QUADRO3);
      expect(itDef.opcoes.every((o) => o.valor === null)).toBe(true);
      expect(itDef.fontesExposicao).toHaveLength(4);
    }
  });

  it("cobre todas as fronteiras (mínimo, máximo e cortes exatos) das 19 dimensões da Tabela 1", () => {
    const casosFronteira: Array<[DimensaoCopsoqIIBrId, Array<[number, CategoriaCopsoqIIBr]>]> = [
      ["demandas_quantitativas", [[0, "Seguro"], [3, "Seguro"], [4, "Atenção"], [5, "Risco"], [8, "Risco"]]],
      ["ritmo_trabalho", [[0, "Seguro"], [3, "Seguro"], [4, "Atenção"], [5, "Atenção"], [6, "Risco"], [8, "Risco"]]],
      ["demandas_emocionais", [[0, "Seguro"], [3, "Seguro"], [4, "Atenção"], [5, "Risco"], [8, "Risco"]]],
      ["influencia_trabalho", [[8, "Seguro"], [5, "Seguro"], [4, "Atenção"], [3, "Risco"], [0, "Risco"]]],
      ["possibilidade_desenvolvimento", [[8, "Seguro"], [5, "Seguro"], [4, "Atenção"], [3, "Risco"], [0, "Risco"]]],
      ["significado_trabalho", [[8, "Seguro"], [6, "Seguro"], [5, "Atenção"], [4, "Risco"], [0, "Risco"]]],
      ["comprometimento_trabalho", [[8, "Seguro"], [5, "Seguro"], [4, "Atenção"], [3, "Risco"], [0, "Risco"]]],
      ["previsibilidade", [[8, "Seguro"], [5, "Seguro"], [4, "Atenção"], [3, "Risco"], [0, "Risco"]]],
      ["reconhecimento", [[8, "Seguro"], [5, "Seguro"], [4, "Atenção"], [3, "Risco"], [0, "Risco"]]],
      ["clareza_papel", [[8, "Seguro"], [6, "Seguro"], [5, "Atenção"], [4, "Atenção"], [3, "Risco"], [0, "Risco"]]],
      ["qualidade_lideranca", [[8, "Seguro"], [5, "Seguro"], [4, "Atenção"], [3, "Risco"], [0, "Risco"]]],
      ["suporte_social", [[8, "Seguro"], [6, "Seguro"], [5, "Atenção"], [4, "Atenção"], [3, "Risco"], [0, "Risco"]]],
      ["satisfacao_trabalho", [[3, "Seguro"], [2, "Seguro"], [1, "Risco"], [0, "Risco"]]],
      ["conflitos_trabalho_familia", [[0, "Seguro"], [2, "Seguro"], [3, "Atenção"], [4, "Risco"], [6, "Risco"]]],
      ["confianca_gestao", [[8, "Seguro"], [5, "Seguro"], [4, "Atenção"], [3, "Risco"], [0, "Risco"]]],
      ["justica", [[8, "Seguro"], [5, "Seguro"], [4, "Atenção"], [3, "Risco"], [0, "Risco"]]],
      ["saude_geral", [[4, "Seguro"], [3, "Seguro"], [2, "Atenção"], [1, "Risco"], [0, "Risco"]]],
      ["sintomas_burnout", [[0, "Seguro"], [2, "Seguro"], [3, "Atenção"], [4, "Risco"], [8, "Risco"]]],
      ["sintomas_estresse", [[0, "Seguro"], [2, "Seguro"], [3, "Atenção"], [4, "Risco"], [8, "Risco"]]],
    ];

    expect(casosFronteira).toHaveLength(19);

    for (const [dimId, pares] of casosFronteira) {
      const dim = COPSOQ_II_BR_DIMENSOES.find((d) => d.id === dimId)!;
      expect(dim.semClassificacaoSemaforo).toBe(false);
      if (dim.semClassificacaoSemaforo) continue;

      for (const [somaAlvo, catEsperada] of pares) {
        // Testa classificador direto pela soma
        const cls = classificarSomaDimensaoCopsoqIIBr(
          dimId,
          somaAlvo,
          dim.codigosItens.length,
          dim.codigosItens.length,
        );
        expect(cls, `${dimId} soma=${somaAlvo}`).toMatchObject({
          status: "classificado",
          categoria: catEsperada,
        });

        // Testa pontuador real a partir de respostas individuais por item (incluindo soma = 0!)
        const answers: Record<string, number> = {};
        if (dim.codigosItens.length === 1) {
          answers[dim.codigosItens[0]] = somaAlvo;
        } else {
          const maxPorItem = dim.escalaSoma[1] / 2;
          const primeiro = Math.min(maxPorItem, somaAlvo);
          const segundo = somaAlvo - primeiro;
          answers[dim.codigosItens[0]] = primeiro;
          answers[dim.codigosItens[1]] = segundo;
        }
        const indRes = pontuarDimensaoIndividualCopsoqIIBr(dimId, answers);
        expect(indRes, `individual ${dimId} soma=${somaAlvo}`).toMatchObject({
          status: "classificado",
          soma: somaAlvo,
          categoria: catEsperada,
        });
      }
    }

    // Satisfação no trabalho NUNCA gera "Atenção" em todo o domínio [0..3]
    for (let s = 0; s <= 3; s++) {
      const res = pontuarDimensaoIndividualCopsoqIIBr("satisfacao_trabalho", { "13": s });
      expect(res.status).toBe("classificado");
      if (res.status === "classificado") {
        expect(res.categoria).not.toBe("Atenção");
      }
    }
  });

  it("nunca classifica Comportamentos ofensivos por semáforo e registra até 4 fontes de exposição", () => {
    const dimIds = [
      "atencao_sexual_indesejada",
      "ameacas_violencia",
      "violencia_fisica",
      "bullying",
    ] as const;

    for (const dId of dimIds) {
      expect(LIMITES_TABELA1_CONFERIDOS_COPSOQ_II_BR[dId].semClassificacaoSemaforo).toBe(true);
      const r = pontuarDimensaoIndividualCopsoqIIBr(dId, {
        "20": "Sim, diariamente",
        [chaveFontesOfensivo("20")]: ["colegas", "gerente_supervisor", "subordinados", "clientes_fregueses_pacientes"],
        "21": "Sim, semanalmente",
        [chaveFontesOfensivo("21")]: ["clientes_fregueses_pacientes"],
        "22": "Sim, mensalmente",
        [chaveFontesOfensivo("22")]: ["colegas"],
        "23": "Não",
        [chaveFontesOfensivo("23")]: ["colegas"],
      });
      expect(r.status).toBe("sem_classificacao_semaforo");
    }

    const oc20 = avaliarOcorrenciaOfensivoCopsoqIIBr("20", {
      "20": "Sim, poucas vezes",
      "20_fontes": ["colegas", "gerente_supervisor", "subordinados", "clientes_fregueses_pacientes"],
    });
    expect(oc20.exposto).toBe(true);
    expect(oc20.fontes).toEqual([
      "colegas",
      "gerente_supervisor",
      "subordinados",
      "clientes_fregueses_pacientes",
    ]);

    // Se marcou "Não", fontes são descartadas
    const oc23 = avaliarOcorrenciaOfensivoCopsoqIIBr("23", {
      "23": "Não",
      "23_fontes": ["colegas"],
    });
    expect(oc23.exposto).toBe(false);
    expect(oc23.fontes).toEqual([]);

    // Canal of6 no legado interno continua excluído de ocorrências
    const dimOfensivosLegado = DIMENSIONS.find((d) => d.id === "ofensivos")!;
    expect(perguntasIndicadorPrincipal(dimOfensivosLegado).some((q) => ehItemCanalProtecao(q))).toBe(false);
  });

  it("recusa substituir ausentes por zero e recusa aplicar corte de 50% como regra oficial", () => {
    // 1 de 2 itens respondidos na dimensão oficial -> incompleta (não imputa 0 e não aplica regra 50%)
    const inc = pontuarDimensaoIndividualCopsoqIIBr("demandas_quantitativas", { "1A": 4 });
    expect(inc).toMatchObject({
      status: "incompleta",
      soma: null,
      categoria: null,
      itensRespondidos: 1,
      totalItens: 2,
    });

    const clsInc = classificarSomaDimensaoCopsoqIIBr("demandas_quantitativas", 4, 1, 2);
    expect(clsInc.status).toBe("soma_incompleta");

    // Na função interna legado (`interno-v1`), regra >= 50% é declarada explicitamente como regra interna
    const dimLegado = DIMENSIONS[0];
    const legRes = pontuarDimensaoCopsoqOficial(dimLegado, { [dimLegado.questions[0].id]: 3 });
    expect(legRes.regraInternaAusentes).toBe(true);
    expect(legRes.observacaoMetodologica).toContain("regra interna");
  });

  it("calcula distribuição coletiva por GES (Figura 1), trata grupos pequenos e garante confidencialidade", () => {
    const respSeguro = { "1A": 1, "1B": 1, "13": 3, "20": "Não", "23": "Não" }; // soma DQ=2 (Seguro), Sat=3 (Seguro)
    const respAtencao = { "1A": 2, "1B": 2, "13": 2, "20": "Não", "23": "Não" }; // soma DQ=4 (Atenção), Sat=2 (Seguro)
    const respRisco = {
      "1A": 4, "1B": 3, "13": 0, "20": "Sim, mensalmente", "20_fontes": ["gerente_supervisor", "colegas"], "23": "Não",
    }; // soma DQ=7 (Risco), Sat=0 (Risco)
    const respIncompleta = { "1A": 3 }; // 1B ausente -> incompleta para DQ

    const coletivo = apurarColetivoCopsoqIIBrPorGes({
      respostas: [
        { answers: respSeguro },
        { answers: respSeguro },
        { answers: respAtencao },
        { answers: respRisco },
        { answers: respIncompleta },
      ],
      trabalhadoresCadastrados: 10,
    });

    expect(coletivo.conversaoAutomaticaPxS).toBe(false);
    expect(coletivo.participacao.trabalhadoresCadastrados).toBe(10);
    expect(coletivo.participacao.respostasValidas).toBe(5);
    expect(coletivo.participacao.participacaoPct).toBe(50);

    const dq = coletivo.distribuicaoDimensoes.find((d) => d.dimensaoId === "demandas_quantitativas")!;
    expect(dq.nValidos).toBe(4);
    expect(dq.nIncompletos).toBe(1);
    expect(dq.nSeguro).toBe(2);
    expect(dq.nAtencao).toBe(1);
    expect(dq.nRisco).toBe(1);
    expect(dq.pctSeguro).toBe(50);
    expect(dq.pctAtencao).toBe(25);
    expect(dq.pctRisco).toBe(25);

    const sat = coletivo.distribuicaoDimensoes.find((d) => d.dimensaoId === "satisfacao_trabalho")!;
    expect(sat.temCategoriaAtencao).toBe(false);
    expect(sat.pctAtencao).toBeNull();
    expect(sat.pctSeguro).toBe(75); // 3 de 4 válidos
    expect(sat.pctRisco).toBe(25); // 1 de 4 válidos

    const of20 = coletivo.comportamentosOfensivos.find((o) => o.codigoItem === "20")!;
    expect(of20.semClassificacaoSemaforo).toBe(true);
    expect(of20.nRespondidos).toBe(4);
    expect(of20.nOcorrencias).toBe(1);
    expect(of20.porFonte.gerente_supervisor).toBe(1);
    expect(of20.porFonte.colegas).toBe(1);

    // Grupo de 1 trabalhador: calcula resultados e emite aviso de ausência de anonimato no grupo
    const ges1 = calcularIndicadoresParticipacaoGes({ nRespostas: 1, trabalhadoresCadastrados: 1 });
    expect(ges1.amostraReduzida).toBe(true);
    expect(ges1.grupoUnicoTrabalhador).toBe(true);
    expect(ges1.alertas).toContain(ALERTA_AMOSTRA_REDUZIDA_GES);
    expect(ges1.alertas).toContain(ALERTA_UNICO_TRABALHADOR_GES);
  });

  it("preserva versionamento independente, respostas históricas e gera AEP PDF com COPSOQ II-Br", async () => {
    // Versão oficial retorna os 7 domínios / 40 itens sem mutar `DIMENSIONS` (`interno-v1`)
    const dimsOficial = await dimensoesDaVersao("copsoq-ii-br-v1");
    expect(dimsOficial).toHaveLength(7);
    expect(dimsOficial.reduce((n, d) => n + d.questions.length, 0)).toBe(40);
    expect(DIMENSIONS.some((d) => d.id === "demandas")).toBe(true); // legado preservado

    // Separação de versões não mistura interno-v1, copsoq-ii-br-v1 e legado sem versão
    const respostasMistas: Resposta[] = [
      {
        id: "r-legado",
        codigoEmpresa: "EMP1",
        nomeEmpresa: "Empresa Teste",
        setor: "Produção",
        cargo: "Operador",
        answers: { d1: 3 },
        criadoEm: "2026-01-10T10:00:00Z",
        versaoId: null,
      },
      {
        id: "r-interno",
        codigoEmpresa: "EMP1",
        nomeEmpresa: "Empresa Teste",
        setor: "Produção",
        cargo: "Operador",
        answers: { d1: 4 },
        criadoEm: "2026-06-10T10:00:00Z",
        versaoId: "interno-v1",
      },
      {
        id: "r-oficial-1",
        codigoEmpresa: "EMP1",
        nomeEmpresa: "Empresa Teste",
        setor: "Produção",
        cargo: "Operador",
        answers: {
          "1A": 1, "1B": 1, "2A": 1, "2B": 1, "3A": 0, "3B": 0,
          "4A": 3, "4B": 3, "5A": 3, "5B": 3, "6A": 4, "6B": 4, "7A": 3, "7B": 3,
          "8A": 3, "8B": 3, "9A": 3, "9B": 3, "10A": 4, "10B": 4, "11A": 3, "11B": 3, "12A": 4, "12B": 4,
          "13": 2, "14A": 1, "14B": 1, "15A": 3, "15B": 3, "16A": 3, "16B": 3,
          "17": 3, "18A": 1, "18B": 1, "19A": 1, "19B": 1,
          "20": "Não", "21": "Não", "22": "Não", "23": "Não",
        } as unknown as Record<string, number>,
        criadoEm: "2026-12-01T10:00:00Z",
        versaoId: "copsoq-ii-br-v1",
      },
    ];
    const sep = separarPorVersao(respostasMistas);
    expect(sep.semVersao).toHaveLength(1);
    expect(sep.grupos).toHaveLength(2);

    // Dataset + PDF AEP com copsoq-ii-br-v1
    const ds = buildAepDataset({
      empresa: null,
      empresaNome: "Empresa Teste",
      setorFiltro: "Todos",
      campanhaNome: "Campanha COPSOQ II-Br",
      responsavelTecnico: "Eng. Teste — CREA 0000",
      respostas: [respostasMistas[2]],
      gesPorSetor: { [gesMapKey("EMP1", "Produção")]: "01" },
      dimensoes: COPSOQ_II_BR_DIMENSOES_POR_DOMINIO,
      versaoQuestionario: {
        nome: "COPSOQ II-Br (copsoq-ii-br-v1)",
        contagem: { total: 3, comVersao: 2, semVersao: 1, outrasVersoes: 1, utilizadas: 1 },
      },
      totalTrabalhadoresCadastrados: 5,
    });
    expect(ds.dominiosNaoContemplados).toEqual([]);
    expect(ds.distribuicaoCopsoqIIBrGeral).toBeDefined();
    expect(ds.distribuicaoCopsoqIIBrGeral?.distribuicaoDimensoes).toHaveLength(19);
    expect(ds.distribuicaoCopsoqIIBrGeral?.comportamentosOfensivos).toHaveLength(4);
    expect(ds.setores[0].distribuicaoCopsoqIIBr).toBeDefined();

    await gerarRelatorioAEPpdf(ds, { throwOnError: true, incluirGraficos: false });

    // Separação de fatores protetivos e personalidade complementar
    expect(ehDimensaoPersonalidadeComplementar({ id: "personalidade", title: "Personalidade" })).toBe(true);
    const protetivos = extrairFatoresProtetivos(DIMENSIONS, [{ answers: { of6: 5, r1: 5, o3: 5 } }]);
    expect(protetivos.every((p) => p.comprovaControleEficaz === false)).toBe(true);
  });
});
