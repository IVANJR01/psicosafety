import {
  AVALIACAO_PENDENTE,
  classifyRisco,
  dimensaoCanonica,
  severidadeEfetiva,
  type DimRef,
  type Nivel,
} from "./risco-matriz";

// Banco de recomendações de medidas de controle por dimensão COPSOQ.
// Aplicáveis ao plano de ação da NR-01 (gerenciamento de riscos psicossociais).

export type Acao = {
  titulo: string;
  detalhe: string;
  prazo:
    | "Imediato"
    | "Curto prazo (até 30 dias)"
    | "Médio prazo (até 90 dias)"
    | "Longo prazo (até 180 dias)";
};

export type RecomendacaoDim = {
  dimId: string;
  acoes: {
    baixo: Acao[]; // 0-29
    moderado: Acao[]; // 30-49
    alto: Acao[]; // 50-69
    critico: Acao[]; // 70-100
  };
};

// Indicadores do questionário são coletivos e anônimos: nenhuma medida pode
// encaminhar pessoas a atendimento clínico por causa deles. O acesso a
// acolhimento é voluntário, por canal confidencial, e o PCMSO segue o seu
// fluxo regular (revisão técnica do AEP M G Holanda).
const canalConfidencial = (prazo: Acao["prazo"]): Acao => ({
  titulo: "Canal confidencial de acolhimento",
  detalhe:
    "Disponibilizar canal confidencial de acolhimento. Eventual encaminhamento ao PCMSO segue o fluxo regular de saúde ocupacional, conforme demanda individual ou avaliação pertinente, sem vinculação automática aos resultados anônimos do questionário.",
  prazo,
});

/** Nota impressa sob o plano do AEP: o detalhe das medidas não cabe na tabela. */
export const NOTA_MEDIDAS_COLETIVAS =
  "As medidas partem de indicadores coletivos e anônimos. A validação em campo é feita por avaliação das condições de trabalho, observação das tarefas e escuta protegida, sem identificação ou exposição de respostas individuais; em GES com poucas respostas, a escuta abrange toda a equipe da atividade. O acolhimento é voluntário, por canal confidencial, e eventual encaminhamento ao PCMSO segue o fluxo regular de saúde ocupacional, sem vinculação automática aos resultados do questionário.";

