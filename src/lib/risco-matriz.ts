// FONTE ÚNICA da classificação de risco psicossocial (matriz 5×5 — NR-01).
//
// Severidade por dimensão, probabilidade pelo percentual e a faixa de P×S
// moravam em TRÊS arquivos ao mesmo tempo: aqui, em `empresa-stats.ts` e em
// `exports/aep-data.ts`. Os valores coincidiam, mas nada garantia isso — e a
// deriva já tinha acontecido: builds publicados fora do Git traziam
// `organizacao: 3` e `relacoes: 3` onde este arquivo diz 2.
//
// Pior que a tabela duplicada era o DEFAULT divergente. Uma dimensão fora da
// tabela recebia severidade 2 na tela da empresa e 3 no relatório do admin —
// a mesma dimensão, dois níveis de risco diferentes, no mesmo produto. É o
// caso de qualquer questionário cujos slugs não estejam listados abaixo.
//
// Agora os outros dois módulos importam daqui. Para mudar uma severidade,
// muda-se neste arquivo e em nenhum outro.

export type Nivel = 1 | 2 | 3 | 4 | 5;

/**
 * Escala de severidade do método PSICOSAFETY (impacto à saúde ocupacional).
 * Fonte única: o AEP imprime esta tabela e o Anexo II cita o nível de cada S.
 * Descreve consequências psicológicas; DORT (consequência física) não é
 * classificada aqui — vai para a avaliação ergonômica.
 */
export const ESCALA_SEVERIDADE: Record<Nivel, string> = {
  1: "desconforto leve",
  2: "fadiga mental leve",
  3: "estresse ocupacional",
  4: "transtornos psicológicos",
  5: "adoecimento grave",
};

/**
 * S por domínio = nível da escala que corresponde à consequência potencial
 * considerada. O Guia MTE lista "Transtorno mental" como possível consequência
 * de todos os perigos psicossociais mapeados; na escala acima isso é o nível 4
 * ("transtornos psicológicos").
 *
 * Valores anteriores (ofensivos 5, saude 4, demandas/interface 3,
 * relacoes/organizacao 2) não tinham correspondência com a escala: o próprio
 * relatório mostrava "Transtorno mental" ao lado de S2. Revisão técnica do
 * AEP M G Holanda.
 *
 * - ofensivos: S4 como referência. S5 só com consequência potencial mais
 *   grave identificada pelo responsável técnico, nunca por frequência ou
 *   confirmação de ocorrência.
 * - saude: fora da tabela. É resultado descritivo do questionário, não
 *   perigo do Guia MTE: não tem S nem P×S (ver DOMINIOS_DESCRITIVOS).
 */
export const SEVERIDADE_DIM: Record<string, Nivel> = {
  ofensivos: 4,
  demandas: 4,
  interface: 4,
  relacoes: 4,
  organizacao: 4,
  segurança: 4,
  seguranca: 4,
  reconhecimento: 4,
  justica: 4,
  valores: 4,
};

/**
 * Aliases EXPLÍCITOS aceitos para cada domínio canônico (slug normalizado:
 * minúsculas, sem acento, separadores como "_"). Antes a correspondência era
 * por pedaço de palavra — `includes("ass")` reconhecia "classificacao" como
 * Comportamentos ofensivos e dava perigo, S4 e medidas a um domínio
 * desconhecido. Slug fora desta lista é "não mapeado": avaliação técnica
 * pendente. Para aceitar um slug novo, acrescentá-lo aqui.
 */
const ALIASES_DOMINIO: Record<string, readonly string[]> = {
  demandas: [
    "demandas",
    "demandas_trabalho",
    "demandas_no_trabalho",
    "exigencias",
    "exigencias_trabalho",
  ],
  organizacao: [
    "organizacao",
    "organizacao_trabalho",
    "organizacao_conteudo",
    "organizacao_e_conteudo",
    "organizacao_conteudo_trabalho",
    "organizacao_e_conteudo_do_trabalho",
  ],
  relacoes: [
    "relacoes",
    "relacoes_sociais",
    "relacoes_interpessoais",
    "relacoes_lideranca",
    "relacoes_sociais_lideranca",
    "relacoes_sociais_e_lideranca",
  ],
  interface: ["interface", "interface_trabalho_individuo", "interface_trabalho_vida"],
  saude: ["saude", "saude_bem_estar", "saude_e_bem_estar", "bem_estar"],
  personalidade: ["personalidade", "autoeficacia", "auto_eficacia"],
  ofensivos: ["ofensivos", "comportamentos_ofensivos"],
  seguranca: ["seguranca"],
  reconhecimento: ["reconhecimento"],
  justica: ["justica", "justica_organizacional"],
  valores: ["valores", "valores_do_local_de_trabalho", "valores_local_trabalho"],
};

