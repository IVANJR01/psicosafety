import { beforeEach, describe, expect, it, vi } from "vitest";

const UUID_INTERNO = "11111111-1111-4111-8111-111111111111";
const UUID_COPSOQ = "22222222-2222-4222-8222-222222222222";
const UUID_INEXISTENTE = "99999999-9999-4999-9999-999999999999";

type MockRowResposta = {
  id: string;
  empresa_id: string;
  codigo_empresa: string;
  nome_empresa: string;
  setor: string | null;
  funcao: string | null;
  answers: Record<string, unknown>;
  created_at: string;
  campanha_id: string | null;
  versao_id: string | null;
};

const {
  mockVersoes,
  mockDims,
  mockPergs,
  mockRespostasDb,
  rpcCalls,
} = vi.hoisted(() => ({
  mockVersoes: [
    {
      id: "11111111-1111-4111-8111-111111111111",
      codigo: "interno-v1",
      nome: "Instrumento Interno PSICOSAFETY (v1)",
      vigente: false,
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      codigo: "copsoq-ii-br-v1",
      nome: "COPSOQ II-Br (versão curta brasileira)",
      vigente: true,
    },
  ],
  mockDims: [
    {
      id: "dim-int-1",
      slug: "demandas",
      titulo: "Demandas no trabalho",
      descricao: "Interno",
      ordem: 1,
      ativo: true,
      versao_id: "11111111-1111-4111-8111-111111111111",
    },
  ],
  mockPergs: [
    {
      id: "perg-int-1",
      dimensao_id: "dim-int-1",
      codigo: "d1",
      texto: "Pergunta interna v1",
      escala: "freq",
      reverse: false,
      ordem: 1,
      ativo: true,
    },
  ],
  mockRespostasDb: [] as MockRowResposta[],
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
}));

vi.mock("@/integrations/supabase/client", () => {
  const execFrom = (
    table: string,
    filters: Array<{ col: string; val: unknown }>,
    rangeBounds: [number, number] | null,
  ) => {
    if (table === "questionario_versoes") {
      let rows = [...mockVersoes];
      for (const f of filters) {
        rows = rows.filter((r) => (r as Record<string, unknown>)[f.col] === f.val);
      }
      return { data: rows, error: null };
    }
    if (table === "questionario_dimensoes") {
      let rows = [...mockDims];
      for (const f of filters) {
        rows = rows.filter((r) => (r as Record<string, unknown>)[f.col] === f.val);
      }
      return { data: rows, error: null };
    }
    if (table === "questionario_perguntas") {
      return { data: [...mockPergs], error: null };
    }
    if (table === "questionario_opcoes") {
      return { data: [], error: null };
    }
    if (table === "respostas") {
      let rows = [...mockRespostasDb];
      for (const f of filters) {
        rows = rows.filter((r) => (r as Record<string, unknown>)[f.col] === f.val);
      }
      if (rangeBounds) {
        rows = rows.slice(rangeBounds[0], rangeBounds[1] + 1);
      }
      return { data: rows, error: null };
    }
    return { data: [], error: null };
  };

  return {
    supabase: {
      from: (table: string) => {
        const filters: Array<{ col: string; val: unknown }> = [];
        let rangeBounds: [number, number] | null = null;
        const chain: any = {
          select: () => chain,
          eq: (col: string, val: unknown) => {
            filters.push({ col, val });
            return chain;
          },
          order: () => chain,
          range: (from: number, to: number) => {
            rangeBounds = [from, to];
            return Promise.resolve(execFrom(table, filters, rangeBounds));
          },
          maybeSingle: async () => {
            const res = execFrom(table, filters, rangeBounds);
            return { data: res.data[0] ?? null, error: null };
          },
          then: (resolve: (v: { data: unknown[]; error: null }) => unknown) =>
            Promise.resolve(execFrom(table, filters, rangeBounds)).then(resolve),
        };
        return chain;
      },
      rpc: async (fn: string, args: Record<string, unknown>) => {
        rpcCalls.push({ fn, args });
        const versaoId = (args.p_versao_id ?? null) as string | null;

        if (versaoId !== null && !mockVersoes.some((v) => v.id === versaoId)) {
          return { data: null, error: { message: "versao_invalida" } };
        }

        if (
          fn === "submeter_resposta_campanha" ||
          fn === "submeter_resposta_assinada" ||
          fn === "submeter_resposta_publica" ||
          fn === "inserir_resposta_admin"
        ) {
          const id = `resp-${mockRespostasDb.length + 1}`;
          mockRespostasDb.push({
            id,
            empresa_id: "emp-1",
            codigo_empresa: String(args.p_codigo ?? "EMP1"),
            nome_empresa: "Empresa Persistência Ltda.",
            setor: (args.p_setor as string | null) ?? null,
            funcao: (args.p_funcao as string | null) ?? null,
            answers: (args.p_answers as Record<string, unknown>) ?? {},
            created_at: (args.p_created_at as string | null) ?? "2026-12-15T18:00:00Z",
            campanha_id: fn === "submeter_resposta_campanha" ? "camp-1" : null,
            versao_id: versaoId,
          });
          return { data: id, error: null };
        }
        return { data: null, error: null };
      },
    },
  };
});