export const RECOMENDACOES: RecomendacaoDim[] = [
  {
    dimId: "demandas",
    acoes: {
      baixo: [
        {
          titulo: "Monitorar carga de trabalho",
          detalhe: "Manter pesquisa periódica e acompanhar indicadores de absenteísmo.",
          prazo: "Médio prazo (até 90 dias)",
        },
      ],
      moderado: [
        {
          titulo: "Revisar dimensionamento da equipe",
          detalhe:
            "Mapear processos do GES / Setores e avaliar se o quadro é compatível com a demanda.",
          prazo: "Médio prazo (até 90 dias)",
        },
        {
          titulo: "Estabelecer pausas regulares",
          detalhe: "Programar micropausas e respeitar intervalos previstos em norma.",
          prazo: "Curto prazo (até 30 dias)",
        },
      ],
      alto: [
        {
          titulo: "Redistribuir tarefas",
          detalhe: "Reorganizar fluxo, prioridades e prazos junto à liderança imediata.",
          prazo: "Curto prazo (até 30 dias)",
        },
        {
          titulo: "Capacitação em gestão de demandas emocionais",
          detalhe:
            "Treinar trabalhadores expostos a desgaste emocional (atendimento ao público, cuidados, etc.).",
          prazo: "Médio prazo (até 90 dias)",
        },
      ],
      critico: [
        {
          titulo: "Intervenção imediata na carga",
          detalhe:
            "Suspender metas/prazos incompatíveis e contratar/realocar mão de obra de forma emergencial.",
          prazo: "Imediato",
        },
        canalConfidencial("Imediato"),
      ],
    },
  },
  {
    dimId: "organizacao",
    acoes: {
      baixo: [
        {
          titulo: "Manter práticas de autonomia",
          detalhe: "Reforçar boas práticas já existentes em reuniões periódicas.",
          prazo: "Longo prazo (até 180 dias)",
        },
      ],
      moderado: [
        {
          titulo: "Comunicação antecipada",
          detalhe: "Padronizar entrega de informações e ordens de serviço com antecedência mínima.",
          prazo: "Curto prazo (até 30 dias)",
        },
        {
          titulo: "Reuniões de planejamento",
          detalhe: "Implementar rituais semanais de alinhamento de metas e prioridades.",
          prazo: "Curto prazo (até 30 dias)",
        },
      ],
      alto: [
        {
          titulo: "Aumentar autonomia decisória",
          detalhe: "Definir alçadas e dar voz ao trabalhador sobre o ritmo e o método de trabalho.",
          prazo: "Médio prazo (até 90 dias)",
        },
        {
          titulo: "Revisar previsibilidade de escalas",
          detalhe: "Publicar escalas com antecedência e regras claras de troca.",
          prazo: "Curto prazo (até 30 dias)",
        },
      ],
      critico: [
        {
          titulo: "Reestruturar organização do trabalho",
          detalhe:
            "Diagnóstico ergonômico/organizacional e replanejamento dos processos do GES / Setores.",
          prazo: "Médio prazo (até 90 dias)",
        },
        {
          titulo: "Conectar trabalho a propósito",
          detalhe:
            "Comunicar resultados e impacto do trabalho da equipe; reconhecimento estruturado.",
          prazo: "Curto prazo (até 30 dias)",
        },
      ],
    },
  },
  {
    dimId: "relacoes",
    acoes: {
      baixo: [
        {
          titulo: "Manter clima positivo",
          detalhe: "Reforçar reuniões de feedback e reconhecimento contínuo.",
          prazo: "Longo prazo (até 180 dias)",
        },
      ],
      moderado: [
        {
          titulo: "Capacitação de lideranças",
          detalhe: "Treinar chefias em comunicação não violenta, feedback e gestão de pessoas.",
          prazo: "Médio prazo (até 90 dias)",
        },
        {
          titulo: "Clarificar papéis e responsabilidades",
          detalhe: "Atualizar descrição de cargos e matriz de responsabilidades (RACI).",
          prazo: "Curto prazo (até 30 dias)",
        },
      ],
      alto: [
        {
          titulo: "Programa de mentoria/apoio entre colegas",
          detalhe: "Implantar duplas/grupos de apoio e canais formais de ajuda.",
          prazo: "Médio prazo (até 90 dias)",
        },
        {
          titulo: "Avaliação 360° das lideranças",
          detalhe: "Aplicar e usar resultados como base de plano de desenvolvimento individual.",
          prazo: "Médio prazo (até 90 dias)",
        },
      ],
      critico: [
        {
          titulo: "Substituir/realocar liderança quando necessário",
          detalhe: "Após apuração, considerar mudança da chefia imediata do GES / Setores.",
          prazo: "Curto prazo (até 30 dias)",
        },
        {
          titulo: "Mediação de conflitos",
          detalhe: "Acionar mediação interna/externa para reestabelecer relações de trabalho.",
          prazo: "Imediato",
        },
      ],
    },
  },
  {
    dimId: "interface",
    acoes: {
      baixo: [
        {
          titulo: "Validar jornada e horas extras com o GES",
          detalhe:
            "Conferir espelho de ponto e banco de horas dos últimos 3 meses e registrar se há excesso recorrente.",
          prazo: "Longo prazo (até 180 dias)",
        },
      ],
      moderado: [
        {
          titulo: "Rever jornadas, horas extras e distribuição de tarefas",
          detalhe:
            "Auditar banco de horas e horas extras do GES e redistribuir tarefas acumuladas; onde houver contato fora do horário (mensagens, telefone), definir regra de desconexão.",
          prazo: "Curto prazo (até 30 dias)",
        },
      ],
      alto: [
        {
          titulo: "Rever jornadas e horas extras",
          detalhe:
            "Auditar banco de horas e horas extras do GES / Setores; eliminar excessos recorrentes.",
          prazo: "Curto prazo (até 30 dias)",
        },
        {
          titulo: "Ajustar escala ou jornada",
          detalhe:
            "Avaliar escalas alternativas, folgas compensatórias ou jornada flexível quando a função permitir.",
          prazo: "Médio prazo (até 90 dias)",
        },
      ],
      critico: [
        {
          titulo: "Validação imediata das condições de trabalho",
          detalhe:
            "Avaliação em campo, observação das tarefas e escuta protegida dos trabalhadores, sem identificação ou exposição de respostas individuais (em GES com poucas respostas, a escuta abrange toda a equipe da atividade). Avaliar carga e volume de trabalho, ritmo, metas, dimensionamento da equipe, jornada, horas extras, pausas e interferência do trabalho na vida pessoal. Definir e implementar medidas organizacionais para reduzir eventual sobrecarga, com responsáveis, prazos e evidências de execução registrados no PGR.",
          prazo: "Imediato",
        },
        canalConfidencial("Imediato"),
        {
          titulo: "Plano de redução de jornada/sobrecarga",
          detalhe: "Plano formal com metas mensuráveis para reduzir conflito trabalho-vida.",
          prazo: "Curto prazo (até 30 dias)",
        },
      ],
    },
  },
  {
    dimId: "saude",
    acoes: {
      baixo: [
        {
          titulo: "Conversa de validação com o GES",
          detalhe:
            "Ouvir a equipe para identificar se há fonte de desgaste no trabalho; registrar os temas sem identificar pessoas.",
          prazo: "Longo prazo (até 180 dias)",
        },
      ],
      moderado: [
        {
          titulo: "Roda de conversa sobre a origem do desgaste",
          detalhe:
            "Conversa com a equipe para identificar o que no trabalho gera desgaste; registrar os temas sem identificar pessoas.",
          prazo: "Curto prazo (até 30 dias)",
        },
        canalConfidencial("Médio prazo (até 90 dias)"),
      ],
      alto: [
        {
          titulo: "Programa de apoio ao empregado (PAE)",
          detalhe: "Canal confidencial de apoio psicológico, jurídico e financeiro.",
          prazo: "Médio prazo (até 90 dias)",
        },
        {
          titulo: "Reavaliar fatores ambientais",
          detalhe: "Ruído, iluminação, temperatura e ergonomia podem agravar estresse.",
          prazo: "Curto prazo (até 30 dias)",
        },
      ],
      critico: [
        {
          titulo: "Investigar em campo a origem do desgaste",
          detalhe:
            "Em até 30 dias, entrevistas com a equipe e a liderança para identificar o perigo de origem (sobrecarga, conflitos, assédio etc.) e lançá-lo no inventário. O indicador é coletivo e não é diagnóstico.",
          prazo: "Curto prazo (até 30 dias)",
        },
        canalConfidencial("Imediato"),
      ],
    },
  },
  {
    dimId: "ofensivos",
    acoes: {
      baixo: [
        {
          titulo: "Reforçar política antiassédio",
          detalhe: "Divulgação periódica do código de conduta e canais de denúncia.",
          prazo: "Longo prazo (até 180 dias)",
        },
      ],
      moderado: [
        {
          titulo: "Treinamento obrigatório",
          detalhe: "Capacitação anual sobre assédio moral, sexual e discriminação para todos.",
          prazo: "Médio prazo (até 90 dias)",
        },
      ],
      alto: [
        {
          titulo: "Comitê de ética ativo",
          detalhe: "Garantir comitê com membros independentes e prazos de apuração.",
          prazo: "Curto prazo (até 30 dias)",
        },
        {
          titulo: "Canal de denúncia externo",
          detalhe: "Disponibilizar canal independente, com sigilo e proteção ao denunciante.",
          prazo: "Curto prazo (até 30 dias)",
        },
      ],
      critico: [
        {
          titulo: "Investigação imediata",
          detalhe:
            "Apuração formal das denúncias recebidas pelos canais e medidas disciplinares cabíveis, sem tentar identificar quem respondeu ao questionário.",
          prazo: "Imediato",
        },
        {
          titulo: "Acolhimento e proteção",
          detalhe:
            "Canal confidencial com apoio psicológico e jurídico a quem buscar; medidas protetivas (inclusive afastamento do agressor) quando houver denúncia apurada.",
          prazo: "Imediato",
        },
      ],
    },
  },
];

