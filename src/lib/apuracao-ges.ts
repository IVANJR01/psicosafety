export const ALERTA_AMOSTRA_REDUZIDA_GES =
  "Resultado descritivo baseado em número reduzido de respostas. Interpretar considerando a limitação amostral e preservando o anonimato; a eventual complementação da avaliação (observação da atividade, diálogo, oficina ou métodos combinados) fica a critério do responsável técnico.";

export const ALERTA_UNICO_TRABALHADOR_GES =
  "Neste grupo, os resultados correspondem às respostas do único trabalhador participante, não sendo possível garantir anonimato dentro do próprio grupo.";

export const AVISO_CONFIDENCIALIDADE_APURACAO_GES =
  "Confidencialidade preservada: nenhum nome de respondente, resposta individual, cargo isolado ou comentário é exibido nesta apuração. Acesso restrito ao perfil técnico SST autorizado.";

export type IndicadoresParticipacaoGes = {
  trabalhadoresCadastrados: number | null;
  respostasValidas: number;
  participacaoPct: number | null;
  baixaParticipacaoInterna: boolean;
  amostraReduzida: boolean;
  grupoUnicoTrabalhador: boolean;
  alertas: string[];
};

/**
 * Calcula separadamente trabalhadores cadastrados, respostas válidas,
 * percentual de participação e os alertas aplicáveis a grupos com menos de
 * 3 respostas válidas — sem bloquear os resultados quantitativos nem tratar
 * o corte de 3 respostas como exigência legal do MTE.
 */
export function calcularIndicadoresParticipacaoGes(params: {
  nRespostas: number;
  trabalhadoresCadastrados: number | null;
}): IndicadoresParticipacaoGes {
  const respostasValidas = Math.max(0, Math.floor(params.nRespostas));
  const trab =
    params.trabalhadoresCadastrados !== null &&
    Number.isFinite(params.trabalhadoresCadastrados) &&
    params.trabalhadoresCadastrados > 0
      ? Math.floor(params.trabalhadoresCadastrados)
      : null;

  const participacaoPct =
    trab !== null ? Math.min(100, Math.round((respostasValidas / trab) * 100)) : null;

  const amostraReduzida = respostasValidas > 0 && respostasValidas < 3;
  const grupoUnicoTrabalhador =
    trab === 1 || (trab === null && respostasValidas === 1);
  const baixaParticipacaoInterna = participacaoPct !== null && participacaoPct < 50;

  const alertas: string[] = [];
  if (amostraReduzida) {
    alertas.push(ALERTA_AMOSTRA_REDUZIDA_GES);
  }
  if (grupoUnicoTrabalhador) {
    alertas.push(ALERTA_UNICO_TRABALHADOR_GES);
  }

  return {
    trabalhadoresCadastrados: trab,
    respostasValidas,
    participacaoPct,
    baixaParticipacaoInterna,
    amostraReduzida,
    grupoUnicoTrabalhador,
    alertas,
  };
}

/**
 * Formata o rótulo da Etapa 1 (Triagem do Questionário) deixando inequívoco
 * que a faixa BAIXO / MÉDIO / ALTO decorre apenas do questionário, sem
 * representar probabilidade ocupacional (P1–P5) nem P×S definitivo.
 */
export function rotuloTriagemQuestionario(critLabel: string): string {
  return `Triagem ${String(critLabel).toUpperCase()} (questionário)`;
}