const normalizarSlug = (v: string) =>
  (v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[\s\-.]+/g, "_");

const CANONICO_POR_ALIAS = new Map<string, string>(
  Object.entries(ALIASES_DOMINIO).flatMap(([c, als]) => als.map((a) => [a, c] as const)),
);

/**
 * Domínio canônico de um slug do banco, ou `null` (não mapeado). Regra única:
 * severidade (aqui), perigo/consequência (`mteParaDim`) e medidas usam esta
 * função. Só aceita aliases explícitos — nada por dedução.
 */
export function dimensaoCanonica(dimId: string): string | null {
  return CANONICO_POR_ALIAS.get(normalizarSlug(dimId)) ?? null;
}

/**
 * Severidade da dimensão, ou `null` para domínio não mapeado.
 *
 * Domínio não mapeado não tem perigo nem consequência identificados; dar a ele
 * um S seria classificar pela matriz um risco que ninguém identificou. Fica
 * "avaliação técnica pendente" até o responsável técnico enquadrá-lo
 * (revisão técnica do PR #52 — antes recebia S padrão 3, depois 4).
 */
export function severidadeDaDimensao(dimId: string): Nivel | null {
  const c = dimensaoCanonica(dimId);
  return c ? (SEVERIDADE_DIM[c] ?? null) : null;
}

/**
 * Domínios só DESCRITIVOS: resultado do questionário, nunca perigo
 * ocupacional (decisão do responsável técnico — nomenclatura do Guia MTE).
 * Não têm S, não geram linha de inventário nem de plano.
 */
const DOMINIOS_DESCRITIVOS = new Set(["saude", "personalidade"]);

export function dominioDescritivo(dimId: string): boolean {
  const c = dimensaoCanonica(dimId);
  return c !== null && DOMINIOS_DESCRITIVOS.has(c);
}

/** Domínio com a estrutura do questionário aplicado (perguntas e textos). */
export type DimRef = { id: string; questions: ReadonlyArray<{ id: string; text: string }> };

/**
 * Itens que sustentam o enquadramento de Interface trabalho-indivíduo em
 * "Excesso de demandas no trabalho (sobrecarga)": interferência do trabalho
 * na vida pessoal / invasão do tempo pessoal, identificados pelo TEXTO
 * aprovado (no questionário padrão, os itens i2 e i3). O i1 ("Quão satisfeito
 * você está com o seu trabalho…") mede satisfação geral e NÃO sustenta.
 * Instrumento próprio com outra redação: acrescentar aqui só depois de
 * conferido pelo responsável técnico.
 */
export const ITENS_INTERFACE_SOBRECARGA: ReadonlyArray<{ codigo: string; texto: string }> = [
  {
    codigo: "i2",
    texto: "Você sente que o trabalho consome energia que faria falta para a vida pessoal?",
  },
  {
    codigo: "i3",
    texto: "Você sente que o trabalho exige tempo que faria falta para a vida pessoal?",
  },
  {
    codigo: "14A",
    texto:
      "Você sente que o seu trabalho consome tanto sua energia que ele tem um efeito negativo na sua vida particular?",
  },
  {
    codigo: "14B",
    texto:
      "Você sente que o seu trabalho ocupa tanto tempo que ele tem um efeito negativo na sua vida particular?",
  },
];

