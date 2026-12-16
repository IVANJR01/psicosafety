import { describe, expect, it, vi } from "vitest";

const UUID_COPSOQ_II_BR = "22222222-2222-4222-8222-222222222222";
const UUID_INTERNO_V1 = "11111111-1111-4111-8111-111111111111";

// Simula tabelas de versionamento do Supabase sem alterar o banco remoto.
const { mockVersoes, mockDimsInterno, mockPergsInterno } = vi.hoisted(() => ({
  mockVersoes: [
    {
      id: "11111111-1111-4111-8111-111111111111",
      nome: "Instrumento Interno PSICOSAFETY (v1)",
      codigo: "interno-v1",
      vigente: false,
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      nome: "COPSOQ II-Br (versão curta brasileira)",
      codigo: "copsoq-ii-br-v1",
      vigente: true,
    },
  ],
  mockDimsInterno: [
    {
      id: "dim-int-1",
      slug: "demandas",
      titulo: "Demandas no trabalho",
      descricao: "Legado interno v1",
      ordem: 1,
      ativo: true,
      versao_id: "11111111-1111-4111-8111-111111111111",
    },
  ],
  mockPergsInterno: [
    {
      id: "perg-int-1",
      dimensao_id: "dim-int-1",
      codigo: "d1",
      texto: "Pergunta legada interno-v1",
      escala: "freq",
      reverse: false,
      ordem: 1,
      ativo: true,
    },
  ],
}));

vi.mock("@/integrations/supabase/client", () => {
  const buildChain = (table: string) => {
    const filters: Array<{ col: string; val: unknown }> = [];
    const exec = async () => {
      if (table === "questionario_versoes") {
        let rows = [...mockVersoes];
        for (const f of filters) {
          rows = rows.filter((r) => (r as Record<string, unknown>)[f.col] === f.val);
        }
        return { data: rows, error: null };
      }
      if (table === "questionario_dimensoes") {
        let rows = [...mockDimsInterno];
        for (const f of filters) {
          rows = rows.filter((r) => (r as Record<string, unknown>)[f.col] === f.val);
        }
        return { data: rows, error: null };
      }
      if (table === "questionario_perguntas") {
        let rows = [...mockPergsInterno];
        for (const f of filters) {
          rows = rows.filter((r) => (r as Record<string, unknown>)[f.col] === f.val);
        }
        return { data: rows, error: null };
      }
      if (table === "questionario_opcoes") {
        return { data: [], error: null };
      }
      return { data: [], error: null };
    };
    const chain = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters.push({ col, val });
        return chain;
      },
      order: () => exec(),
      maybeSingle: async () => {
        const res = await exec();
        return { data: res.data[0] ?? null, error: null };
      },
      then: (resolve: (v: { data: unknown[]; error: null }) => unknown) => exec().then(resolve),
    };
    return chain;
  };
  return {
    supabase: {
      from: (table: string) => buildChain(table),
    },
  };
});

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const filters: Array<{ col: string; val: unknown }> = [];
      const exec = async () => {
        if (table === "questionario_versoes") {
          let rows = [...mockVersoes];
          for (const f of filters) {
            rows = rows.filter((r) => (r as Record<string, unknown>)[f.col] === f.val);
          }
          return { data: rows, error: null };
        }
        if (table === "questionario_dimensoes") {
          let rows = [...mockDimsInterno];
          for (const f of filters) {
            rows = rows.filter((r) => (r as Record<string, unknown>)[f.col] === f.val);
          }
          return { data: rows, error: null };
        }
        if (table === "questionario_perguntas") {
          return { data: mockPergsInterno, error: null };
        }
        if (table === "questionario_opcoes") {
          return { data: [], error: null };
        }
        return { data: [], error: null };
      };
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          filters.push({ col, val });
          return chain;
        },
        in: () => chain,
        order: () => exec(),
        maybeSingle: async () => {
          const res = await exec();
          return { data: res.data[0] ?? null, error: null };
        },
      };
      return chain;
    },
  },
}));

