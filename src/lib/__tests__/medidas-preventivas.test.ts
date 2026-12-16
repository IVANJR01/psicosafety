import { describe, expect, it } from "vitest";
import {
  deveGerarSugestoes,
  obterSugestoesParaDominio,
  STATUS_ACAO_OPTIONS,
} from "../medidas-preventivas";
import {
  adicionarAnexoAcao,
  adicionarSugestaoCatalogo,
  aprovarSugestaoParaPlano,
  atualizarAcaoAprovada,
  buscarControleExistente,
  criarEstadoInicialMedidas,
  estadoTemConteudo,
  mesclarEstadoMedidas,
  registrarControleExistente,
  rejeitarSugestao,
  removerAnexoAcao,
} from "../medidas-preventivas-store";

describe("Módulo Inteligente de Sugestões e Aprovação de Medidas Preventivas", () => {
  it("respeita faixas: BAIXO, Sem respostas e Descritivo não geram sugestões; MÉDIO e ALTO geram", () => {
    expect(deveGerarSugestoes({ nRespostas: 10, scorePct: 49, dominioId: "demandas" }).gerar).toBe(false);
    expect(deveGerarSugestoes({ nRespostas: 0, scorePct: 80, dominioId: "demandas" }).gerar).toBe(false);
    expect(deveGerarSugestoes({ nRespostas: 10, scorePct: 75, dominioId: "saude", ehDescritivo: true }).gerar).toBe(
      false,
    );

    const medio = deveGerarSugestoes({ nRespostas: 5, scorePct: 50, dominioId: "relacoes" });
    expect(medio.gerar).toBe(true);
    expect(medio.nivel).toBe("MEDIO");
    expect(medio.prioritario).toBe(false);

    const alto = deveGerarSugestoes({ nRespostas: 5, scorePct: 80, dominioId: "interface" });
    expect(alto.gerar).toBe(true);
    expect(alto.nivel).toBe("ALTO");
    expect(alto.prioritario).toBe(true);
  });

  it("fornece catálogo por domínio e marca prioridade quando >= 80%", () => {
    const sugDem = obterSugestoesParaDominio("demandas", 85);
    expect(sugDem.length).toBeGreaterThanOrEqual(5);
    expect(sugDem.every((s) => s.prioridade === "prioritaria")).toBe(true);

    const sugComp = obterSugestoesParaDominio("comportamentos", 60);
    expect(sugComp.some((s) => s.titulo.includes("canal confidencial"))).toBe(true);
    expect(sugComp.every((s) => s.prioridade === "normal")).toBe(true);
  });

  it("registra controle existente (existente, parcial, inexistente e não verificada)", () => {
    let store = criarEstadoInicialMedidas();
    store = registrarControleExistente(store, {
      empresaId: "emp-1",
      codigoEmpresa: "TVPDDK",
      setor: "LIMPEZA",
      ges: "GES 03 — LIMPEZA",
      dominioId: "relacoes",
      dominioTitulo: "Relações sociais e liderança",
      fatorRisco: "Más relacionamentos no local de trabalho",
      resposta: "nao_verificada",
    });

    const c1 = buscarControleExistente(store, { empresaId: "emp-1", setor: "LIMPEZA", dominioId: "relacoes" });
    expect(c1?.eficacia).toBe("nao_avaliada");
    expect(c1?.implementado).toBe(false);

    store = registrarControleExistente(store, {
      empresaId: "emp-1",
      codigoEmpresa: "TVPDDK",
      setor: "LIMPEZA",
      ges: "GES 03 — LIMPEZA",
      dominioId: "relacoes",
      dominioTitulo: "Relações sociais e liderança",
      fatorRisco: "Más relacionamentos no local de trabalho",
      resposta: "sim_existe",
      descricao: "Reuniões mensais de alinhamento",
      evidencia: "Ata assinada",
      implementado: true,
      eficacia: "eficaz",
    });

    const c2 = buscarControleExistente(store, { empresaId: "emp-1", setor: "LIMPEZA", dominioId: "relacoes" });
    expect(c2?.eficacia).toBe("eficaz");
    expect(c2?.implementado).toBe(true);
    expect(store.controles).toHaveLength(1);
  });

  it("aprova, evita duplicação, edita, rejeita, anexa evidências, mantém histórico e valida cancelamento", () => {
    let store = criarEstadoInicialMedidas();

    // Aprovação explícita
    const r1 = aprovarSugestaoParaPlano(store, {
      empresaId: "emp-1",
      codigoEmpresa: "TVPDDK",
      setor: "LIMPEZA",
      ges: "GES 03 — LIMPEZA",
      dominioId: "relacoes",
      dominioTitulo: "Relações sociais e liderança",
      fatorRisco: "Más relacionamentos no local de trabalho",
      medidaPreventiva: "Capacitar lideranças.",
      origem: "sugestao",
      sugestaoId: "rel-1",
      responsavel: "RH",
      prazo: "30 dias",
    });
    expect(r1.duplicada).toBe(false);
    expect(r1.acao?.status).toBe("aprovada");
    store = r1.state;

    // Deduplicação no mesmo setor/domínio
    const rDup = aprovarSugestaoParaPlano(store, {
      empresaId: "emp-1",
      codigoEmpresa: "TVPDDK",
      setor: "LIMPEZA",
      ges: "GES 03 — LIMPEZA",
      dominioId: "relacoes",
      dominioTitulo: "Relações sociais e liderança",
      fatorRisco: "Más relacionamentos no local de trabalho",
      medidaPreventiva: "Capacitar lideranças",
      origem: "sugestao",
      sugestaoId: "rel-1",
    });
    expect(rDup.duplicada).toBe(true);

    // Todos os 7 status estão disponíveis
    expect(STATUS_ACAO_OPTIONS).toHaveLength(7);

    // Cancelamento sem justificativa falha
    const acaoId = r1.acao!.id;
    const cancelSemJust = atualizarAcaoAprovada(store, acaoId, { status: "cancelada" });
    expect(cancelSemJust.erro).toBeTruthy();

    // Atualização válida gera histórico
    const upd = atualizarAcaoAprovada(store, acaoId, {
      status: "implementada",
      dataImplementacao: "2026-12-16",
      evidenciaImplementacao: "Lista de presença",
      verificacaoEficacia: "Implementada conforme cronograma",
    });
    expect(upd.erro).toBeUndefined();
    store = upd.state;
    expect(store.acoes[0].historico.length).toBeGreaterThanOrEqual(2);

    // Anexos adicionam e removem registrando histórico
    store = adicionarAnexoAcao(store, acaoId, {
      nome: "ata-treinamento.pdf",
      tipo: "application/pdf",
      tamanhoBytes: 4096,
      dataUrl: "data:application/pdf;base64,AAAA",
    });
    expect(store.acoes[0].anexos).toHaveLength(1);
    const anexoId = store.acoes[0].anexos[0].id;
    store = removerAnexoAcao(store, acaoId, anexoId);
    expect(store.acoes[0].anexos).toHaveLength(0);
    expect(store.acoes[0].historico.length).toBeGreaterThanOrEqual(4);

    // Rejeição
    store = rejeitarSugestao(store, {
      empresaId: "emp-1",
      setor: "LIMPEZA",
      ges: "GES 03 — LIMPEZA",
      dominioId: "relacoes",
      sugestaoId: "rel-2",
      titulo: "Melhorar comunicação interna.",
    });
    expect(store.rejeitadas).toHaveLength(1);

    // Catálogo customizado
    store = adicionarSugestaoCatalogo(store, "relacoes", "Roda de diálogo mensal");
    expect(obterSugestoesParaDominio("relacoes", 65, store.catalogoCustom).some((s) => s.personalizada)).toBe(true);
  });

  it("mescla estado remoto do Supabase e localStorage sem duplicar nem perder registros", () => {
    const vazio = criarEstadoInicialMedidas();
    expect(estadoTemConteudo(vazio)).toBe(false);

    const a1 = aprovarSugestaoParaPlano(vazio, {
      empresaId: "emp-1",
      codigoEmpresa: "TVPDDK",
      setor: "LIMPEZA",
      ges: "GES 03 — LIMPEZA",
      dominioId: "relacoes",
      dominioTitulo: "Relações sociais e liderança",
      fatorRisco: "Más relacionamentos no local de trabalho",
      medidaPreventiva: "Capacitar lideranças.",
      origem: "sugestao",
    }).state;

    const a2 = aprovarSugestaoParaPlano(vazio, {
      empresaId: "emp-1",
      codigoEmpresa: "TVPDDK",
      setor: "SEPARAÇÃO",
      ges: "GES 05 — SEPARAÇÃO",
      dominioId: "relacoes",
      dominioTitulo: "Relações sociais e liderança",
      fatorRisco: "Más relacionamentos no local de trabalho",
      medidaPreventiva: "Implantar práticas de feedback.",
      origem: "sugestao",
    }).state;

    const mesclado = mesclarEstadoMedidas(a1, a2);
    expect(estadoTemConteudo(mesclado)).toBe(true);
    expect(mesclado.acoes).toHaveLength(2);
    // Mesclar com o mesmo estado não duplica IDs
    const mescladoSemDup = mesclarEstadoMedidas(mesclado, a1);
    expect(mescladoSemDup.acoes).toHaveLength(2);
  });

  it("resolve conflito de mesclagem priorizando atualizadoEm mais recente e respeita excluidosIds (SW-04)", () => {
    const vazio = criarEstadoInicialMedidas();
    const base = aprovarSugestaoParaPlano(vazio, {
      empresaId: "emp-1",
      codigoEmpresa: "TVPDDK",
      setor: "COSTURA",
      ges: "GES 02 — COSTURA",
      dominioId: "organizacao",
      dominioTitulo: "Organização",
      fatorRisco: "Falta de autonomia",
      medidaPreventiva: "Revisar rotina.",
      origem: "sugestao",
    });

    const acaoId = base.acao!.id;
    const remotoMaisAntigo = {
      ...base.state,
      acoes: base.state.acoes.map((a) => ({
        ...a,
        responsavel: "Antigo",
        atualizadoEm: "2026-12-10T10:00:00.000Z",
      })),
    };
    const localMaisRecente = {
      ...base.state,
      acoes: base.state.acoes.map((a) => ({
        ...a,
        responsavel: "Novo Responsável",
        atualizadoEm: "2026-12-12T10:00:00.000Z",
      })),
    };

    const merged = mesclarEstadoMedidas(remotoMaisAntigo, localMaisRecente);
    expect(merged.acoes[0].responsavel).toBe("Novo Responsável");

    const comTombstoneRemoto = {
      ...criarEstadoInicialMedidas(),
      excluidosIds: [acaoId],
    };
    const mergedComExclusao = mesclarEstadoMedidas(comTombstoneRemoto, localMaisRecente);
    expect(mergedComExclusao.acoes).toHaveLength(0);
    expect(mergedComExclusao.excluidosIds).toContain(acaoId);
  });
});