export type Severidade = "baixo" | "moderado" | "alto" | "critico";

export function severidadeFromScore(score: number): Severidade {
  if (score >= 70) return "critico";
  if (score >= 50) return "alto";
  if (score >= 30) return "moderado";
  return "baixo";
}

/**
 * Mapeia o percentual de criticidade do questionário para a intensidade das
 * sugestões preliminares, sem derivar nem pressupor classificação P×S.
 */
export function criticidadeTierFromScorePct(scorePct: number): Severidade {
  if (scorePct >= 80) return "critico";
  if (scorePct >= 65) return "alto";
  if (scorePct >= 50) return "moderado";
  return "baixo";
}

/**
 * Seleciona recomendações preliminares diretamente pela criticidade do
 * questionário (0–100%), sem converter o percentual em matriz P×S.
 */
export function getRecomendacoesPorCriticidade(dimId: string, scorePct: number): Acao[] {
  const canonica = dimensaoCanonica(dimId);
  if (!canonica) return [];
  const r = RECOMENDACOES.find((x) => x.dimId === canonica);
  if (!r) return [];
  return r.acoes[criticidadeTierFromScorePct(scorePct)];
}

/**
 * Medidas pela faixa P×S ocupacional confirmada em campo.
 * TRIVIAL não recebe medida: mantém as práticas e reavalia no próximo ciclo.
 * Quando a avaliação em campo ainda estiver pendente, usar `getRecomendacoesPorCriticidade`.
 */