import {
  COPSOQ_II_BR_DIMENSOES,
  COPSOQ_II_BR_DIMENSOES_POR_DOMINIO,
  COPSOQ_II_BR_ITENS,
  apurarColetivoCopsoqIIBrPorGes,
  chaveFontesOfensivo,
  classificarSomaDimensaoCopsoqIIBr,
  dimensoesDaVersao,
  ehVersaoCopsoqIIBr,
  loadDimensions,
  pontuarDimensaoIndividualCopsoqIIBr,
  versaoVigenteInfo,
} from "@/lib/copsoq";
import { carregarDimensoesServidor } from "@/lib/respostas-dimensoes.server";
import { calcularIndicadoresParticipacaoGes } from "@/lib/apuracao-ges";
import { separarPorVersao } from "@/lib/versoes-respostas";
import { montarResumoGerencialEmpresa } from "@/lib/empresa-resumo-server";
import { buildAepDataset, gesMapKey } from "@/lib/exports/aep-data";
import { gerarRelatorioAEPpdf } from "@/lib/exports/aep-pdf";
import type { Resposta } from "@/lib/respostas";

function montarRespostasCompletas(override: Record<string, number | string | string[]> = {}) {
  const out: Record<string, number | string | string[]> = {};
  for (const it of COPSOQ_II_BR_ITENS) {
    if (it.permiteFontesExposicao) {
      out[it.codigoOriginal] = "Não";
    } else {
      out[it.codigoOriginal] = 1;
    }
  }
  return { ...out, ...override };
}

function makeRespostaSintetica(
  id: string,
  setor: string,
  cargo: string,
  answers: Record<string, unknown>,
  versaoId: string | null = UUID_COPSOQ_II_BR,
): Resposta {
  return {
    id,
    codigoEmpresa: "HOM01",
    nomeEmpresa: "Empresa Homologação COPSOQ II-Br Ltda.",
    setor,
    cargo,
    answers: answers as Record<string, number>,
    criadoEm: "2026-07-20T14:00:00.000Z",
    versaoId,
  };
}