const normTexto = (t: string) =>
  (t || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/**
 * Itens do domínio que correspondem à interferência do trabalho na vida
 * pessoal. Decide o TEXTO da pergunta, não o código: questionários próprios e
 * versões editáveis podem reaproveitar "i2"/"i3" com outro conteúdo.
 */
export function itensInterfaceCorrespondentes(dim: Pick<DimRef, "questions">) {
  const textos = new Set(ITENS_INTERFACE_SOBRECARGA.map((i) => normTexto(i.texto)));
  return dim.questions.filter((q) => textos.has(normTexto(q.text)));
}

export type MotivoSemClassificacao = "descritivo" | "nao_mapeado" | "sem_itens_correspondentes";

/** Por que o domínio não tem classificação P×S, ou `null` se tem. */
export function motivoSemClassificacao(dim: DimRef): MotivoSemClassificacao | null {
  if (dominioDescritivo(dim.id)) return "descritivo";
  const c = dimensaoCanonica(dim.id);
  if (!c || SEVERIDADE_DIM[c] === undefined) return "nao_mapeado";
  if (c === "interface" && itensInterfaceCorrespondentes(dim).length === 0)
    return "sem_itens_correspondentes";
  return null;
}

/**
 * Severidade do domínio NO QUESTIONÁRIO APLICADO: a do catálogo, mas `null`
 * quando o domínio não é enquadrável (descritivo, não mapeado ou Interface
 * sem itens de interferência na vida pessoal). Regra única de telas, PGR e
 * AEP — nenhum deles classifica Interface só pelo código ou pelo percentual.
 */
export function severidadeEfetiva(dim: DimRef): Nivel | null {
  return motivoSemClassificacao(dim) ? null : severidadeDaDimensao(dim.id);
}

/** Texto de domínio sem classificação P×S, conforme o motivo. */
export function rotuloSemClassificacao(dim: DimRef): string {
  const m = motivoSemClassificacao(dim);
  if (m === "descritivo") return "Indicador descritivo — sem P×S";
  if (m === "sem_itens_correspondentes") return "Sem itens correspondentes — sem P×S";
  return "Avaliação técnica pendente";
}

/** Rótulo de domínio sem classificação P×S (não mapeado). */
export const AVALIACAO_PENDENTE = "AVALIAÇÃO PENDENTE" as const;

// DIM_META saiu daqui. Era uma QUARTA tabela de domínio » agente » danos, e
// a única que ninguém havia revisado contra o Guia MTE: trazia "Burnout",
// "doenças psicossomáticas", "insônia", "ansiedade", "conflitos
// interpessoais" — agravos que a listagem oficial não contém — na coluna
// POSSÍVEIS DANOS da tela do relatório. A tela passa a chamar `mteParaDim`,
// a mesma função que monta o Inventário do PDF.

export function probFromScorePct(pct: number): Nivel {
  if (pct >= 81) return 5;
  if (pct >= 61) return 4;
  if (pct >= 41) return 3;
  if (pct >= 21) return 2;
  return 1;
}

/**
 * Faixas de percentual → P, derivadas da própria `probFromScorePct` (varre
 * 0–100), para o relatório nunca imprimir cortes diferentes dos calculados.
 * O percentual do domínio é arredondado para inteiro antes da conversão.
 */
export function faixasProbabilidade(): { p: Nivel; min: number; max: number }[] {
  const out: { p: Nivel; min: number; max: number }[] = [];
  for (let pct = 0; pct <= 100; pct++) {
    const p = probFromScorePct(pct);
    const ult = out[out.length - 1];
    if (ult && ult.p === p) ult.max = pct;
    else out.push({ p, min: pct, max: pct });
  }
  return out;
}

export type FaixaPxS = "TRIVIAL" | "TOLERÁVEL" | "MODERADO" | "SUBSTANCIAL" | "INTOLERÁVEL";

export type FaixaCriticidade = "BAIXO" | "MÉDIO" | "ALTO";

export const NOTA_TRIAGEM_PRELIMINAR =
  "Triagem psicossocial preliminar baseada exclusivamente nas percepções do questionário " +
  "(0–49% BAIXO · 50–79% MÉDIO · 80–100% ALTO). A probabilidade ocupacional (P), a severidade " +
  "confirmada (S) e a classificação P×S definitiva dependem da avaliação em campo das exigências " +
  "reais da atividade, controles existentes e confirmação dos perigos (NR-01 item 1.5.4 / Guia MTE).";

/**
 * Critérios internos de Probabilidade (P1–P5) para avaliação ocupacional (Parte 7).
 * Metodologia interna da organização compatível com a NR-01 — NÃO constitui
 * escala numérica imposta pelo MTE e NÃO deve ser derivada do % do questionário.
 */
export const CRITERIOS_PROBABILIDADE_INTERNA: Readonly<
  Record<
    Nivel,
    {
      nivel: Nivel;
      titulo: string;
      criterio: string;
    }
  >
> = {
  1: {
    nivel: 1,
    titulo: "P1 — Muito baixa",
    criterio:
      "Exposição eventual ou controlada, com exigências organizacionais compatíveis e medidas de prevenção implementadas e comprovadamente eficazes.",
  },
  2: {
    nivel: 2,
    titulo: "P2 — Baixa",
    criterio:
      "Exposição pontual ou intermitente de baixa intensidade, com controles existentes implementados que mitigam significativamente a ocorrência de falhas.",
  },
  3: {
    nivel: 3,
    titulo: "P3 — Média",
    criterio:
      "Exposição intermitente ou recorrente às exigências identificadas, com controles parcialmente implementados ou sem comprovação plena de eficácia.",
  },
  4: {
    nivel: 4,
    titulo: "P4 — Alta",
    criterio:
      "Exposição habitual na rotina de trabalho, com exigências elevadas e controles ausentes, insuficientes ou com falhas identificadas.",
  },
  5: {
    nivel: 5,
    titulo: "P5 — Muito alta",
    criterio:
      "Exposição contínua e intensa às exigências críticas, sem controles eficazes ou com exposição grave evidenciada em campo.",
  },
};

/**
 * Escala detalhada de Severidade (S1–S5 — Parte 8).
 * Vinculada exclusivamente à magnitude das consequências plausíveis do perigo:
 * não depende da quantidade de respondentes, do % do questionário nem de controles.
 */
export const ESCALA_SEVERIDADE_DETALHADA: Readonly<
  Record<
    Nivel,
    {
      nivel: Nivel;
      titulo: string;
      descritor: string;
    }
  >
> = {
  1: {
    nivel: 1,
    titulo: "S1 — Leve",
    descritor:
      "Desconforto transitório ou incômodo organizacional leve, sem repercussão clínica relevante nem afastamento.",
  },
  2: {
    nivel: 2,
    titulo: "S2 — Moderada",
    descritor:
      "Fadiga mental moderada ou desgaste reversível com ajustes organizacionais, sem incapacidade funcional.",
  },
  3: {
    nivel: 3,
    titulo: "S3 — Significativa",
    descritor:
      "Estresse ocupacional persistente ou agravo funcional reversível com potencial de afastamento temporário.",
  },
  4: {
    nivel: 4,
    titulo: "S4 — Grave",
    descritor:
      "Transtorno mental relacionado ao trabalho, DORT ou agravo com afastamento prolongado ou impacto severo à saúde.",
  },
  5: {
    nivel: 5,
    titulo: "S5 — Muito grave",
    descritor:
      "Adoecimento grave com incapacidade permanente, evento traumático severo ou violência de alto impacto à integridade.",
  },
};

export type ClassificacaoRiscoCompleta = {
  /** Risco inerente estimado sem considerar os controles existentes. */
  riscoSemControles: ReturnType<typeof classifyRisco> | null;
  /** Risco atual considerando os controles existentes verificados e sua eficácia. */
  riscoAtual: ReturnType<typeof classifyRisco>;
  /** Risco residual projetado após novas medidas (quando aplicável). */
  riscoResidual: ReturnType<typeof classifyRisco> | null;
  inconsistencias: string[];
};

/**
 * Calcula risco sem controles, risco atual e risco residual mantendo
 * integridade entre P, S e a eficácia comprovada dos controles existentes.
 */
export function classificarRiscoCompleto(params: {
  probSemControles?: Nivel | null;
  probAtual: Nivel;
  sev: Nivel;
  probResidual?: Nivel | null;
  sevResidual?: Nivel | null;
  permiteReducaoPorControles?: boolean;
}): ClassificacaoRiscoCompleta {
  const inconsistencias: string[] = [];
  const riscoAtual = classifyRisco(params.probAtual, params.sev);
  const riscoSemControles = params.probSemControles
    ? classifyRisco(params.probSemControles, params.sev)
    : null;
  const riscoResidual =
    params.probResidual != null
      ? classifyRisco(params.probResidual, params.sevResidual ?? params.sev)
      : null;

  if (
    params.probSemControles != null &&
    params.probAtual < params.probSemControles &&
    params.permiteReducaoPorControles === false
  ) {
    inconsistencias.push(
      "Probabilidade atual inferior à probabilidade sem controles sem nenhum controle implementado/comprovado.",
    );
  }
  if (
    params.sevResidual != null &&
    params.sevResidual < params.sev
  ) {
    inconsistencias.push(
      "A severidade potencial do dano não deve ser reduzida apenas pela existência de controles administrativos ou organizacionais.",
    );
  }

  return {
    riscoSemControles,
    riscoAtual,
    riscoResidual,
    inconsistencias,
  };
}

/**
 * Criticidade psicossocial do questionário (triagem em 3 faixas, idêntica à seção 06 do AEP):
 *   0–49% = BAIXO · 50–79% = MÉDIO · 80–100% = ALTO.
 * NÃO constitui probabilidade ocupacional (P) nem classificação definitiva P×S.
 */
export function criticidadeFromScorePct(pct: number): {
  label: FaixaCriticidade;
  faixa: string;
  color: string;
  texto: string;
  soft: string;
} {
  if (pct >= 80) {
    return {
      label: "ALTO",
      faixa: "80–100%",
      color: "#dc2626",
      texto: "#ffffff",
      soft: "bg-destructive/15 text-destructive border border-destructive/30",
    };
  }
  if (pct >= 50) {
    return {
      label: "MÉDIO",
      faixa: "50–79%",
      color: "#eab308",
      texto: "#1f2937",
      soft: "bg-yellow-100 text-yellow-800 border border-yellow-300 dark:bg-yellow-500/15 dark:text-yellow-300 dark:border-yellow-500/30",
    };
  }
  return {
    label: "BAIXO",
    faixa: "0–49%",
    color: "#22c55e",
    texto: "#1f2937",
    soft: "bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
  };
}

export const FAIXAS_CRITICIDADE = [
  criticidadeFromScorePct(25),
  criticidadeFromScorePct(60),
  criticidadeFromScorePct(90),
];

/**
 * Faixa da matriz 5×5 — NR-01 / AIHA / ISO 31000, faixas não-sobrepostas:
 *   1–3 TRIVIAL · 4–8 TOLERÁVEL · 9–12 MODERADO · 13–15 SUBSTANCIAL · 16–25 INTOLERÁVEL
 *
 * Os cortes ficam SÓ aqui. Estavam repetidos em `empresa-stats.classifyRisco`
 * e em `aep-data.nivel5FromValor`; eram iguais por coincidência mantida à mão.
 */
export function faixaPxS(valor: number): FaixaPxS {
  if (valor >= 16) return "INTOLERÁVEL";
  if (valor >= 13) return "SUBSTANCIAL";
  if (valor >= 9) return "MODERADO";
  if (valor >= 4) return "TOLERÁVEL";
  return "TRIVIAL";
}

// Apresentação em classes Tailwind (telas). A variante em hexadecimal, para
// gráficos, fica em `empresa-stats.classifyRisco` — mesma faixa, outro meio.
const ESTILO_FAIXA: Record<FaixaPxS, { cls: string; soft: string }> = {
  INTOLERÁVEL: {
    cls: "bg-destructive text-destructive-foreground",
    soft: "bg-destructive/15 text-destructive border border-destructive/30",
  },
  SUBSTANCIAL: {
    cls: "bg-orange-500 text-white",
    soft: "bg-orange-100 text-orange-800 border border-orange-300 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30",
  },
  MODERADO: {
    cls: "bg-yellow-400 text-yellow-950",
    soft: "bg-yellow-100 text-yellow-800 border border-yellow-300 dark:bg-yellow-500/15 dark:text-yellow-300 dark:border-yellow-500/30",
  },
  TOLERÁVEL: {
    cls: "bg-emerald-500 text-white",
    soft: "bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
  },
  TRIVIAL: {
    cls: "bg-emerald-300 text-emerald-950",
    soft: "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-400/10 dark:text-emerald-200 dark:border-emerald-400/30",
  },
};

const ESTILO_PENDENTE = {
  cls: "bg-muted text-muted-foreground",
  soft: "bg-muted text-muted-foreground border border-border",
};

/** P×S; sem severidade (domínio não mapeado) → avaliação pendente, nível 0. */
export function classifyRisco(
  p: Nivel,
  s: Nivel | null,
): { nivel: number; label: FaixaPxS | typeof AVALIACAO_PENDENTE; cls: string; soft: string } {
  if (s === null) return { nivel: 0, label: AVALIACAO_PENDENTE, ...ESTILO_PENDENTE };
  const r = p * s;
  const label = faixaPxS(r);
  return { nivel: r, label, ...ESTILO_FAIXA[label] };
}

import type { DIMENSIONS } from "./copsoq";
export type ApuLinha = {
  dim: (typeof DIMENSIONS)[number];
  score: number;
  prob: Nivel | null;
  sev: Nivel | null;
  risco: ReturnType<typeof classifyRisco>;
  avaliacaoOcupacionalConfirmada: boolean;
  n: number;
};

/**
 * Linha da apuração (telas do admin). `n` = respostas válidas DO DOMÍNIO.
 * Sem avaliação ocupacional confirmada em campo, `prob` permanece `null` e
 * `risco` permanece como "Avaliação pendente" (não converte % em P).
 */
export function linhaApuracao(
  dim: (typeof DIMENSIONS)[number],
  score: number,
  nResp: number,
  avaliacaoConfirmada?: { prob: Nivel; sev?: Nivel | null },
): ApuLinha {
  const confirmada = Boolean(avaliacaoConfirmada);
  const sev =
    confirmada && avaliacaoConfirmada?.sev !== undefined
      ? avaliacaoConfirmada.sev
      : severidadeEfetiva(dim);
  const prob = confirmada && avaliacaoConfirmada ? avaliacaoConfirmada.prob : null;
  const risco = confirmada && prob !== null ? classifyRisco(prob, sev) : classifyRisco(1, null);
  return { dim, score, prob, sev, risco, avaliacaoOcupacionalConfirmada: confirmada, n: nResp };
}

/** Textos das células da apuração: sem respostas e pendente não viram faixa nem P×S. */
export function celulasApuracao(l: ApuLinha): {
  pct: string;
  p: string;
  s: string;
  sRef: string;
  nivel: string;
  semRespostas: boolean;
  pendente: boolean;
} {
  if (l.n === 0)
    return {
      pct: "Sem respostas",
      p: "—",
      s: "—",
      sRef: "—",
      nivel: "—",
      semRespostas: true,
      pendente: false,
    };
  if (l.sev === null)
    return {
      pct: `${l.score}%`,
      p: "—",
      s: "—",
      sRef: "—",
      nivel: rotuloSemClassificacao(l.dim),
      semRespostas: false,
      pendente: true,
    };
  return {
    pct: `${l.score}%`,
    p: l.avaliacaoOcupacionalConfirmada && l.prob !== null ? String(l.prob) : "—",
    s: l.avaliacaoOcupacionalConfirmada && l.sev !== null ? String(l.sev) : "—",
    sRef: String(l.sev),
    nivel: l.avaliacaoOcupacionalConfirmada ? l.risco.label : "Pendente em campo",
    semRespostas: false,
    pendente: false,
  };
}

export type LinhaSetor = {
  setor: string;
  ges?: string | null;
  setorBruto?: string;
  n: number;
  porDim: {
    dimId: string;
    dimTitle: string;
    score: number;
    sev: import("./recomendacoes").Severidade;
    /** Respostas válidas do domínio no setor (0 = sem dados, não 0%). */
    nResp: number;
  }[];
};
