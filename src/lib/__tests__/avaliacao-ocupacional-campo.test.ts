import { describe, expect, it } from "vitest";
import {
  converterRegistrosCampoParaDataset,
  orientacaoControleParaPxS,
  validarInputAvaliacaoOcupacional,
  type RegistroAvaliacaoOcupacional,
} from "../avaliacao-ocupacional-server";

describe("Avaliação Ocupacional P×S, Evidências de Campo e Decisão Técnica", () => {
  it("calcula P×S e classificação corretamente em todas as 5 faixas da matriz 5×5", () => {
    const casos: Array<[number, number, number, string, string]> = [
      [1, 3, 3, "TRIVIAL", "Manter condições existentes."],
      [2, 3, 6, "TOLERÁVEL", "Manter monitoramento e avaliar melhorias."],
      [3, 4, 12, "MODERADO", "Avaliar controles adicionais."],
      [3, 5, 15, "SUBSTANCIAL", "Estabelecer medidas de controle necessárias."],
      [4, 4, 16, "INTOLERÁVEL", "Priorizar ações imediatas."],
    ];
    for (const [p, s, esperadoValor, esperadoClassif, esperadaOrientacao] of casos) {
      const res = orientacaoControleParaPxS(p, s);
      expect(res.valor).toBe(esperadoValor);
      expect(res.classificacao).toBe(esperadoClassif);
      expect(res.orientacao).toBe(esperadaOrientacao);
    }
  });

  it("valida e preserva evidências de campo, anexos, decisão técnica, status e histórico", () => {
    const validado = validarInputAvaliacaoOcupacional({
      empresaId: "emp-1",
      ges: "GES 02 — COSTURA",
      setorNome: "COSTURA",
      localTrabalho: "Galpão Principal",
      origemPerigo: "catalogo_mte",
      dimId: "organizacao",
      perigo: "Baixo controle no trabalho/Falta de autonomia",
      agente: "Pouca autonomia, baixo poder de decisão",
      consequencia: "Transtorno mental",
      prob: 2,
      sev: 3,
      evidencias: ["Observação das atividades", "Entrevistas"],
      observacoes: "Equipe relata ritmo estável com pausas regulares.",
      condicoesReais: "Bancadas organizadas e supervisão presente.",
      frequenciaExposicao: "Diária",
      duracaoExposicao: "8h/dia",
      eficaciaControles: "parcialmente_eficaz",
      controlesExistentes: "Reuniões semanais de alinhamento.",
      decisaoTecnica: "Manter monitoramento e revisar autonomia trimestralmente.",
      statusAvaliacao: "concluida",
      anexos: [
        {
          id: "anx-1",
          nome: "foto-posto.jpg",
          tipo: "image/jpeg",
          tamanhoBytes: 2048,
          dataUrl: "data:image/jpeg;base64,AAAA",
          adicionadoEm: "2026-12-16T12:00:00Z",
        },
      ],
      historico: [
        {
          id: "hist-1",
          data: "2026-12-16T12:00:00Z",
          usuario: "Responsável SST",
          acao: "Registro inicial de avaliação em campo",
          prob: 2,
          sev: 3,
          valorPxS: 6,
          classificacao: "TOLERÁVEL",
          detalhe: "Avaliação em campo concluída.",
        },
      ],
      justificativa: "Exposição moderada com controles parciais observados em campo.",
      responsavelNome: "Eng. Segurança do Trabalho",
      dataAvaliacao: "2026-12-16",
    });

    expect(validado.prob).toBe(2);
    expect(validado.sev).toBe(3);
    expect(validado.localTrabalho).toBe("Galpão Principal");
    expect(validado.frequenciaExposicao).toBe("Diária");
    expect(validado.duracaoExposicao).toBe("8h/dia");
    expect(validado.anexos).toHaveLength(1);
    expect(validado.historico).toHaveLength(1);
    expect(validado.statusAvaliacao).toBe("concluida");
  });

  it("converte avaliação confirmada para dataset substituindo valores pendentes por P, S e P×S confirmados", () => {
    const reg: RegistroAvaliacaoOcupacional = {
      id: "av-1",
      empresaId: "emp-1",
      ges: "GES 02 — COSTURA",
      setorNome: "COSTURA",
      origemPerigo: "catalogo_mte",
      dimId: "organizacao",
      perigo: "Baixo controle no trabalho/Falta de autonomia",
      agente: "Pouca autonomia",
      consequencia: "Transtorno mental",
      prob: 2,
      sev: 3,
      evidencias: ["Observação das atividades"],
      controlesExistentes: "Reuniões semanais",
      justificativa: "Confirmado em visita técnica ao posto.",
      responsavelNome: "Eng. SST",
      dataAvaliacao: "2026-12-16",
    };

    const ds = converterRegistrosCampoParaDataset([], [reg]);
    const item = ds.avaliacoesOcupacionais["GES 02 — COSTURA|organizacao"];
    expect(item).toBeDefined();
    expect(item.prob).toBe(2);
    expect(item.sev).toBe(3);
  });
});