import {
  COPSOQ_II_BR_ITENS,
  apurarColetivoCopsoqIIBrPorGes,
  dimensoesDaVersao,
  loadDimensions,
} from "@/lib/copsoq";
import {
  bulkImportRespostas,
  listRespostas,
  saveResposta,
} from "@/lib/respostas";
import { exigirVersaoUnica, separarPorVersao } from "@/lib/versoes-respostas";
import {
  FILTRO_VERSAO_COPSOQ_OFICIAL,
  FILTRO_VERSAO_SEM_VERSAO,
  assertMutacaoPermitidaVersao,
  escolherVersaoInicialAdmin,
  filtrarDimensoesPorVersao,
  filtrarPerguntasPorVersao,
  montarExportacaoOficialCopsoqIIBr,
  montarOpcoesVersaoAdmin,
} from "@/lib/questionario-admin";

function respostasCopsoqCompletas() {
  const out: Record<string, unknown> = {};
  for (const it of COPSOQ_II_BR_ITENS) {
    out[it.codigoOriginal] = it.permiteFontesExposicao ? "Não" : 1;
  }
  return out;
}

describe("Persistência versionada, fluxos público/autenticado e proteção administrativa do COPSOQ II-Br", () => {
  beforeEach(async () => {
    mockRespostasDb.length = 0;
    rpcCalls.length = 0;
    await loadDimensions(true);
  });

  it("salva e recupera respostas com versão oficial copsoq-ii-br-v1 nos fluxos públicos e autenticado", async () => {
    const answersOficiais = respostasCopsoqCompletas();

    // 1) Fluxo público por campanha
    await saveResposta({
      codigoEmpresa: "EMP1",
      nomeEmpresa: "Empresa Persistência Ltda.",
      setor: "Produção",
      cargo: "Operador",
      answers: answersOficiais,
      campanhaCodigo: "CAMP2026",
      versaoId: UUID_COPSOQ,
      versaoCodigo: "copsoq-ii-br-v1",
    });

    // 2) Fluxo público por link assinado HMAC
    await saveResposta({
      codigoEmpresa: "EMP1",
      nomeEmpresa: "Empresa Persistência Ltda.",
      setor: "Produção",
      cargo: "Operador",
      answers: answersOficiais,
      exp: Date.now() + 60_000,
      sig: "a".repeat(64),
      versaoId: UUID_COPSOQ,
      versaoCodigo: "copsoq-ii-br-v1",
    });

    // 3) Fluxo público legado
    await saveResposta({
      codigoEmpresa: "EMP1",
      nomeEmpresa: "Empresa Persistência Ltda.",
      setor: "Produção",
      cargo: "Operador",
      answers: answersOficiais,
      versaoId: UUID_COPSOQ,
      versaoCodigo: "copsoq-ii-br-v1",
    });

    // 4) Fluxo autenticado admin
    const importRes = await bulkImportRespostas([
      {
        codigoEmpresa: "EMP1",
        setor: "Logística",
        funcao: "Conferente",
        answers: answersOficiais,
        criadoEm: "2026-12-10T10:00:00Z",
        versaoId: UUID_COPSOQ,
        versaoCodigo: "copsoq-ii-br-v1",
      },
    ]);
    expect(importRes.inseridas).toBe(1);
    expect(importRes.erros).toEqual([]);

    expect(rpcCalls.map((c) => c.fn)).toEqual([
      "submeter_resposta_campanha",
      "submeter_resposta_assinada",
      "submeter_resposta_publica",
      "inserir_resposta_admin",
    ]);
    for (const call of rpcCalls) {
      expect(call.args.p_versao_id).toBe(UUID_COPSOQ);
    }

    const recuperadas = await listRespostas();
    expect(recuperadas).toHaveLength(4);
    expect(recuperadas.every((r) => r.versaoId === UUID_COPSOQ)).toBe(true);
    expect(exigirVersaoUnica(recuperadas)).toMatchObject({ ok: true, versaoId: UUID_COPSOQ });
  });

  it("salva e recupera versão interno-v1 e registros históricos sem versão sem conversão", async () => {
    // Registro antigo inserido diretamente no histórico sem versao_id
    mockRespostasDb.push({
      id: "hist-0",
      empresa_id: "emp-1",
      codigo_empresa: "EMP1",
      nome_empresa: "Empresa Persistência Ltda.",
      setor: "Administrativo",
      funcao: "Assistente",
      answers: { d1: 4, i2: 3 },
      created_at: "2024-02-01T09:00:00Z",
      campanha_id: null,
      versao_id: null,
    });

    // Grava resposta explicitamente como interno-v1
    await saveResposta({
      codigoEmpresa: "EMP1",
      nomeEmpresa: "Empresa Persistência Ltda.",
      setor: "Costura",
      cargo: "Costureira",
      answers: { d1: 5, o1: 4 },
      versaoId: UUID_INTERNO,
      versaoCodigo: "interno-v1",
    });

    // Import histórico autenticado preservando sem versão (`versaoId: null`)
    const histImport = await bulkImportRespostas([
      {
        codigoEmpresa: "EMP1",
        setor: "Administrativo",
        funcao: "Auxiliar",
        answers: { d1: 2 },
        criadoEm: "2024-03-15T10:00:00Z",
        versaoId: null,
      },
    ]);
    expect(histImport.inseridas).toBe(1);

    const todas = await listRespostas();
    expect(todas).toHaveLength(3);

    const sep = separarPorVersao(todas);
    expect(sep.semVersao).toHaveLength(2);
    expect(sep.grupos).toHaveLength(1);
    expect(sep.grupos[0].versaoId).toBe(UUID_INTERNO);
    expect(sep.semVersao.every((r) => r.answers.d1 !== undefined)).toBe(true);

    const dimsInterno = await dimensoesDaVersao(UUID_INTERNO);
    expect(dimsInterno[0].questions[0].scale.map((s) => s.value)).toEqual([5, 4, 3, 2, 1]);
  });

  it("rejeita identificador de versão inválido e impede mistura entre versões nos fluxos público e admin", async () => {
    // 1) Identificador inválido (string não-UUID) rejeitado antes da RPC
    await expect(
      saveResposta({
        codigoEmpresa: "EMP1",
        nomeEmpresa: "Empresa",
        setor: "Setor",
        cargo: "Cargo",
        answers: respostasCopsoqCompletas(),
        versaoId: "versao-invalida",
      }),
    ).rejects.toThrow(/versao_invalida/);
    expect(rpcCalls).toHaveLength(0);

    // 2) UUID inexistente rejeitado pelo servidor (`versao_invalida`)
    await expect(
      saveResposta({
        codigoEmpresa: "EMP1",
        nomeEmpresa: "Empresa",
        setor: "Setor",
        cargo: "Cargo",
        answers: respostasCopsoqCompletas(),
        versaoId: UUID_INEXISTENTE,
      }),
    ).rejects.toThrow(/versao_invalida/);

    // 3) Tentativa de gravar respostas legadas (`d1`, `i2`) etiquetadas como `copsoq-ii-br-v1`
    await expect(
      saveResposta({
        codigoEmpresa: "EMP1",
        nomeEmpresa: "Empresa",
        setor: "Setor",
        cargo: "Cargo",
        answers: { d1: 4, i2: 5 },
        versaoId: UUID_COPSOQ,
        versaoCodigo: "copsoq-ii-br-v1",
      }),
    ).rejects.toThrow(/versao_incompativel/);

    // 4) Tentativa de gravar respostas oficiais COPSOQ II-Br etiquetadas como `interno-v1`
    await expect(
      saveResposta({
        codigoEmpresa: "EMP1",
        nomeEmpresa: "Empresa",
        setor: "Setor",
        cargo: "Cargo",
        answers: respostasCopsoqCompletas(),
        versaoId: UUID_INTERNO,
        versaoCodigo: "interno-v1",
      }),
    ).rejects.toThrow(/versao_incompativel/);

    // 4b) Tentativa de gravar payload híbrido/contaminado (chaves 1A + d1 simultâneas)
    await expect(
      saveResposta({
        codigoEmpresa: "EMP1",
        nomeEmpresa: "Empresa",
        setor: "Setor",
        cargo: "Cargo",
        answers: { ...respostasCopsoqCompletas(), d1: 4 },
        versaoId: UUID_COPSOQ,
        versaoCodigo: "copsoq-ii-br-v1",
      }),
    ).rejects.toThrow(/versao_incompativel/);

    // 5) Importação em lote registra erros por linha inválida e preserva linha válida
    const resImport = await bulkImportRespostas([
      {
        codigoEmpresa: "EMP1",
        setor: "A",
        funcao: "B",
        answers: respostasCopsoqCompletas(),
        versaoId: "nao-e-uuid",
      },
      {
        codigoEmpresa: "EMP1",
        setor: "A",
        funcao: "B",
        answers: { d1: 3 },
        versaoId: UUID_COPSOQ,
        versaoCodigo: "copsoq-ii-br-v1",
      },
      {
        codigoEmpresa: "EMP1",
        setor: "A",
        funcao: "B",
        answers: respostasCopsoqCompletas(),
        versaoId: UUID_COPSOQ,
        versaoCodigo: "copsoq-ii-br-v1",
      },
    ]);
    expect(resImport.inseridas).toBe(1);
    expect(resImport.erros).toHaveLength(2);
    expect(resImport.erros[0].linha).toBe(2);
    expect(resImport.erros[1].linha).toBe(3);
  });

  it("mantém integridade da apuração por GES ao coexistirem COPSOQ II-Br, interno-v1 e histórico sem versão", async () => {
    const baseOficial = respostasCopsoqCompletas();
    // 3 respostas COPSOQ II-Br no GES Produção + 1 resposta interno-v1 + 1 sem versão no mesmo setor
    for (let i = 0; i < 3; i++) {
      await saveResposta({
        codigoEmpresa: "EMP1",
        nomeEmpresa: "Empresa Persistência Ltda.",
        setor: "Produção",
        cargo: "Operador",
        answers: { ...baseOficial, "1A": 4, "1B": 3 },
        versaoId: UUID_COPSOQ,
        versaoCodigo: "copsoq-ii-br-v1",
      });
    }
    await saveResposta({
      codigoEmpresa: "EMP1",
      nomeEmpresa: "Empresa Persistência Ltda.",
      setor: "Produção",
      cargo: "Operador",
      answers: { d1: 5 },
      versaoId: UUID_INTERNO,
      versaoCodigo: "interno-v1",
    });
    mockRespostasDb.push({
      id: "hist-prod-null",
      empresa_id: "emp-1",
      codigo_empresa: "EMP1",
      nome_empresa: "Empresa Persistência Ltda.",
      setor: "Produção",
      funcao: "Operador",
      answers: { d1: 1 },
      created_at: "2024-01-01T00:00:00Z",
      campanha_id: null,
      versao_id: null,
    });

    const todas = await listRespostas();
    expect(exigirVersaoUnica(todas).ok).toBe(false);

    const sep = separarPorVersao(todas);
    const grupoCopsoq = sep.grupos.find((g) => g.versaoId === UUID_COPSOQ)!;
    const grupoInterno = sep.grupos.find((g) => g.versaoId === UUID_INTERNO)!;
    expect(grupoCopsoq.respostas).toHaveLength(3);
    expect(grupoInterno.respostas).toHaveLength(1);
    expect(sep.semVersao).toHaveLength(1);

    const apuracao = apurarColetivoCopsoqIIBrPorGes({
      respostas: grupoCopsoq.respostas,
      trabalhadoresCadastrados: 6,
    });
    expect(apuracao.participacao.respostasValidas).toBe(3);
    expect(apuracao.participacao.trabalhadoresCadastrados).toBe(6);
    expect(apuracao.participacao.participacaoPct).toBe(50);
    const dq = apuracao.distribuicaoDimensoes.find((d) => d.dimensaoId === "demandas_quantitativas")!;
    expect(dq.nValidos).toBe(3);
    expect(dq.pctRisco).toBe(100);
  });

  it("filtra dimensões/perguntas por versão e bloqueia mutações e escalas 1–5 no COPSOQ II-Br em /admin/questionario", () => {
    const dimsBanco = [
      { id: "d-int", slug: "demandas", versao_id: UUID_INTERNO },
      { id: "d-ofc", slug: "demandas_quantitativas", versao_id: UUID_COPSOQ },
      { id: "d-leg", slug: "legado", versao_id: null },
    ];
    const pergsBanco = [
      { id: "p-int", dimensao_id: "d-int", codigo: "d1" },
      { id: "p-ofc", dimensao_id: "d-ofc", codigo: "1A" },
      { id: "p-leg", dimensao_id: "d-leg", codigo: "q1" },
    ];

    const opcoes = montarOpcoesVersaoAdmin(mockVersoes, dimsBanco);
    expect(opcoes.find((o) => o.codigo === "interno-v1")?.somentLeitura).toBe(false);
    expect(opcoes.find((o) => o.codigo === "copsoq-ii-br-v1")?.somentLeitura).toBe(true);
    expect(opcoes.some((o) => o.id === FILTRO_VERSAO_SEM_VERSAO)).toBe(true);

    // Seleção padrão prioriza o instrumento interno editável
    expect(escolherVersaoInicialAdmin(opcoes)).toBe(UUID_INTERNO);

    // Filtros isolam cada versão sem mistura
    const dimsInterno = filtrarDimensoesPorVersao(dimsBanco, UUID_INTERNO);
    expect(dimsInterno.map((d) => d.id)).toEqual(["d-int"]);
    expect(filtrarPerguntasPorVersao(dimsInterno, pergsBanco).map((p) => p.codigo)).toEqual(["d1"]);

    const dimsLegado = filtrarDimensoesPorVersao(dimsBanco, FILTRO_VERSAO_SEM_VERSAO);
    expect(dimsLegado.map((d) => d.id)).toEqual(["d-leg"]);

    // Bloqueia edição, exclusão e aplicação de escalas 1..5 na versão oficial
    expect(() =>
      assertMutacaoPermitidaVersao({ versaoId: UUID_COPSOQ, versoes: mockVersoes }),
    ).toThrow(/imutável/);
    expect(() =>
      assertMutacaoPermitidaVersao({
        versaoId: FILTRO_VERSAO_COPSOQ_OFICIAL,
        versoes: mockVersoes,
        escala: "freq",
      }),
    ).toThrow(/Escalas de 1 a 5/);
    expect(() =>
      assertMutacaoPermitidaVersao({
        versaoId: UUID_COPSOQ,
        versoes: mockVersoes,
        escala: "custom",
        opcoesValores: [5, 4, 3, 2, 1],
      }),
    ).toThrow(/Escalas de 1 a 5/);

    // Permite administrar normalmente o questionário interno
    expect(() =>
      assertMutacaoPermitidaVersao({
        versaoId: UUID_INTERNO,
        versoes: mockVersoes,
        escala: "freq",
      }),
    ).not.toThrow();

    // Exportação oficial preserva todos os 40 itens com valores 0..4 / 0..3 (sem escala 1..5)
    const exp = montarExportacaoOficialCopsoqIIBr(mockVersoes[1]);
    expect(exp.dims).toHaveLength(7);
    expect(exp.pergs).toHaveLength(40);
    expect(exp.opcs.some((o) => o.valor === 5)).toBe(false);
    expect(exp.opcs.some((o) => o.valor === 0)).toBe(true);
  });
});
