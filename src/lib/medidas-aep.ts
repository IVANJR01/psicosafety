import type { Perigo } from "@/lib/aep-catalogo";

type ExtraComMedidas = { perigo: string; medidas: string; exposicao?: string };
type AjusteComMedidas = {
  p?: number;
  justificativa: string;
  medidas?: string;
  exposicao?: string;
};

/**
 * NR-01: medidas existentes (inventário) = o que já há hoje;
 * plano de ação (R ≥ 9) = o que falta fazer.
 * Rascunho M G Holanda: GES 01 Administrativo, 02 Costura, 03 Separação,
 * 04 Loja e 05 Limpeza. Não altera P × S nem regrava o banco sozinho.
 */

export const TEXTO_NENHUMA_MEDIDA = "Nenhuma medida implementada";

export const EXEMPLO_MEDIDAS_EXISTENTES =
  "Controle de jornada e banco de horas; respeito ao intervalo intrajornada; distribuição de lotes de produção acompanhada pela supervisão";

export const EXEMPLO_EXPOSICAO = "Diária, 8h/dia (44h semanais), seg. a sex.";

export const PLACEHOLDER_MEDIDAS_EXISTENTES = `Ex.: ${EXEMPLO_MEDIDAS_EXISTENTES}. Em branco = ${TEXTO_NENHUMA_MEDIDA}`;

export const AJUDA_MEDIDAS_EXISTENTES =
  "O que já existe hoje (NR-01), sem o prefixo Manter e sem verbo de ação (revisar, acompanhar, aferir). Em branco = Nenhuma medida implementada.";

export const PLACEHOLDER_EXPOSICAO = `Ex.: ${EXEMPLO_EXPOSICAO}`;

export const AJUDA_EXPOSICAO =
  "Só duração, frequência ou jornada. Não misturar com medidas existentes nem com o plano de ação.";

export const AJUDA_EFETIVO_TOTAL =
  "Número de trabalhadores do setor (não o número de respostas). Sai no PDF no cabeçalho do setor e na coluna Efetivo total (seção 03). Preencher em campo — o modelo não inventa efetivo.";

export type SetorModelo = "administrativo" | "costura" | "separacao" | "loja" | "limpeza";

export type ModeloSetor = {
  processo: string;
  exposicao: string;
  medidas: Partial<Record<Perigo, string>>;
  acoes: Partial<Record<Perigo, string[]>>;
};

function acoes(revisar: string, acompanhar: string, aferir: string): string[] {
  return [`Revisar ${revisar}`, `Acompanhar ${acompanhar}`, `Aferir ${aferir}`];
}

const RELACIONAMENTOS =
  "Orientação sobre respeito e conduta no ambiente de trabalho; canal seguro e sigiloso para relatos de assédio ou conflitos.";

const ACOES_RELACIONAMENTOS = acoes(
  "a orientação sobre respeito e conduta no ambiente de trabalho",
  "o canal seguro e sigiloso para relatos de assédio ou conflitos",
  "se os relatos são tratados com sigilo e tempestividade",
);

