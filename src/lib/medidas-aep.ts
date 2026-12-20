import type { Perigo } from "@/lib/aep-catalogo";

type ExtraComMedidas = { perigo: string; medidas: string };
type AjusteComMedidas = {
  p?: number;
  justificativa: string;
  medidas?: string;
  exposicao?: string;
};

/**
 * NR-01: medidas existentes (inventário) = o que já há hoje;
 * plano de ação (R ≥ 9) = o que falta fazer. Referência: GES 02 — Costura.
 * Não altera P × S nem regrava o banco sozinho.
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

/** Controles já presentes no setor, sem verbo de ação corretiva. */
export const MODELO_MEDIDAS_EXISTENTES: Partial<Record<Perigo, string>> = {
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
  "Más relacionamentos no local de trabalho":
    "Orientação sobre respeito e conduta no ambiente de trabalho; canal seguro e sigiloso para relatos de assédio ou conflitos.",
  "Falta de suporte/apoio no trabalho":
    "Supervisão presente no setor para suporte técnico e trabalho em equipe com apoio mútuo entre colegas.",
};

/** Plano de ação: revisar / acompanhar / aferir — nunca só "Manter…". */
export const MODELO_ACOES_PLANO: Partial<Record<Perigo, string[]>> = {
  "Excesso de demandas no trabalho (sobrecarga)": [
    "Revisar distribuição de lotes de produção com a supervisão",
    "Acompanhar pausas e o respeito ao intervalo intrajornada",
    "Aferir eficácia do controle de jornada e do banco de horas",
  ],
  "Baixo controle no trabalho/Falta de autonomia": [
    "Revisar a liberação de pausas fisiológicas conforme a necessidade",
    "Acompanhar o diálogo com a supervisão para ajustes no posto",
    "Aferir se a autonomia no posto está sendo exercida na prática",
  ],
  "Baixa justiça organizacional": [
    "Revisar critérios padronizados de produção e acompanhamento",
    "Acompanhar o canal direto com a liderança/RH para conflitos",
    "Aferir se os critérios são aplicados de forma uniforme",
  ],
  "Baixa clareza de papel/função": [
    "Revisar atribuições definidas por função (costureira/auxiliar)",
    "Acompanhar a orientação na admissão e o repasse das peças",
    "Aferir se as especificações chegam com clareza ao posto",
  ],
  "Trabalho em condições de difícil comunicação": [
    "Revisar reuniões periódicas de alinhamento com a supervisão",
    "Acompanhar o canal direto de diálogo entre equipe e liderança",
    "Aferir se os alinhamentos chegam a toda a equipe",
  ],
  "Más relacionamentos no local de trabalho": [
    "Revisar a orientação sobre respeito e conduta no ambiente de trabalho",
    "Acompanhar o canal seguro e sigiloso para relatos de assédio ou conflitos",
    "Aferir se os relatos são tratados com sigilo e tempestividade",
  ],
  "Falta de suporte/apoio no trabalho": [
    "Revisar a presença da supervisão no setor para suporte técnico",
    "Acompanhar o trabalho em equipe e o apoio mútuo entre colegas",
    "Aferir se o suporte chega a quem executa a tarefa",
  ],
};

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

export function textoPareceAcaoCorretiva(texto: string): boolean {
  const t = texto.replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (VERBO_ACAO.test(t)) return true;
  for (const acoes of Object.values(MODELO_ACOES_PLANO)) {
    if (acoes?.some((a) => t === a || t.includes(a))) return true;
  }
  return false;
}

export function textoPareceMedida(texto: string): boolean {
  const t = texto.replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (PREFIXO_MANTER.test(t) || /nenhuma medida implementada/i.test(t)) return true;
  for (const modelo of Object.values(MODELO_MEDIDAS_EXISTENTES)) {
    if (modelo && (t === modelo || t.includes(modelo.slice(0, 48)))) return true;
  }
  return textoPareceAcaoCorretiva(t);
}