describe("Homologação funcional local COPSOQ II-Br", () => {
  it("resolve UUID da versão copsoq-ii-br-v1 em loadDimensions, dimensoesDaVersao e carregarDimensoesServidor sem converter escalas para 1..5", async () => {
    const carregadas = await loadDimensions(true);
    const info = versaoVigenteInfo();
    expect(info?.id).toBe(UUID_COPSOQ_II_BR);
    expect(info?.codigo).toBe("copsoq-ii-br-v1");
    expect(ehVersaoCopsoqIIBr(UUID_COPSOQ_II_BR)).toBe(true);
    expect(carregadas).toEqual(COPSOQ_II_BR_DIMENSOES_POR_DOMINIO);

    const daVersao = await dimensoesDaVersao(UUID_COPSOQ_II_BR);
    expect(daVersao).toEqual(COPSOQ_II_BR_DIMENSOES_POR_DOMINIO);

    const doServidor = await carregarDimensoesServidor(UUID_COPSOQ_II_BR);
    expect(doServidor).toEqual(COPSOQ_II_BR_DIMENSOES_POR_DOMINIO);

    // Confirma que a escala de 1B permanece invertida (Sempre=0 .. Nunca/quase nunca=4)
    const item1B = carregadas.flatMap((d) => d.questions).find((q) => q.id === "1B")!;
    expect(item1B.reverse).toBe(true);
    expect(item1B.scale[0].value).toBe(0);
    expect(item1B.scale[4].value).toBe(4);

    // Confirma preservação paralela da versão legada interno-v1 por UUID
    const legado = await dimensoesDaVersao(UUID_INTERNO_V1);
    expect(legado[0].id).toBe("demandas");
    expect(legado[0].questions[0].scale.map((s) => s.value)).toEqual([5, 4, 3, 2, 1]);
  });

  it("valida pontuação individual e limites exatos da Tabela 1 em todas as 19 dimensões (incluindo Satisfação sem Atenção)", () => {
    const scored = COPSOQ_II_BR_DIMENSOES.filter((d) => !d.semClassificacaoSemaforo);
    expect(scored).toHaveLength(19);

    for (const dim of scored) {
      const nItens = dim.codigosItens.length;
      if (dim.id === "satisfacao_trabalho") {
        expect(dim.faixas.atencao).toBeNull();
        expect(classificarSomaDimensaoCopsoqIIBr(dim.id, 3, nItens, nItens)).toMatchObject({
          status: "classificado",
          categoria: "Seguro",
        });
        expect(classificarSomaDimensaoCopsoqIIBr(dim.id, 2, nItens, nItens)).toMatchObject({
          status: "classificado",
          categoria: "Seguro",
        });
        expect(classificarSomaDimensaoCopsoqIIBr(dim.id, 1, nItens, nItens)).toMatchObject({
          status: "classificado",
          categoria: "Risco",
        });
        expect(classificarSomaDimensaoCopsoqIIBr(dim.id, 0, nItens, nItens)).toMatchObject({
          status: "classificado",
          categoria: "Risco",
        });
      } else {
        const sVal = dim.faixas.seguro[0];
        const aVal = dim.faixas.atencao![0];
        const rVal = dim.faixas.risco[0];
        expect(classificarSomaDimensaoCopsoqIIBr(dim.id, sVal, nItens, nItens)).toMatchObject({
          status: "classificado",
          categoria: "Seguro",
        });
        expect(classificarSomaDimensaoCopsoqIIBr(dim.id, aVal, nItens, nItens)).toMatchObject({
          status: "classificado",
          categoria: "Atenção",
        });
        expect(classificarSomaDimensaoCopsoqIIBr(dim.id, rVal, nItens, nItens)).toMatchObject({
          status: "classificado",
          categoria: "Risco",
        });
      }
    }

    // Resposta incompleta em uma dimensão de 2 itens (ex: 2A presente, 2B ausente) retorna status "incompleta"
    const indInc = pontuarDimensaoIndividualCopsoqIIBr("ritmo_trabalho", { "2A": 4 });
    expect(indInc.status).toBe("incompleta");
    expect(indInc.soma).toBeNull();
    expect(indInc.categoria).toBeNull();
  });

  it("valida coorte sintética multi-GES, resumo gerencial, isolamento de interno-v1 e geração real do AEP em PDF", async () => {
    const rGes1 = makeRespostaSintetica(
      "syn-1",
      "Recepção",
      "Recepcionista",
      montarRespostasCompletas({ "1A": 1, "1B": 1, "2A": 2, "2B": 1, "13": 3 }),
    );
    const rGes2a = makeRespostaSintetica(
      "syn-2",
      "Almoxarifado",
      "Estoquista",
      montarRespostasCompletas({ "1A": 2, "1B": 3, "2A": 3, "2B": 3, "13": 2 }),
    );
    const rGes2b = makeRespostaSintetica(
      "syn-3",
      "Almoxarifado",
      "Conferente",
      montarRespostasCompletas({ "1A": 3, "1B": 2, "2A": 4, "2B": 3, "13": 1 }),
    );

    const rGes3List = [
      makeRespostaSintetica(
        "syn-4",
        "Montagem",
        "Operador",
        (() => {
          const base = montarRespostasCompletas({
            "1A": 4,
            "1B": 3,
            "2A": 4,
            "2B": 4,
            "5A": 0,
            "5B": 1,
            "13": 1,
            "18A": 4,
            "18B": 4,
            "20": "Sim, poucas vezes",
            [chaveFontesOfensivo("20")]: ["gerente_supervisor", "colegas"],
            "23": "Sim, mensalmente",
            [chaveFontesOfensivo("23")]: ["subordinados", "clientes_fregueses_pacientes"],
          });
          delete base["3B"];
          return base;
        })(),
      ),
      makeRespostaSintetica(
        "syn-5",
        "Montagem",
        "Operador",
        montarRespostasCompletas({ "1A": 3, "1B": 2, "2A": 3, "2B": 3, "13": 2 }),
      ),
      makeRespostaSintetica(
        "syn-6",
        "Montagem",
        "Operador",
        montarRespostasCompletas({
          "1A": 1,
          "1B": 1,
          "2A": 2,
          "2B": 2,
          "13": 3,
          "21": "Sim, semanalmente",
          [chaveFontesOfensivo("21")]: ["clientes_fregueses_pacientes"],
        }),
      ),
      makeRespostaSintetica(
        "syn-7",
        "Montagem",
        "Operador",
        montarRespostasCompletas({
          "1A": 2,
          "1B": 2,
          "2A": 3,
          "2B": 2,
          "13": 3,
          "22": "Sim, diariamente",
          [chaveFontesOfensivo("22")]: ["gerente_supervisor"],
        }),
      ),
      makeRespostaSintetica(
        "syn-8",
        "Montagem",
        "Líder",
        montarRespostasCompletas({ "1A": 0, "1B": 0, "2A": 1, "2B": 1, "13": 3 }),
      ),
      makeRespostaSintetica(
        "syn-9",
        "Montagem",
        "Auxiliar",
        montarRespostasCompletas({ "1A": 2, "1B": 3, "2A": 4, "2B": 2, "13": 2 }),
      ),
    ];

    const rLegadoInterno = makeRespostaSintetica(
      "leg-1",
      "Montagem",
      "Operador",
      { d1: 4, d2: 3 },
      UUID_INTERNO_V1,
    );
    const rHistoricoSemVersao = makeRespostaSintetica(
      "sem-v-1",
      "Montagem",
      "Operador",
      { d1: 5 },
      null,
    );

    const respostasCopsoq = [rGes1, rGes2a, rGes2b, ...rGes3List];
    const todas = [...respostasCopsoq, rLegadoInterno, rHistoricoSemVersao];

    // 1) Separação estrita por versão
    const sep = separarPorVersao(todas);
    expect(sep.grupos).toHaveLength(2);
    expect(sep.semVersao).toHaveLength(1);
    const grupoCopsoq = sep.grupos.find((g) => g.versaoId === UUID_COPSOQ_II_BR)!;
    const grupoInterno = sep.grupos.find((g) => g.versaoId === UUID_INTERNO_V1)!;
    expect(grupoCopsoq.respostas).toHaveLength(9);
    expect(grupoInterno.respostas).toHaveLength(1);

    // 2) Apuração coletiva GES 03 Montagem (6 respostas, 10 trabalhadores cadastrados = 60%)
    const indGes3 = calcularIndicadoresParticipacaoGes({
      nRespostas: rGes3List.length,
      trabalhadoresCadastrados: 10,
    });
    expect(indGes3.participacaoPct).toBe(60);
    expect(indGes3.amostraReduzida).toBe(false);

    const colGes3 = apurarColetivoCopsoqIIBrPorGes({
      respostas: rGes3List,
      trabalhadoresCadastrados: 10,
    });
    expect(colGes3.participacao.trabalhadoresCadastrados).toBe(10);
    expect(colGes3.participacao.respostasValidas).toBe(6);
    expect(colGes3.participacao.participacaoPct).toBe(60);

    const dimEmocional = colGes3.distribuicaoDimensoes.find(
      (d) => d.dimensaoId === "demandas_emocionais",
    )!;
    expect(dimEmocional.nValidos).toBe(5);
    expect(dimEmocional.nIncompletos).toBe(1);

    const sat = colGes3.distribuicaoDimensoes.find(
      (d) => d.dimensaoId === "satisfacao_trabalho",
    )!;
    expect(sat.temCategoriaAtencao).toBe(false);
    expect(sat.pctAtencao).toBeNull();
    expect(sat.pctSeguro + sat.pctRisco).toBeCloseTo(100, 0);

    // 4 itens ofensivos e 4 fontes de exposição sem semáforo
    expect(colGes3.comportamentosOfensivos).toHaveLength(4);
    const atencaoInd = colGes3.comportamentosOfensivos.find(
      (o) => o.dimensaoId === "atencao_sexual_indesejada",
    )!;
    expect(atencaoInd.semClassificacaoSemaforo).toBe(true);
    expect(atencaoInd.nOcorrencias).toBe(1);
    expect(atencaoInd.porFonte.colegas).toBe(1);
    expect(atencaoInd.porFonte.gerente_supervisor).toBe(1);

    // 3) Indicadores GES pequenos (< 3) mantendo visibilidade técnica sem bloquear
    const indGes1 = calcularIndicadoresParticipacaoGes({
      nRespostas: 1,
      trabalhadoresCadastrados: 1,
    });
    expect(indGes1.amostraReduzida).toBe(true);
    expect(indGes1.grupoUnicoTrabalhador).toBe(true);

    // 4) Resumo gerencial com supressão de grupos < 3
    const resumo = montarResumoGerencialEmpresa({
      empresa: { id: "emp-hom", codigo: "HOM01", nome: "Empresa Homologação COPSOQ II-Br Ltda." },
      todasRespostas: todas,
      dimensoesDaVersao: COPSOQ_II_BR_DIMENSOES_POR_DOMINIO,
      versoesCatalogo: mockVersoes,
      versaoEscolhida: UUID_COPSOQ_II_BR,
    });
    expect(resumo.temSetorSigilo).toBe(true);
    expect(resumo.setoresColetivos.map((s) => s.setor)).toEqual(["Montagem"]);
    expect(resumo.totalRespondentes).toBeNull();

    // 5) Dataset + PDF AEP real em COPSOQ II-Br
    const gesMap = {
      [gesMapKey("HOM01", "Recepção")]: "01",
      [gesMapKey("HOM01", "Almoxarifado")]: "02",
      [gesMapKey("HOM01", "Montagem")]: "03",
    };
    const dataset = buildAepDataset({
      empresa: {
        codigo: "HOM01",
        nome: "Empresa Homologação COPSOQ II-Br Ltda.",
        cnpj: "12.345.678/0001-99",
        cnae: "1412-6/01",
        grau_risco: "2",
        responsavel_nome: "Responsável Sintético SST",
        responsavel_cargo: "Técnico de Segurança do Trabalho",
        setores: ["Recepção", "Almoxarifado", "Montagem"],
        setoresFull: [
          { nome: "Recepção", ges: "01", num_trabalhadores: 1 },
          { nome: "Almoxarifado", ges: "02", num_trabalhadores: 4 },
          { nome: "Montagem", ges: "03", num_trabalhadores: 10 },
        ],
      } as any,
      empresaNome: "Empresa Homologação COPSOQ II-Br Ltda.",
      setorFiltro: "Todos",
      campanhaNome: "Homologação Local COPSOQ II-Br",
      responsavelTecnico: "Eng. Homologação Sintética — CREA 000000",
      respostas: respostasCopsoq,
      gesPorSetor: gesMap,
      dimensoes: COPSOQ_II_BR_DIMENSOES_POR_DOMINIO,
      rascunho: true,
      versaoQuestionario: {
        nome: "COPSOQ II-Br (copsoq-ii-br-v1)",
        contagem: { total: 11, comVersao: 10, semVersao: 1, outrasVersoes: 1, utilizadas: 9 },
      },
      totalTrabalhadoresCadastrados: 15,
    });

    expect(dataset.distribuicaoCopsoqIIBrGeral).toBeDefined();
    expect(dataset.distribuicaoCopsoqIIBrGeral?.participacao.respostasValidas).toBe(9);
    expect(dataset.setores).toHaveLength(3);
    expect(dataset.fatoresGerais.every((f) => f.avaliacaoOcupacionalConfirmada === false)).toBe(
      true,
    );
    expect(dataset.fatoresGerais.every((f) => Number.isFinite(f.scorePct))).toBe(true);
    expect(
      dataset.setores.every((s) => s.fatores.every((f) => Number.isFinite(f.scorePct))),
    ).toBe(true);
    const ofFator = dataset.fatoresGerais.find((f) => f.dim.id === "comportamentos_ofensivos")!;
    expect(ofFator.scorePct).toBe(11);
    expect(ofFator.n).toBe(9);

    await expect(
      gerarRelatorioAEPpdf(dataset, { throwOnError: true, incluirGraficos: false }),
    ).resolves.toBeUndefined();
  });
});