/** Referência GES 02 — Costura (modelos originais). */
const COSTURA: ModeloSetor = {
  processo: "Costura de peças em linha, com máquina reta e overloque.",
  exposicao: EXEMPLO_EXPOSICAO,
  medidas: {
    "Excesso de demandas no trabalho (sobrecarga)":
      "Controle de jornada e banco de horas; respeito ao intervalo intrajornada; distribuição de lotes de produção acompanhada pela supervisão.",
    "Baixo controle no trabalho/Falta de autonomia":
      "Liberação para pausas fisiológicas (água/banheiro) conforme necessidade; diálogo com a supervisão para ajustes no posto de trabalho.",
    "Baixa justiça organizacional":
      "Critérios padronizados de produção e acompanhamento; canal de comunicação direto com a liderança/RH para tratamento de conflitos.",
    "Baixa clareza de papel/função":
      "Atribuições definidas por função (costureira/auxiliar); orientação inicial na admissão e repasse de especificações das peças pela supervisão.",
    "Trabalho em condições de difícil comunicação":
      "Reuniões periódicas de alinhamento com a supervisão e canal direto de diálogo entre equipe e liderança.",
    "Más relacionamentos no local de trabalho": RELACIONAMENTOS,
    "Falta de suporte/apoio no trabalho":
      "Supervisão presente no setor para suporte técnico e trabalho em equipe com apoio mútuo entre colegas.",
  },
  acoes: {
    "Excesso de demandas no trabalho (sobrecarga)": acoes(
      "distribuição de lotes de produção com a supervisão",
      "pausas e o respeito ao intervalo intrajornada",
      "eficácia do controle de jornada e do banco de horas",
    ),
    "Baixo controle no trabalho/Falta de autonomia": acoes(
      "a liberação de pausas fisiológicas conforme a necessidade",
      "o diálogo com a supervisão para ajustes no posto",
      "se a autonomia no posto está sendo exercida na prática",
    ),
    "Baixa justiça organizacional": acoes(
      "critérios padronizados de produção e acompanhamento",
      "o canal direto com a liderança/RH para conflitos",
      "se os critérios são aplicados de forma uniforme",
    ),
    "Baixa clareza de papel/função": acoes(
      "atribuições definidas por função (costureira/auxiliar)",
      "a orientação na admissão e o repasse das peças",
      "se as especificações chegam com clareza ao posto",
    ),
    "Trabalho em condições de difícil comunicação": acoes(
      "reuniões periódicas de alinhamento com a supervisão",
      "o canal direto de diálogo entre equipe e liderança",
      "se os alinhamentos chegam a toda a equipe",
    ),
    "Más relacionamentos no local de trabalho": ACOES_RELACIONAMENTOS,
    "Falta de suporte/apoio no trabalho": acoes(
      "a presença da supervisão no setor para suporte técnico",
      "o trabalho em equipe e o apoio mútuo entre colegas",
      "se o suporte chega a quem executa a tarefa",
    ),
  },
};

const ADMINISTRATIVO: ModeloSetor = {
  processo: "Rotinas administrativas (documentação, faturamento, compras e apoio à gestão da unidade).",
  exposicao: EXEMPLO_EXPOSICAO,
  medidas: {
    "Excesso de demandas no trabalho (sobrecarga)":
      "Controle de jornada e banco de horas; respeito ao intervalo; prazos de rotinas administrativas acompanhados pela liderança.",
    "Baixo controle no trabalho/Falta de autonomia":
      "Liberação para pausas conforme necessidade; diálogo com a liderança para ajustes na rotina de escritório.",
    "Baixa justiça organizacional":
      "Critérios padronizados de prazos e prioridades; canal direto com a liderança/RH para tratamento de conflitos.",
    "Baixa clareza de papel/função":
      "Atribuições definidas por função (auxiliar administrativo, financeiro e apoio); orientação inicial na admissão e repasse de rotinas pela liderança.",
    "Trabalho em condições de difícil comunicação":
      "Reuniões periódicas de alinhamento e canal direto de diálogo entre equipe administrativa e liderança.",
    "Más relacionamentos no local de trabalho": RELACIONAMENTOS,
    "Falta de suporte/apoio no trabalho":
      "Liderança disponível para suporte às rotinas e trabalho em equipe no escritório.",
  },
  acoes: {
    "Excesso de demandas no trabalho (sobrecarga)": acoes(
      "prazos e a distribuição das rotinas administrativas com a liderança",
      "pausas e o respeito ao intervalo",
      "eficácia do controle de jornada e do banco de horas",
    ),
    "Baixo controle no trabalho/Falta de autonomia": acoes(
      "a liberação de pausas conforme a necessidade",
      "o diálogo com a liderança para ajustes na rotina de escritório",
      "se a autonomia nas rotinas está sendo exercida na prática",
    ),
    "Baixa justiça organizacional": acoes(
      "critérios padronizados de prazos e prioridades",
      "o canal direto com a liderança/RH para conflitos",
      "se os critérios são aplicados de forma uniforme",
    ),
    "Baixa clareza de papel/função": acoes(
      "atribuições definidas por função (auxiliar administrativo, financeiro e apoio)",
      "a orientação na admissão e o repasse das rotinas",
      "se as rotinas chegam com clareza a quem executa",
    ),
    "Trabalho em condições de difícil comunicação": acoes(
      "reuniões periódicas de alinhamento da equipe administrativa",
      "o canal direto de diálogo com a liderança",
      "se os alinhamentos chegam a toda a equipe",
    ),
    "Más relacionamentos no local de trabalho": ACOES_RELACIONAMENTOS,
    "Falta de suporte/apoio no trabalho": acoes(
      "a disponibilidade da liderança para suporte às rotinas",
      "o trabalho em equipe no escritório",
      "se o suporte chega a quem executa a tarefa",
    ),
  },
};