export function getRecomendacoesPorFaixa(
  dimId: string,
  faixa: "TRIVIAL" | "TOLERÁVEL" | "MODERADO" | "SUBSTANCIAL" | "INTOLERÁVEL",
): Acao[] {
  if (faixa === "TRIVIAL") return [];
  const canonica = dimensaoCanonica(dimId);
  const r = RECOMENDACOES.find((x) => x.dimId === canonica);
  if (!r) return [];
  const tier: Severidade =
    faixa === "TOLERÁVEL"
      ? "baixo"
      : faixa === "MODERADO"
        ? "moderado"
        : faixa === "SUBSTANCIAL"
          ? "alto"
          : "critico";
  return r.acoes[tier];
}

/**
 * Regra ÚNICA de seleção de medidas para telas e relatórios.
 * Sem avaliação ocupacional confirmada em campo (`P` e `S` validados),
 * `risco` permanece como "Avaliação pendente" e as sugestões preliminares
 * são selecionadas exclusivamente pela criticidade do questionário.
 */
export function medidasDoDominio(
  dim: DimRef,
  scorePct: number,
  avaliacaoConfirmada?: { prob: Nivel; sev: Nivel | null },
) {
  const sevRef = severidadeEfetiva(dim);
  const enquadrado = sevRef !== null;
  if (avaliacaoConfirmada) {
    const risco = classifyRisco(avaliacaoConfirmada.prob, avaliacaoConfirmada.sev);
    const acoes =
      !enquadrado || risco.label === AVALIACAO_PENDENTE
        ? []
        : getRecomendacoesPorFaixa(dim.id, risco.label);
    return { enquadrado, risco, acoes };
  }
  const risco = classifyRisco(1, null);
  const acoes = enquadrado ? getRecomendacoesPorCriticidade(dim.id, scorePct) : [];
  return { enquadrado, risco, acoes };
}