/** Coluna Medidas existentes: texto salvo, sem Manter; vazio → Nenhuma. */
export function medidasExistentesImprimiveis(texto: string | null | undefined): string {
  const t = semPrefixoManter(texto ?? "");
  if (campoMedidasVazio(t) || textoPareceAcaoCorretiva(t)) return TEXTO_NENHUMA_MEDIDA;
  return t;
}

export function acoesPlanoDoPerigo(perigo: string): string[] | null {
  const acoes = MODELO_ACOES_PLANO[perigo as Perigo];
  return acoes?.length ? [...acoes] : null;
}

export function tituloAcaoSemManter(titulo: string): boolean {
  return !/^(?:manter|anter)\b/i.test(titulo.trim());
}

export type ResultadoAplicarModelo = {
  texto: string;
  aplicou: boolean;
  recusou: boolean;
};

/**
 * Só preenche campo vazio. Edição já salva pelo técnico (ou rascunho
 * não vazio) não é sobrescrita.
 */
export function aplicarModeloMedidasExistentes(opts: {
  perigo: string;
  atual: string;
  salvo?: string;
}): ResultadoAplicarModelo {
  const modelo = MODELO_MEDIDAS_EXISTENTES[opts.perigo as Perigo];
  if (!modelo) return { texto: opts.atual, aplicou: false, recusou: false };
  if (!campoMedidasVazio(opts.salvo) || !campoMedidasVazio(opts.atual)) {
    return { texto: opts.atual, aplicou: false, recusou: true };
  }
  return { texto: modelo, aplicou: true, recusou: false };
}

/** Plano: substitui sugestão automática se o técnico ainda não gravou. */
export function aplicarModeloAcoesPlano(opts: {
  perigo: string;
  atual: string;
  salvo?: string;
}): ResultadoAplicarModelo {
  const modelo = MODELO_ACOES_PLANO[opts.perigo as Perigo];
  if (!modelo) return { texto: opts.atual, aplicou: false, recusou: false };
  if (!campoMedidasVazio(opts.salvo)) {
    return { texto: opts.atual, aplicou: false, recusou: true };
  }
  return { texto: modelo.join("\n"), aplicou: true, recusou: false };
}

export function aplicarModeloMedidasNoSetor<T extends ExtraComMedidas>(opts: {
  perigos: string[];
  extras: T[];
  ajustesP: Partial<Record<string, AjusteComMedidas>>;
  salvo:
    | {
        ajustesP?: Partial<Record<string, { medidas?: string }>>;
        perigos: ExtraComMedidas[];
      }
    | undefined;
}): {
  extras: T[];
  ajustesP: Partial<Record<string, AjusteComMedidas>>;
  aplicados: number;
  recusados: number;
} {
  let aplicados = 0;
  let recusados = 0;
  const ajustesP: Partial<Record<string, AjusteComMedidas>> = { ...opts.ajustesP };

  const aplicarEm = (perigo: string, atual: string, salvo: string | undefined) => {
    const r = aplicarModeloMedidasExistentes({ perigo, atual, salvo });
    if (r.aplicou) aplicados += 1;
    else if (r.recusou) recusados += 1;
    return r;
  };

  for (const perigo of opts.perigos) {
    const atual = ajustesP[perigo]?.medidas ?? "";
    const salvo = opts.salvo?.ajustesP?.[perigo]?.medidas;
    const r = aplicarEm(perigo, atual, salvo);
    if (!r.aplicou) continue;
    ajustesP[perigo] = {
      justificativa: ajustesP[perigo]?.justificativa ?? "",
      ...ajustesP[perigo],
      medidas: r.texto,
    };
  }

  const extras = opts.extras.map((p) => {
    const salvo = opts.salvo?.perigos.find((x) => x.perigo === p.perigo)?.medidas;
    const r = aplicarEm(p.perigo, p.medidas, salvo);
    return r.aplicou ? { ...p, medidas: r.texto } : p;
  });

  return { extras, ajustesP, aplicados, recusados };
}