const SEPARACAO: ModeloSetor = {
  processo: "Separação e conferência de peças e lotes para a costura e a expedição.",
  exposicao: EXEMPLO_EXPOSICAO,
  medidas: {
    "Excesso de demandas no trabalho (sobrecarga)":
      "Controle de jornada e banco de horas; respeito ao intervalo; distribuição de lotes de separação acompanhada pela supervisão.",
    "Baixo controle no trabalho/Falta de autonomia":
      "Liberação para pausas fisiológicas conforme necessidade; diálogo com a supervisão para ajustes no posto de separação.",
    "Baixa justiça organizacional":
      "Critérios padronizados de conferência e prioridade dos lotes; canal direto com a liderança/RH para conflitos.",
    "Baixa clareza de papel/função":
      "Atribuições definidas por função (separador/conferente); orientação inicial e repasse das especificações dos lotes pela supervisão.",
    "Trabalho em condições de difícil comunicação":
      "Reuniões periódicas de alinhamento com a supervisão e canal direto de diálogo entre equipe e liderança.",
    "Más relacionamentos no local de trabalho": RELACIONAMENTOS,
    "Falta de suporte/apoio no trabalho":
      "Supervisão presente no setor para suporte técnico e trabalho em equipe na conferência dos lotes.",
  },
  acoes: {
    "Excesso de demandas no trabalho (sobrecarga)": acoes(
      "distribuição de lotes de separação com a supervisão",
      "pausas e o respeito ao intervalo",
      "eficácia do controle de jornada e do banco de horas",
    ),
    "Baixo controle no trabalho/Falta de autonomia": acoes(
      "a liberação de pausas fisiológicas conforme a necessidade",
      "o diálogo com a supervisão para ajustes no posto de separação",
      "se a autonomia no posto está sendo exercida na prática",
    ),
    "Baixa justiça organizacional": acoes(
      "critérios padronizados de conferência e prioridade dos lotes",
      "o canal direto com a liderança/RH para conflitos",
      "se os critérios são aplicados de forma uniforme",
    ),
    "Baixa clareza de papel/função": acoes(
      "atribuições definidas por função (separador/conferente)",
      "a orientação na admissão e o repasse dos lotes",
      "se as especificações chegam com clareza ao posto",
    ),
    "Trabalho em condições de difícil comunicação": acoes(
      "reuniões periódicas de alinhamento com a supervisão",
      "o canal direto de diálogo entre equipe e liderança",
      "se os alinhamentos chegam a toda a equipe",
    ),
    "Más relacionamentos no local de trabalho": ACOES_RELACIONAMENTOS,
    "Falta de suporte/apoio no trabalho": acoes(
      "a presença da supervisão no setor para suporte técnico",
      "o trabalho em equipe na conferência dos lotes",
      "se o suporte chega a quem executa a tarefa",
    ),
  },
};

const LOJA: ModeloSetor = {
  processo: "Atendimento ao público, vendas e operação de caixa na loja da unidade.",
  exposicao: EXEMPLO_EXPOSICAO,
  medidas: {
    "Excesso de demandas no trabalho (sobrecarga)":
      "Controle de jornada e banco de horas; respeito ao intervalo; organização da fila e do atendimento acompanhada pela gerência da loja.",
    "Baixo controle no trabalho/Falta de autonomia":
      "Liberação para pausas conforme necessidade e escala de atendimento; diálogo com a gerência para ajustes no posto.",
    "Baixa justiça organizacional":
      "Critérios padronizados de atendimento e metas; canal direto com a gerência/RH para conflitos.",
    "Baixa clareza de papel/função":
      "Atribuições definidas por função (vendedor/atendente/caixa); orientação inicial e repasse de procedimentos de venda pela gerência.",
    "Trabalho em condições de difícil comunicação":
      "Alinhamentos periódicos com a gerência da loja e canal direto entre equipe e liderança.",
    "Más relacionamentos no local de trabalho": RELACIONAMENTOS,
    "Falta de suporte/apoio no trabalho":
      "Gerência presente para suporte no atendimento e trabalho em equipe no salão de vendas.",
  },
  acoes: {
    "Excesso de demandas no trabalho (sobrecarga)": acoes(
      "a organização da fila e do atendimento com a gerência da loja",
      "pausas e o respeito ao intervalo",
      "eficácia do controle de jornada e do banco de horas",
    ),
    "Baixo controle no trabalho/Falta de autonomia": acoes(
      "a liberação de pausas conforme a necessidade e a escala de atendimento",
      "o diálogo com a gerência para ajustes no posto",
      "se a autonomia no posto está sendo exercida na prática",
    ),
    "Baixa justiça organizacional": acoes(
      "critérios padronizados de atendimento e metas",
      "o canal direto com a gerência/RH para conflitos",
      "se os critérios são aplicados de forma uniforme",
    ),
    "Baixa clareza de papel/função": acoes(
      "atribuições definidas por função (vendedor/atendente/caixa)",
      "a orientação na admissão e o repasse dos procedimentos de venda",
      "se os procedimentos chegam com clareza ao posto",
    ),
    "Trabalho em condições de difícil comunicação": acoes(
      "alinhamentos periódicos com a gerência da loja",
      "o canal direto entre equipe e liderança",
      "se os alinhamentos chegam a toda a equipe",
    ),
    "Más relacionamentos no local de trabalho": ACOES_RELACIONAMENTOS,
    "Falta de suporte/apoio no trabalho": acoes(
      "a presença da gerência para suporte no atendimento",
      "o trabalho em equipe no salão de vendas",
      "se o suporte chega a quem executa a tarefa",
    ),
  },
};

const LIMPEZA: ModeloSetor = {
  processo: "Higienização de piso, sanitários e áreas comuns da unidade.",
  exposicao: EXEMPLO_EXPOSICAO,
  medidas: {
    "Excesso de demandas no trabalho (sobrecarga)":
      "Controle de jornada e banco de horas; respeito ao intervalo; distribuição das rotinas de higienização acompanhada pela supervisão.",
    "Baixo controle no trabalho/Falta de autonomia":
      "Liberação para pausas conforme necessidade; diálogo com a supervisão para ajustes no percurso e nos postos.",
    "Baixa justiça organizacional":
      "Critérios padronizados de rotina e áreas de responsabilidade; canal direto com a liderança/RH para conflitos.",
    "Baixa clareza de papel/função":
      "Atribuições definidas por função (auxiliar de limpeza); orientação inicial e repasse das áreas e produtos pela supervisão.",
    "Trabalho em condições de difícil comunicação":
      "Alinhamentos periódicos com a supervisão e canal direto entre equipe e liderança.",
    "Más relacionamentos no local de trabalho": RELACIONAMENTOS,
    "Falta de suporte/apoio no trabalho":
      "Supervisão disponível para suporte às rotinas e trabalho em equipe nas áreas comuns.",
  },
  acoes: {
    "Excesso de demandas no trabalho (sobrecarga)": acoes(
      "a distribuição das rotinas de higienização com a supervisão",
      "pausas e o respeito ao intervalo",
      "eficácia do controle de jornada e do banco de horas",
    ),
    "Baixo controle no trabalho/Falta de autonomia": acoes(
      "a liberação de pausas conforme a necessidade",
      "o diálogo com a supervisão para ajustes no percurso e nos postos",
      "se a autonomia no posto está sendo exercida na prática",
    ),
    "Baixa justiça organizacional": acoes(
      "critérios padronizados de rotina e áreas de responsabilidade",
      "o canal direto com a liderança/RH para conflitos",
      "se os critérios são aplicados de forma uniforme",
    ),
    "Baixa clareza de papel/função": acoes(
      "atribuições definidas por função (auxiliar de limpeza)",
      "a orientação na admissão e o repasse das áreas e produtos",
      "se as áreas e os produtos chegam com clareza a quem executa",
    ),
    "Trabalho em condições de difícil comunicação": acoes(
      "alinhamentos periódicos com a supervisão",
      "o canal direto entre equipe e liderança",
      "se os alinhamentos chegam a toda a equipe",
    ),
    "Más relacionamentos no local de trabalho": ACOES_RELACIONAMENTOS,
    "Falta de suporte/apoio no trabalho": acoes(
      "a disponibilidade da supervisão para suporte às rotinas",
      "o trabalho em equipe nas áreas comuns",
      "se o suporte chega a quem executa a tarefa",
    ),
  },
};

/** Rascunhos de apoio por GES da M G Holanda. Efetivo total não entra: preencher em campo. */
export const MODELOS_SETOR: Record<SetorModelo, ModeloSetor> = {
  administrativo: ADMINISTRATIVO,
  costura: COSTURA,
  separacao: SEPARACAO,
  loja: LOJA,
  limpeza: LIMPEZA,
};

/** Compatível com testes e telas que ainda leem o mapa da Costura. */
export const MODELO_MEDIDAS_EXISTENTES = COSTURA.medidas;
export const MODELO_ACOES_PLANO = COSTURA.acoes;

export function setorDoGes(gesChave: string | null | undefined): SetorModelo | null {
  const t = (gesChave ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
  if (/administrativo/.test(t)) return "administrativo";
  if (/costura/.test(t)) return "costura";
  if (/separac/.test(t)) return "separacao";
  if (/\bloja\b/.test(t)) return "loja";
  if (/limpeza/.test(t)) return "limpeza";
  return null;
}

export function modeloDoGes(gesChave?: string | null): ModeloSetor {
  return MODELOS_SETOR[setorDoGes(gesChave) ?? "costura"];
}

/**
 * Cabeçalho `Processo, ambiente ou atividade`: texto salvo, ou o rascunho do
 * GES se o campo ainda estiver vazio. Só na impressão — não regrava o banco
 * e não inventa efetivo. GES sem modelo conhecido fica em branco (o PDF
 * mostra "—").
 */
export function processoImprimivel(
  texto: string | null | undefined,
  gesChave?: string | null,
): string {
  const t = (texto ?? "").replace(/\s+/g, " ").trim();
  if (t && t !== "—" && t !== "-" && t !== "–") return t;
  const setor = setorDoGes(gesChave);
  return setor ? MODELOS_SETOR[setor].processo : "";
}

const PREFIXO_MANTER = /^(?:manter|anter)(?:\s+e\s+recordar)?\s+/i;
const LIXO_APOS_MANTER = /^(?:práticas?\s+(?:do\s+plano|existentes)|e\s+recordar\s+práticas?(?:\s+do\s+plano)?)[:.\s]*$/i;
const NENHUMA_RE = /^(?:—|-|–|nenhuma(?:\s+medida(?:\s+implementada)?)?\.?)$/i;
const VERBO_ACAO =
  /^(?:revisar|acompanhar|aferir|implementar|estabelecer|redistribuir|reorganizar|mapear|programar|disponibilizar|divulgar|verificar|rever)\b/i;

export function campoMedidasVazio(texto: string | null | undefined): boolean {
  const t = (texto ?? "").replace(/\s+/g, " ").trim();
  return !t || NENHUMA_RE.test(t);
}

/** Tira o prefixo "Manter" (e o typo "Anter") sem regravar o banco. */
export function semPrefixoManter(texto: string): string {
  const t = texto.replace(/\s+/g, " ").trim();
  const sem = t.replace(PREFIXO_MANTER, "").trim();
  if (!sem || LIXO_APOS_MANTER.test(sem)) return "";
  return sem;
}

export function medidasExistentesParaGravar(texto: string | null | undefined): string {
  const t = semPrefixoManter(texto ?? "");
  if (campoMedidasVazio(t) || textoPareceAcaoCorretiva(t)) return "";
  return t;
}

function todosOsModelosMedidas(): string[] {
  return Object.values(MODELOS_SETOR).flatMap((s) => Object.values(s.medidas).filter(Boolean) as string[]);
}

function todasAsAcoesPlano(): string[] {
  return Object.values(MODELOS_SETOR).flatMap((s) => Object.values(s.acoes).flatMap((a) => a ?? []));
}

export function textoPareceAcaoCorretiva(texto: string): boolean {
  const t = texto.replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (VERBO_ACAO.test(t)) return true;
  return todasAsAcoesPlano().some((a) => t === a || t.includes(a));
}

export function textoPareceMedida(texto: string): boolean {
  const t = texto.replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (PREFIXO_MANTER.test(t) || /nenhuma medida implementada/i.test(t)) return true;
  if (todosOsModelosMedidas().some((modelo) => t === modelo || t.includes(modelo.slice(0, 48)))) return true;
  return textoPareceAcaoCorretiva(t);
}

/**
 * Textos do modelo da Costura que não podem sair em outro GES (vazamento
 * de rascunho antigo). Só na impressão — não regrava o banco.
 */
const MARCA_MODELO_COSTURA =
  /costureira|especificações das peças|lotes de produção|água\/banheiro/i;

export function vazouModeloCostura(texto: string | null | undefined): boolean {
  return MARCA_MODELO_COSTURA.test(semPrefixoManter(texto ?? ""));
}

/** Coluna Medidas existentes: texto salvo, sem Manter; vazio → Nenhuma. */
export function medidasExistentesImprimiveis(
  texto: string | null | undefined,
  gesChave?: string | null,
  perigo?: string | null,
): string {
  const t = semPrefixoManter(texto ?? "");
  if (campoMedidasVazio(t) || textoPareceAcaoCorretiva(t)) return TEXTO_NENHUMA_MEDIDA;
  const setor = setorDoGes(gesChave);
  if (setor && setor !== "costura" && vazouModeloCostura(t)) {
    const proprio = modeloDoGes(gesChave).medidas[perigo as Perigo];
    return proprio?.trim() || TEXTO_NENHUMA_MEDIDA;
  }
  return t;
}

export function acoesPlanoDoPerigo(perigo: string, gesChave?: string | null): string[] | null {
  const acoesDoSetor = modeloDoGes(gesChave).acoes[perigo as Perigo];
  return acoesDoSetor?.length ? [...acoesDoSetor] : null;
}

export function tituloAcaoSemManter(titulo: string): boolean {
  return !/^(?:manter|anter)\b/i.test(titulo.trim());
}

export type ResultadoAplicarModelo = {
  texto: string;
  aplicou: boolean;
  recusou: boolean;
};

function preencherSeVazio(opts: {
  atual: string;
  salvo?: string;
  modelo?: string;
}): ResultadoAplicarModelo {
  if (!opts.modelo) return { texto: opts.atual, aplicou: false, recusou: false };
  if (!campoMedidasVazio(opts.salvo) || !campoMedidasVazio(opts.atual)) {
    return { texto: opts.atual, aplicou: false, recusou: true };
  }
  return { texto: opts.modelo, aplicou: true, recusou: false };
}

/**
 * Só preenche campo vazio. Edição já salva pelo técnico (ou rascunho
 * não vazio) não é sobrescrita.
 */
export function aplicarModeloMedidasExistentes(opts: {
  perigo: string;
  atual: string;
  salvo?: string;
  gesChave?: string | null;
}): ResultadoAplicarModelo {
  return preencherSeVazio({
    atual: opts.atual,
    salvo: opts.salvo,
    modelo: modeloDoGes(opts.gesChave).medidas[opts.perigo as Perigo],
  });
}

/** Plano: substitui sugestão automática se o técnico ainda não gravou. */
export function aplicarModeloAcoesPlano(opts: {
  perigo: string;
  atual: string;
  salvo?: string;
  gesChave?: string | null;
}): ResultadoAplicarModelo {
  const modelo = modeloDoGes(opts.gesChave).acoes[opts.perigo as Perigo];
  if (!modelo) return { texto: opts.atual, aplicou: false, recusou: false };
  if (!campoMedidasVazio(opts.salvo)) {
    return { texto: opts.atual, aplicou: false, recusou: true };
  }
  return { texto: modelo.join("\n"), aplicou: true, recusou: false };
}

export function aplicarModeloMedidasNoSetor<T extends ExtraComMedidas>(opts: {
  gesChave?: string | null;
  perigos: string[];
  extras: T[];
  ajustesP: Partial<Record<string, AjusteComMedidas>>;
  processo?: string;
  exposicaoSetor?: string;
  salvo:
    | {
        processo?: string;
        exposicao?: string;
        ajustesP?: Partial<Record<string, { medidas?: string; exposicao?: string }>>;
        perigos: ExtraComMedidas[];
      }
    | undefined;
}): {
  extras: T[];
  ajustesP: Partial<Record<string, AjusteComMedidas>>;
  processo: string;
  exposicaoSetor: string;
  aplicados: number;
  recusados: number;
} {
  let aplicados = 0;
  let recusados = 0;
  const modelo = modeloDoGes(opts.gesChave);
  const ajustesP: Partial<Record<string, AjusteComMedidas>> = { ...opts.ajustesP };

  const aplicarEm = (perigo: string, atual: string, salvo: string | undefined) => {
    const r = aplicarModeloMedidasExistentes({
      perigo,
      atual,
      salvo,
      gesChave: opts.gesChave,
    });
    if (r.aplicou) aplicados += 1;
    else if (r.recusou) recusados += 1;
    return r;
  };

  const aplicarExposicao = (atual: string | undefined, salvo: string | undefined) =>
    preencherSeVazio({ atual: atual ?? "", salvo, modelo: modelo.exposicao });

  const processo = preencherSeVazio({
    atual: opts.processo ?? "",
    salvo: opts.salvo?.processo,
    modelo: modelo.processo,
  });
  if (processo.aplicou) aplicados += 1;
  else if (processo.recusou) recusados += 1;

  const exposicaoSetor = preencherSeVazio({
    atual: opts.exposicaoSetor ?? "",
    salvo: opts.salvo?.exposicao,
    modelo: modelo.exposicao,
  });
  if (exposicaoSetor.aplicou) aplicados += 1;
  else if (exposicaoSetor.recusou) recusados += 1;

  for (const perigo of opts.perigos) {
    const atual = ajustesP[perigo]?.medidas ?? "";
    const salvo = opts.salvo?.ajustesP?.[perigo]?.medidas;
    const r = aplicarEm(perigo, atual, salvo);
    const exp = aplicarExposicao(
      ajustesP[perigo]?.exposicao,
      opts.salvo?.ajustesP?.[perigo]?.exposicao,
    );
    if (exp.aplicou) aplicados += 1;
    else if (exp.recusou) recusados += 1;
    if (!r.aplicou && !exp.aplicou) continue;
    ajustesP[perigo] = {
      justificativa: ajustesP[perigo]?.justificativa ?? "",
      ...ajustesP[perigo],
      ...(r.aplicou ? { medidas: r.texto } : {}),
      ...(exp.aplicou ? { exposicao: exp.texto } : {}),
    };
  }

  const extras = opts.extras.map((p) => {
    const salvo = opts.salvo?.perigos.find((x) => x.perigo === p.perigo);
    const r = aplicarEm(p.perigo, p.medidas, salvo?.medidas);
    const exp = aplicarExposicao(p.exposicao, salvo?.exposicao);
    if (!r.aplicou && !exp.aplicou) return p;
    return {
      ...p,
      ...(r.aplicou ? { medidas: r.texto } : {}),
      ...(exp.aplicou ? { exposicao: exp.texto } : {}),
    };
  });

  return {
    extras,
    ajustesP,
    processo: processo.texto,
    exposicaoSetor: exposicaoSetor.texto,
    aplicados,
    recusados,
  };
}
