// =====================================================================
// AEP — Builder de dados consolidados para o Relatório Técnico Premium
// (PDF / Word / Excel). Mantém toda a regra de negócio em um único lugar.
// =====================================================================

import type { ContagemVersoes } from "@/lib/versoes-respostas";
import {
  DIMENSIONS,
  DOMINIOS_REFERENCIA,
  dimensionRiskScoreOuNulo,
  indicadoresComplementaresDoQuestionario,
  perguntasIndicadorPrincipal,
  type Dimension,
  type IndicadorComplementarQuestionario,
} from "@/lib/copsoq";
import {
  ESCALA_SEVERIDADE,
  dimensaoCanonica,
  dominioDescritivo,
  ITENS_INTERFACE_SOBRECARGA,
  itensInterfaceCorrespondentes,
  severidadeEfetiva,
  type DimRef,
  probFromScorePct,
  severidadeDaDimensao,
  type Nivel,
} from "@/lib/risco-matriz";
import type { Resposta } from "@/lib/storage";
import type { Empresa } from "@/lib/empresas";
import type { Perigo } from "@/lib/aep-catalogo";
import {
  dominiosDoGrupo,
  itensForaDoRisco,
  perigosDoGrupo,
  relatosOfensivos,
  semPerigosOfensivos,
  type LinhaPerigo,
} from "@/lib/aep-calculo";

/** Respostas que possuem setor preenchido mas estão sem função/cargo. */
export function respostasSemFuncao(rs: Resposta[]): Resposta[] {
  return rs.filter((r) => (r.setor?.trim() || "") !== "" && (r.cargo?.trim() || "") === "");
}

// =====================================================================
// GES (Grupo de Exposição Similar) — chaveamento, formatação e validação
// =====================================================================
export const MSG_RELATORIO_GES_BLOQUEADO =
  "Relatório bloqueado: o agrupamento por GES não foi aplicado corretamente.";

function normalizarChaveGes(v: string): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

/** Mapa { "<codigoEmpresa lower>|<setor normalizado>": "<ges>" }. */
export type GesMap = Record<string, string>;

export function gesMapKey(codigoEmpresa: string, setor: string): string {
  return `${(codigoEmpresa ?? "").trim().toLowerCase()}|${normalizarChaveGes(setor)}`;
}

export function lookupGes(codigoEmpresa: string, setor: string, gesMap?: GesMap): string | null {
  if (!gesMap) return null;
  const key = gesMapKey(codigoEmpresa, setor);
  const v = gesMap[key];
  if (v && v.trim()) return v.trim();

  // Fallback defensivo para dados antigos com chave sem normalização ou variação de caixa/acentos.
  const setorNorm = normalizarChaveGes(setor);
  const matches = Object.entries(gesMap).filter(([k]) => k.endsWith(`|${setorNorm}`));
  if (matches.length === 1) return matches[0][1]?.trim() || null;
  return null;
}

/** Formata "GES 08" (zero-padding 2 dígitos quando numérico). */
export function formatGes(ges: string | null | undefined): string {
  if (!ges) return "";
  const t = String(ges).trim();
  if (!t) return "";
  if (/^\d+$/.test(t)) return `GES ${t.padStart(2, "0")}`;
  // Cadastro que já traz o prefixo ("GES 01", "ges-3"): não repetir. Antes o
  // PDF imprimia "GES GES 01 — Produção" em todas as tabelas.
  const jaTem = /^ges(?:[\s\-_:.]+|(?=\d)|$)(.*)$/i.exec(t); // não pega "Gestão"
  if (jaTem) {
    const resto = jaTem[1].trim();
    if (!resto) return "GES";
    return /^\d+$/.test(resto) ? `GES ${resto.padStart(2, "0")}` : `GES ${resto}`;
  }
  return `GES ${t}`;
}

/** Rótulo "GES 08 — ALMOXARIFADO" (omite "GES …" quando ausente). */
export function formatSetorLabel(setor: string, ges?: string | null): string {
  const s = (setor ?? "").trim();
  const g = formatGes(ges);
  return g ? `${g} — ${s}` : s;
}

export type ValidacaoGes = {
  semGes: Array<{ codigo: string; setor: string }>;
  duplicados: Array<{ codigo: string; ges: string; setores: string[] }>;
};

/** Detecta respostas sem GES vinculado e GES duplicado em setores diferentes. */
export function validarSetorGes(respostas: Resposta[], gesMap?: GesMap): ValidacaoGes {
  const semGesSeen = new Set<string>();
  const semGes: ValidacaoGes["semGes"] = [];
  const dupMap = new Map<string, Set<string>>();
  respostas.forEach((r) => {
    const setor = r.setor?.trim();
    if (!setor) return;
    const codigo = (r.codigoEmpresa ?? "").trim();
    const ges = lookupGes(codigo, setor, gesMap);
    if (!ges) {
      const k = gesMapKey(codigo, setor);
      if (!semGesSeen.has(k)) {
        semGesSeen.add(k);
        semGes.push({ codigo, setor });
      }
    } else {
      const k = `${codigo.toLowerCase()}|${formatGes(ges).toUpperCase()}`;
      if (!dupMap.has(k)) dupMap.set(k, new Set());
      dupMap.get(k)!.add(setor);
    }
  });
  const duplicados: ValidacaoGes["duplicados"] = [];
  dupMap.forEach((setores, k) => {
    if (setores.size > 1) {
      const [codigo, ges] = k.split("|");
      duplicados.push({ codigo, ges, setores: [...setores].sort() });
    }
  });
  return { semGes, duplicados };
}

/**
 * Menor e maior data de resposta do recorte, em dd/mm/aaaa.
 *
 * É a data em que a avaliação REALMENTE aconteceu. Ignora respostas cujo
 * `criadoEm` não é uma data legível em vez de deixá-las virar "Invalid Date"
 * e contaminar o intervalo.
 */
export function periodoDeColeta(respostas: Resposta[]): { inicio?: string; fim?: string } {
  const ts = respostas.map((r) => new Date(r.criadoEm).getTime()).filter((t) => Number.isFinite(t));
  if (ts.length === 0) return {};
  const fmt = (t: number) => new Date(t).toLocaleDateString("pt-BR");
  return { inicio: fmt(Math.min(...ts)), fim: fmt(Math.max(...ts)) };
}

// ----- Probabilidade (1..5) baseada no % de respostas críticas -----
/** P pelo percentual — mesma função das telas (`risco-matriz`), fonte única. */
export function probabilidadeFromPct(pct: number): 1 | 2 | 3 | 4 | 5 {
  return probFromScorePct(pct);
}

export const PROB_LABEL: Record<number, string> = {
  1: "Baixa",
  2: "Moderada",
  3: "Significativa",
  4: "Alta",
  5: "Muito alta",
};

// ----- Severidade por fator (1..5) — assédio/violência/discriminação = 5 -----
// Era uma TERCEIRA cópia da mesma tabela (as outras em `risco-matriz.ts` e
// `empresa-stats.ts`). Agora é só um apelido da tabela única: o PDF e as telas
// não têm mais como discordar sobre a severidade da mesma dimensão.
export { SEVERIDADE_DIM as SEVERIDADE_FATOR } from "@/lib/risco-matriz";

export const SEV_LABEL: Record<number, string> = {
  1: "Leve",
  2: "Baixa",
  3: "Moderada",
  4: "Alta",
  5: "Crítica",
};

// ----- Classificação Risco = P x S (Matriz 5x5 — NR-01 / AIHA / ISO 31000) -----
// Faixas oficiais (não-sobrepostas):
//   1–3  TRIVIAL       (verde claro)
//   4–8  TOLERÁVEL     (verde)
//   9–12 MODERADO      (amarelo)
//   13–15 SUBSTANCIAL  (laranja)
//   16–25 INTOLERÁVEL  (vermelho)
export type NivelRisco = "Baixo" | "Médio" | "Alto" | "Crítico";
export type Nivel5 = "TRIVIAL" | "TOLERÁVEL" | "MODERADO" | "SUBSTANCIAL" | "INTOLERÁVEL";

export type ClassRisco = {
  valor: number;
  nivel: NivelRisco; // mantido p/ compatibilidade (interpretações por dimensão)
  nivel5: Nivel5; // classificação oficial 5-níveis exibida no sistema
  cor: [number, number, number]; // RGB (cor oficial do nível 5)
  acao: string;
};

export const NIVEL5_COR: Record<Nivel5, [number, number, number]> = {
  TRIVIAL: [134, 239, 172], // verde claro
  TOLERÁVEL: [34, 197, 94], // verde
  MODERADO: [234, 179, 8], // amarelo
  SUBSTANCIAL: [249, 115, 22], // laranja
  INTOLERÁVEL: [220, 38, 38], // vermelho
};

/**
 * Cor do TEXTO sobre `NIVEL5_FILL` (tons 700/800 da mesma cor). `NIVEL5_COR`
 * é a cor do nível (marcadores); como texto sobre o fundo claro dava de 1,3:1 a
 * 4:1 e sumia na impressão em preto e branco. Estes dão 4,6:1 a 6,4:1 (WCAG AA).
 */
export const NIVEL5_TEXTO: Record<Nivel5, [number, number, number]> = {
  TRIVIAL: [21, 128, 61],
  TOLERÁVEL: [22, 101, 52],
  MODERADO: [133, 77, 14],
  SUBSTANCIAL: [154, 52, 18],
  INTOLERÁVEL: [185, 28, 28],
};

export const NIVEL5_FILL: Record<Nivel5, [number, number, number]> = {
  TRIVIAL: [220, 252, 231],
  TOLERÁVEL: [187, 247, 208],
  MODERADO: [254, 249, 195],
  SUBSTANCIAL: [255, 237, 213],
  INTOLERÁVEL: [254, 226, 226],
};

export const NIVEL5_FAIXA: Record<Nivel5, string> = {
  TRIVIAL: "1 - 3",
  TOLERÁVEL: "4 - 8",
  MODERADO: "9 - 12",
  SUBSTANCIAL: "13 - 15",
  INTOLERÁVEL: "16 - 25",
};

export function nivel5FromValor(v: number): Nivel5 {
  if (v <= 3) return "TRIVIAL";
  if (v <= 8) return "TOLERÁVEL";
  if (v <= 12) return "MODERADO";
  if (v <= 15) return "SUBSTANCIAL";
  return "INTOLERÁVEL";
}

// Mapeamento 5→4 para preservar textos interpretativos por dimensão
export function nivel4From5(n5: Nivel5): NivelRisco {
  if (n5 === "INTOLERÁVEL") return "Crítico";
  if (n5 === "SUBSTANCIAL") return "Alto";
  if (n5 === "MODERADO") return "Médio";
  return "Baixo"; // TRIVIAL + TOLERÁVEL
}

// ----- Classificação Psicossocial pelo PERCENTUAL (não pela matriz P×S) -----
// Regra oficial do sistema — TRÊS faixas:
//   0% – 49%   = Baixo
//   50% – 79%  = Médio
//   80% – 100% = Alto
//
// Estas faixas são as que o relatório imprime na Metodologia (4.2) e na
// seção de Resultado do questionário. Antes havia uma quarta faixa
// ("Crítico", ≥85%) que existia só no código: o documento nunca a declarou,
// e os cortes divergiam do texto impresso (34% virava MÉDIO num documento
// que dizia BAIXO até 33%... e ALTO a partir de 67% num que não previa isso).
// Código e documento passam a dizer a mesma coisa. `NivelRisco` mantém
// "Crítico" porque outros consumidores do tipo ainda o usam; esta função
// simplesmente não o emite.
export function classifPsicoFromPct(pct: number): NivelRisco {
  if (pct >= 80) return "Alto";
  if (pct >= 50) return "Médio";
  return "Baixo";
}

export function classificarRisco(p: number, s: number): ClassRisco {
  const v = p * s;
  const n5 = nivel5FromValor(v);
  const nivel = nivel4From5(n5);
  const acaoMap: Record<Nivel5, string> = {
    TRIVIAL: "Nenhuma ação necessária",
    TOLERÁVEL: "Monitoramento",
    MODERADO: "Controle adicional, se viável",
    SUBSTANCIAL: "Controle necessário",
    INTOLERÁVEL: "Ação imediata ou interrupção da atividade",
  };
  return { valor: v, nivel, nivel5: n5, cor: NIVEL5_COR[n5], acao: acaoMap[n5] };
}

// ----- Linha consolidada por fator psicossocial -----
export type LinhaFator = {
  dim: Dimension;
  scorePct: number; // % geral de criticidade
  prob: number; // 1..5
  sev: number; // 1..5 (0 quando pendente)
  /**
   * Sem enquadramento em um dos 13 fatores do Guia (Saúde e bem-estar,
   * domínio não mapeado ou Interface sem itens correspondentes): fica fora do
   * inventário, do plano, do ranking e das contagens.
   */
  pendente: boolean;
  /** Motivo de não haver enquadramento; `null` quando enquadrado. */
  semEnquadramento: MotivoSemEnquadramento | null;
  risco: ClassRisco;
  classifPsico: NivelRisco; // classificação psicossocial pelo percentual (independe da matriz P×S)
  n: number; // respondentes
};

/** Tem respostas e classificação P×S (domínio mapeado). */
export function classificavel(f: LinhaFator): boolean {
  return f.n > 0 && !f.pendente;
}

// ----- Linha por GES / Setores -----
export type FuncaoAgg = { funcao: string; n: number };
export type LinhaSetorAep = {
  setor: string;
  ges: string | null; // GES vinculado (quando cadastrado)
  label: string; // "GES 08 — ALMOXARIFADO" ou apenas o nome
  codigoEmpresa: string; // primeiro código de empresa do bucket
  n: number;
  funcoes: FuncaoAgg[]; // funções/cargos do setor com contagem
  fatores: LinhaFator[];
  /**
   * Fator de maior risco P×S do GES. `null` quando nenhum domínio respondido é
   * mapeado: o GES fica em avaliação técnica pendente, sem faixa de risco.
   */
  fatorPrincipal: LinhaFator | null;
  riscoMaior: ClassRisco | null; // maior risco do setor (null = pendente)
  /**
   * Preenchido no grupo "Demais setores agrupados": os GES com menos de 3
   * respostas que foram somados para ter resultado sem identificar ninguém.
   */
  agrupados?: Array<{ ges: string | null; setor: string; label: string }>;
};

// ----- Texto interpretativo automático (genérico, por nível) -----
export function textoInterpretacao(nivel: NivelRisco): string {
  switch (nivel) {
    case "Baixo":
      return "O fator avaliado apresentou resultado classificado como BAIXO. Recomenda-se manter o monitoramento periódico, preservar as boas práticas existentes e acompanhar possíveis alterações nas condições de trabalho.";
    case "Médio":
      return "O fator avaliado apresentou resultado classificado como MÉDIO. Recomenda-se elaborar medidas preventivas, acompanhar a evolução do indicador e incluir ações no planejamento do GRO/PGR, evitando agravamento do cenário.";
    case "Alto":
      return "O fator avaliado apresentou resultado classificado como ALTO. Recomenda-se priorizar ações preventivas e corretivas, definir responsáveis, prazos e indicadores de acompanhamento. O fator deve ser registrado no inventário de riscos e acompanhado no plano de ação.";
    case "Crítico":
      return "O fator avaliado apresentou resultado classificado como CRÍTICO. Recomenda-se adoção imediata de medidas de controle, investigação complementar, envolvimento da liderança, RH, SST e, quando necessário, profissionais especializados. Situações envolvendo assédio, violência ou dano grave devem seguir procedimento específico de apuração, proteção e encaminhamento.";
  }
}

// ----- Interpretação técnica profunda por fator (estilo consultoria) -----
// Combina o id da dimensão (COPSOQ) com o nível de risco para gerar
// um parágrafo técnico-executivo específico — não genérico.
const INTERPRETACAO_FATOR: Record<string, Record<NivelRisco, string>> = {
  demandas: {
    Baixo:
      "Os indicadores apontam carga de trabalho percebida como compatível com os recursos disponíveis. Recomenda-se preservar o equilíbrio entre demandas quantitativas, cognitivas e emocionais, monitorando picos sazonais e mudanças organizacionais.",
    Médio:
      "Os resultados sinalizam percepção moderada de sobrecarga, com indícios de pressão temporal e acúmulo de tarefas em parte da população avaliada. Recomenda-se mapear gargalos por setor/função, revisar dimensionamento de equipe e definir critérios claros de priorização.",
    Alto: "Os resultados indicam percepção elevada de sobrecarga ocupacional, associada a excesso de demandas, pressão temporal e incompatibilidade entre exigências e recursos disponíveis. O cenário pode contribuir para fadiga mental, estresse ocupacional e aumento da probabilidade de afastamentos. Recomenda-se intervenção prioritária com redesenho de processos, redistribuição de carga e pactuação de metas realistas.",
    Crítico:
      "Os indicadores revelam sobrecarga ocupacional crítica, com forte risco de adoecimento mental, queda de produtividade e aumento expressivo de afastamentos. Recomenda-se ação imediata: revisão emergencial do dimensionamento, suspensão temporária de demandas não essenciais, avaliação clínica/ocupacional dos trabalhadores expostos e registro do fator com prioridade máxima no inventário do PGR.",
  },
  organizacao: {
    Baixo:
      "A organização do trabalho é percebida como clara, com autonomia adequada e papéis bem definidos. Manter práticas de comunicação, governança e participação dos trabalhadores nas decisões.",
    Médio:
      "Foram identificados sinais moderados de baixa autonomia, ambiguidade de papéis ou comunicação organizacional insuficiente. Recomenda-se revisar fluxos decisórios, clarificar responsabilidades e ampliar canais de escuta.",
    Alto: "Os resultados indicam fragilidade significativa na organização do trabalho, com percepção de baixa autonomia, falta de previsibilidade e ambiguidade de papéis. Esse cenário favorece estresse, ansiedade e desengajamento. Recomenda-se intervenção prioritária junto à liderança, com revisão de processos decisórios, descrições de cargo e governança.",
    Crítico:
      "A organização do trabalho apresenta-se crítica, com possível desorganização sistêmica, baixa autonomia e ausência de clareza de papéis em parcela relevante da população. Risco elevado de adoecimento coletivo e perda de talentos. Recomenda-se ação imediata da alta direção com plano de reestruturação organizacional acompanhado pelo SESMT/RH.",
  },
  relacoes: {
    Baixo:
      "As relações no ambiente de trabalho são percebidas como cooperativas e respeitosas, com bom suporte entre colegas e lideranças. Manter práticas de feedback, integração e desenvolvimento de liderança.",
    Médio:
      "Indícios moderados de fragilidade no suporte social, atritos pontuais ou falta de reconhecimento. Recomenda-se programas de desenvolvimento de liderança humanizada, mediação de conflitos e fortalecimento de cultura colaborativa.",
    Alto: "Os resultados apontam déficit relevante de apoio social no trabalho, com fragilidade no suporte de colegas e/ou lideranças, conflitos interpessoais e baixo reconhecimento. Esse cenário potencializa estresse, adoecimento mental e turnover. Recomenda-se intervenção prioritária com capacitação de lideranças, programas de reconhecimento e mediação estruturada de conflitos.",
    Crítico:
      "Cenário crítico de relações no trabalho, com forte percepção de ausência de apoio, conflitos não resolvidos e possível normalização de práticas inadequadas de liderança. Recomenda-se ação imediata: diagnóstico aprofundado por escuta qualificada, avaliação de denúncias e plano emergencial de desenvolvimento de lideranças.",
  },
  interface: {
    Baixo:
      "A interface trabalho-vida é percebida como saudável, com fronteiras respeitadas e baixa interferência do trabalho na vida pessoal. Manter políticas de desconexão e respeito a jornada.",
    Médio:
      "Sinais moderados de invasão do trabalho na vida pessoal (mensagens fora do expediente, dificuldade de desconectar). Recomenda-se formalizar política de desconexão e revisar práticas de comunicação assíncrona.",
    Alto: "Identificada percepção elevada de conflito trabalho-vida, com sobrecarga fora do expediente, dificuldade de desconexão e impacto sobre descanso e vida familiar. Risco aumentado de insônia, esgotamento e adoecimento. Recomenda-se intervenção prioritária com política formal de direito à desconexão, governança de jornada e revisão de práticas de liderança.",
    Crítico:
      "Conflito trabalho-vida em nível crítico, com forte invasão da vida pessoal pelo trabalho e potencial de adoecimento severo. Recomenda-se ação imediata: auditoria de jornada, suspensão de práticas de comunicação fora do expediente e plano de recuperação do equilíbrio trabalho-vida.",
  },
  saude: {
    Baixo:
      "Os indicadores de saúde, energia e sono apresentam-se estáveis. Manter ações de promoção da saúde mental, qualidade de vida e prevenção do esgotamento.",
    Médio:
      "Sinais moderados de fadiga, estresse persistente ou prejuízo no sono em parte da população. Recomenda-se ampliar ações de promoção da saúde mental, oferta de apoio psicológico e revisão de fatores organizacionais associados.",
    Alto: "Os resultados indicam comprometimento elevado da saúde mental e do bem-estar, com sinais de esgotamento, estresse persistente e prejuízo do sono. O cenário é compatível com risco aumentado de burnout, depressão e doenças psicossomáticas. Recomenda-se intervenção prioritária com programa de saúde mental, acesso facilitado a apoio psicológico e revisão das causas organizacionais.",
    Crítico:
      "Indicadores críticos de adoecimento mental coletivo, compatíveis com quadro de burnout instalado em parcela relevante dos trabalhadores. Recomenda-se ação imediata: avaliação clínica/ocupacional dos expostos, plano emergencial de saúde mental, revisão organizacional das causas e acompanhamento por equipe multiprofissional especializada.",
  },
  ofensivos: {
    Baixo:
      "Não foram identificados indícios relevantes de comportamentos ofensivos no recorte avaliado. Manter políticas de prevenção, canal de denúncias ativo e capacitação periódica conforme Lei 14.457/2022.",
    Médio:
      "Foram identificados indícios moderados de comportamentos ofensivos. Recomenda-se reforço imediato do canal de denúncias, comunicação institucional sobre tolerância zero e capacitação de lideranças.",
    Alto: "Os resultados indicam presença significativa de comportamentos ofensivos no ambiente de trabalho — possível assédio moral, sexual, violência e/ou discriminação. Cenário de alto impacto sobre saúde, dignidade e clima organizacional. Recomenda-se intervenção prioritária: apuração formal, proteção das pessoas envolvidas, comunicação institucional firme e plano estruturado de prevenção.",
    Crítico:
      "Cenário crítico com forte indicação de comportamentos ofensivos (assédio moral, assédio sexual, violência e/ou discriminação). Risco grave de adoecimento, judicialização e dano reputacional. Recomenda-se ação imediata da alta direção: apuração com sigilo e proteção das vítimas, medidas administrativas cabíveis, acionamento do Comitê/CIPA conforme Lei 14.457/2022 e plano corporativo de tolerância zero.",
  },
};

export function textoInterpretacaoFator(dimId: string, nivel: NivelRisco): string {
  return INTERPRETACAO_FATOR[dimId]?.[nivel] ?? textoInterpretacao(nivel);
}

// ----- Caracterização da exposição (duração / frequência / intensidade) -----
// Derivação técnica a partir da Probabilidade (1..5) e Severidade (1..5),
// alinhada ao Manual GRO/PGR (NR-01) — que exige caracterizar exposição
// considerando tempo, frequência e intensidade.
export function caracterizarExposicao(f: LinhaFator): {
  duracao: string;
  frequencia: string;
  intensidade: string;
  grupo: string;
} {
  const duracao =
    f.prob >= 4
      ? "Contínua / habitual"
      : f.prob >= 3
        ? "Prolongada"
        : f.prob >= 2
          ? "Intermitente"
          : "Esporádica";
  const frequencia =
    f.prob >= 4
      ? "Diária"
      : f.prob >= 3
        ? "Várias vezes por semana"
        : f.prob >= 2
          ? "Semanal / mensal"
          : "Eventual";
  const intensidade =
    f.sev >= 5
      ? "Crítica"
      : f.sev >= 4
        ? "Alta"
        : f.sev >= 3
          ? "Moderada"
          : f.sev >= 2
            ? "Baixa"
            : "Leve";
  const grupo = f.n > 0 ? `${f.n} trabalhador(es) avaliado(s)` : "—";
  return { duracao, frequencia, intensidade, grupo };
}

// ----- Medidas de prevenção existentes (estimativa por nível de risco) -----
// Quando não há dado registrado pela empresa, derivamos do nível de risco:
// risco crítico/alto → indica controle insuficiente; risco baixo → controles
// em operação. Coluna obrigatória no inventário segundo o Manual GRO/PGR.
export function medidasExistentesPadrao(nivel: NivelRisco): string {
  switch (nivel) {
    case "Baixo":
      return "Existentes / eficazes";
    case "Médio":
      return "Parciais — a fortalecer";
    case "Alto":
      return "Insuficientes — a implementar";
    case "Crítico":
      return "Inexistentes / ineficazes";
  }
}

// ----- Caracterização genérica de atividades/ambientes por setor -----
// Texto descritivo curto para apoiar a seção "Caracterização das atividades
// e ambientes de trabalho" (exigida pelo Manual GRO/PGR — descrever processos,
// ambientes e atividades). Quando não há cadastro específico, derivamos do nome.
export function caracterizarAtividadesAmbiente(setor: string): {
  atividade: string;
  ambiente: string;
  organizacao: string;
} {
  const s = setor.toLowerCase();
  if (/admin|financ|rh|jurid|contab|fiscal/.test(s))
    return {
      atividade: "Atividades administrativas, analíticas e de gestão",
      ambiente: "Escritório / posto fixo / trabalho com tela",
      organizacao: "Jornada padrão; metas analíticas; comunicação interna intensa",
    };
  if (/atend|client|comerc|venda|sac|call|suporte/.test(s))
    return {
      atividade: "Atendimento, relacionamento e suporte a clientes",
      ambiente: "Posto fixo com tela e telefonia / contato contínuo com público",
      organizacao: "Metas, scripts, fila de atendimento, pressão temporal",
    };
  if (/oper|produc|fabr|manuten|logist|expedic|almox|armaz/.test(s))
    return {
      atividade: "Atividades operacionais, produtivas e logísticas",
      ambiente: "Planta / chão de fábrica / áreas operacionais",
      organizacao: "Turnos, ritmo cadenciado, EPIs, metas de produção",
    };
  if (/ti|tecnolog|dev|infra|sistem|dados/.test(s))
    return {
      atividade: "Desenvolvimento, sustentação e gestão de tecnologia",
      ambiente: "Trabalho com tela / remoto ou híbrido",
      organizacao: "Sprints, plantão/on-call, comunicação assíncrona",
    };
  if (/lid|gest|diret|coord|gerenc|superv/.test(s))
    return {
      atividade: "Gestão de pessoas, decisão e governança",
      ambiente: "Múltiplos contextos / reuniões / deslocamentos",
      organizacao: "Responsabilidade ampliada, jornada elástica, pressão por resultado",
    };
  return {
    atividade: "Atividades inerentes ao setor avaliado",
    ambiente: "Posto de trabalho conforme rotina do setor",
    organizacao: "Organização do trabalho conforme práticas vigentes da empresa",
  };
}

// ----- Fatores específicos derivados (nomenclatura MTE / NR-01 / GRO-PGR) -----
// As categorias COPSOQ continuam a estrutura analítica do questionário e dos
// cálculos. No PDF técnico (inventário, exposição, plano de ação) usamos a
// nomenclatura específica esperada em auditoria — derivada de cada categoria.
export type FatorEspecifico = { nome: string; dano: string };

// FATORES_ESPECIFICOS, AGRAVOS_FIXOS, DESCRICAO_DOMINIO, agravosPara() e
// resultadoIdentificado() foram removidos daqui.
//
// Eram ~90 linhas que nada chamava: `resultadoIdentificado` não tinha nenhum
// consumidor, e ele era o único caminho até as outras quatro. Código morto
// seria motivo suficiente, mas o problema era o conteúdo: AGRAVOS_FIXOS
// listava agravos fora da listagem do Guia MTE sob o comentário "NUNCA livre:
// a IA apenas seleciona desta lista; não inventa diagnósticos" — afirmação
// que a própria tabela desmentia. Bastaria alguém religar essa função para o
// documento voltar a imprimir agravo que o Guia não traz.
//
// O que vale é MTE_MAPA, mais abaixo: transcrição literal das treze linhas.

// =====================================================================
// LISTAGEM DO GUIA MTE — Fatores de Riscos Psicossociais (NR-01)
//
// As colunas `perigo` e `consequencia` são TRANSCRIÇÃO LITERAL da tabela
// "Listagem exemplificativa de fatores de risco psicossociais relacionados ao
// trabalho que podem acarretar agravos à saúde do trabalhador" do Guia. São
// treze linhas, nesta ordem, e NADA além delas pode ser impresso nessas duas
// colunas do Inventário.
//
// A auditoria contra o Guia encontrou cinco perigos que não existem nele:
//   "Sofrimento psíquico relacionado ao trabalho"        (inventado)
//   "Conflito trabalho-vida / Sobrecarga fora do expediente" (inventado)
//   "Más relações no local de trabalho"                  (o Guia diz
//                                                        "Más RELACIONAMENTOS")
//   "… / Falhas na gestão da segurança do trabalho"      (metade inventada)
//   "Baixas recompensas e reconhecimento / Baixa justiça organizacional"
//                                                        (dois perigos fundidos)
// e agravos que o Guia não lista — "burnout", "doenças psicossomáticas",
// "estresse ocupacional", "insegurança psicossocial". Faltavam ainda dois
// perigos oficiais: "Más relacionamentos no local de trabalho" e "Trabalho
// remoto e isolado".
//
// `dominio` e `agente` são NOSSOS: o Guia não traz essas colunas. Servem para
// explicar por que o domínio do COPSOQBR foi enquadrado naquele perigo, e por
// isso são redigidos como descrição da situação — nunca como se fossem termo
// do Guia.
//
// Onde o Guia imprime "Transtorno mental;" com ponto e vírgula solto ao final
// e nada depois, transcrevemos "Transtorno mental": o ponto e vírgula pendente
// é artefato tipográfico da fonte e, reproduzido aqui, pareceria texto cortado.
// =====================================================================
export type MteFator = {
  dominio: string; // COPSOQBR — nosso
  agente: string; // situação observada — nosso
  perigo: string; // Guia MTE — literal
  consequencia: string; // Guia MTE — literal
};

export const MTE_MAPA: MteFator[] = [
  {
    dominio: "Comportamentos Ofensivos",
    agente: "Assédio moral, assédio sexual, humilhações, intimidação, discriminação",
    perigo: "Assédio de qualquer natureza no trabalho",
    consequencia: "Transtorno mental",
  },
  {
    dominio: "Organização do Trabalho e Conteúdo",
    agente: "Mudanças sem planejamento, comunicação inadequada sobre mudanças",
    perigo: "Má gestão de mudanças organizacionais",
    consequencia: "Transtorno mental; DORT",
  },
  {
    dominio: "Organização do Trabalho e Conteúdo",
    agente: "Funções mal definidas, conflito de papéis, ambiguidade de responsabilidades",
    perigo: "Baixa clareza de papel/função",
    consequencia: "Transtorno mental",
  },
  {
    dominio: "Valores / Capital Social",
    agente: "Falta de valorização, ausência de reconhecimento, recompensas inadequadas",
    perigo: "Baixas recompensas e reconhecimento",
    consequencia: "Transtorno mental",
  },
  {
    dominio: "Relações Interpessoais e Liderança",
    agente: "Falta de suporte da liderança, falta de apoio dos colegas, ausência de acolhimento",
    perigo: "Falta de suporte/apoio no trabalho",
    consequencia: "Transtorno mental",
  },
  {
    dominio: "Organização do Trabalho e Conteúdo",
    agente: "Pouca autonomia, baixo poder de decisão, baixo controle da tarefa",
    perigo: "Baixo controle no trabalho/Falta de autonomia",
    consequencia: "Transtorno mental; DORT",
  },
  {
    dominio: "Valores / Capital Social",
    agente: "Percepção de injustiça, tratamento desigual, decisões não transparentes",
    perigo: "Baixa justiça organizacional",
    consequencia: "Transtorno mental",
  },
  {
    dominio: "Comportamentos Ofensivos",
    agente: "Agressões, ameaças, exposição a eventos críticos ou traumáticos",
    perigo: "Eventos violentos ou traumáticos",
    consequencia: "Transtorno mental",
  },
  {
    dominio: "Exigências no Trabalho",
    agente: "Monotonia, baixa atividade, subutilização",
    perigo: "Baixa demanda no trabalho (subcarga)",
    consequencia: "Transtorno mental",
  },
  {
    dominio: "Exigências no Trabalho",
    agente: "Sobrecarga, pressão, múltiplas tarefas, ritmo intenso, invasão do tempo pessoal",
    perigo: "Excesso de demandas no trabalho (sobrecarga)",
    consequencia: "Transtorno mental; DORT",
  },
  {
    dominio: "Relações Interpessoais e Liderança",
    agente: "Conflitos, ambiente hostil, relações deterioradas",
    perigo: "Más relacionamentos no local de trabalho",
    consequencia: "Transtorno mental",
  },
  {
    dominio: "Organização do Trabalho e Conteúdo",
    agente: "Comunicação deficiente, falhas no fluxo de informação, ruído organizacional",
    perigo: "Trabalho em condições de difícil comunicação",
    consequencia: "Transtorno mental",
  },
  {
    dominio: "Organização do Trabalho e Conteúdo",
    agente: "Trabalho à distância ou em posto isolado, com contato reduzido com colegas e chefia",
    perigo: "Trabalho remoto e isolado",
    consequencia: "Transtorno mental; Fadiga",
  },
];

/**
 * Domínio do questionário » perigo do Guia MTE.
 *
 * A relação de 13 fatores (MTE_MAPA) é a listagem EXEMPLIFICATIVA do Guia; o
 * sistema a adota como catálogo de enquadramento, sem afirmar que ela esgota
 * os riscos psicossociais. Só entra no inventário o domínio com
 * correspondência técnica a um desses fatores; nomes e consequências são
 * literais. Nada fora da lista vai para a coluna Perigo.
 *
 * Saúde e bem-estar NÃO entra: mede desfecho (estresse, esgotamento, sono),
 * não condição de trabalho. É resultado descritivo do questionário (seção 05)
 * e não gera linha de inventário nem de plano (decisão do responsável técnico,
 * que substitui a classificação provisória P × S4 adotada antes).
 */
// Para domínios amplos o índice principal é o primeiro da lista.
export const MTE_POR_DIM: Record<string, MteFator[]> = {
  demandas: [MTE_MAPA[9], MTE_MAPA[8]],
  organizacao: [MTE_MAPA[5], MTE_MAPA[11], MTE_MAPA[2], MTE_MAPA[1]],
  relacoes: [MTE_MAPA[10], MTE_MAPA[4], MTE_MAPA[3]],
  // Interface trabalho-indivíduo: o trabalho invadindo o tempo pessoal É
  // excesso de demanda. O Guia não tem perigo de "conflito trabalho-vida", e
  // criar um seria inventar.
  // O agente declara que o enquadramento é interpretação técnica (auditoria
  // técnica do AEP M G Holanda): o domínio mede interferência do trabalho na
  // vida pessoal; o perigo continua sendo o nome literal do Guia.
  // Interface trabalho-indivíduo → sobrecarga SÓ quando o instrumento tem
  // itens de interferência do trabalho na vida pessoal (ver
  // itensInterfaceCorrespondentes). O agente é o texto aprovado pelo
  // responsável técnico.
  interface: [{ ...MTE_MAPA[9], agente: "Interferência do trabalho na vida pessoal" }],
  ofensivos: [MTE_MAPA[0], MTE_MAPA[7]],
  segurança: [MTE_MAPA[11]],
  seguranca: [MTE_MAPA[11]],
  reconhecimento: [MTE_MAPA[3], MTE_MAPA[6]],
  justica: [MTE_MAPA[6]],
};
// Itens de Interface e a regra de classificação ficam em risco-matriz (regra
// única de AEP, PGR e telas); re-exportados aqui para quem já importa daqui.
export { ITENS_INTERFACE_SOBRECARGA, itensInterfaceCorrespondentes };

/**
 * Para cada um dos 13 fatores do Guia, os domínios DO QUESTIONÁRIO APLICADO
 * que podem enquadrá-lo. Fator sem domínio no instrumento aparece
 * como não contemplado, em vez de um nome genérico que não existe no
 * questionário. Interface só conta se tiver os itens aprovados.
 */
export const NAO_CONTEMPLADO = "Não contemplado pelo questionário aplicado";

export function dominiosDoInstrumentoPorFator(
  dims: Array<DimRef & { title: string }>,
): Map<string, string[]> {
  const out = new Map<string, string[]>(MTE_MAPA.map((m) => [m.perigo, [] as string[]]));
  for (const d of dims) {
    const enq = enquadramentoDaDimensao(d);
    if ("motivo" in enq) continue;
    const c = dimensaoCanonica(d.id);
    const fatores = c ? (MTE_POR_DIM[c] ?? []) : [];
    for (const f of fatores) {
      const arr = out.get(f.perigo);
      if (arr && !arr.includes(d.title)) arr.push(d.title);
    }
  }
  return out;
}

export type MotivoSemEnquadramento = "descritivo" | "nao_mapeado" | "sem_itens_correspondentes";

/**
 * Enquadramento do domínio em um dos 13 fatores, ou o motivo de não haver.
 * Regra única do inventário e do plano: sem enquadramento, sem linha.
 */
export function enquadramentoDaDimensao(dim: {
  id: string;
  questions: ReadonlyArray<{ id: string; text: string }>;
}): { fator: MteFator } | { motivo: MotivoSemEnquadramento } {
  if (dominioDescritivo(dim.id)) return { motivo: "descritivo" };
  const c = dimensaoCanonica(dim.id);
  const arr = c ? (MTE_POR_DIM[c] ?? []) : [];
  if (!arr.length) return { motivo: "nao_mapeado" };
  if (c === "interface" && itensInterfaceCorrespondentes(dim).length === 0)
    return { motivo: "sem_itens_correspondentes" };
  return { fator: arr[0] };
}

/**
 * Agente / perigo / consequência para exibir um domínio do questionário
 * aplicado nas telas: o fator enquadrado, ou "—" quando não há enquadramento
 * (o motivo aparece no nível de risco).
 */
export function mteParaDimensao(dim: DimRef): MteFator {
  const enq = enquadramentoDaDimensao(dim);
  if ("fator" in enq) return enq.fator;
  if (enq.motivo === "descritivo") return MTE_DESCRITIVO(dim.id);
  return {
    dominio: dim.id,
    agente:
      enq.motivo === "sem_itens_correspondentes"
        ? "Instrumento sem itens de interferência do trabalho na vida pessoal"
        : "Sem correspondência com os fatores do Guia MTE",
    perigo: "—",
    consequencia: "—",
  };
}

/** Saúde e bem-estar nas telas: resultado descritivo, sem perigo. */
export const MTE_DESCRITIVO = (dimId: string): MteFator => ({
  dominio: dimId,
  agente: "Indicador descritivo do questionário (não é perigo ocupacional)",
  perigo: "—",
  consequencia: "—",
});

/** Perigo e consequência de domínio não mapeado: nada é atribuído por dedução. */
export const MTE_NAO_MAPEADO = (dimId: string): MteFator => ({
  dominio: dimId,
  agente: "—",
  perigo: "Domínio não mapeado — perigo a identificar em campo",
  consequencia: "A identificar em campo",
});

// Item MTE principal por domínio. O domínio canônico vem de
// `dimensaoCanonica`, a mesma regra da severidade: perigo e S nunca divergem
// sobre o que é um domínio mapeado.
export function mteParaDim(dimId: string, _nivel?: NivelRisco): MteFator {
  if (dominioDescritivo(dimId)) return MTE_DESCRITIVO(dimId);
  const c = dimensaoCanonica(dimId);
  const arr = c ? (MTE_POR_DIM[c] ?? []) : [];
  return arr.length > 0 ? arr[0] : MTE_NAO_MAPEADO(dimId);
}

// ----- Transparência metodológica (auditoria técnica do AEP M G Holanda) -----

const normalizarTitulo = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/**
 * Domínios de referência que o instrumento aplicado NÃO contém.
 *
 * Diferente de "domínio sem respostas" (está no questionário e ninguém
 * respondeu): aqui o fator nem foi perguntado. Sem este aviso ele sumia do
 * relatório e o leitor supunha que todos os fatores tinham sido avaliados.
 * Casa por slug ou, se o banco usar outro slug, pelo título.
 */
export function dominiosNaoContemplados(
  dims: ReadonlyArray<{ id: string; title: string }>,
): string[] {
  const ids = new Set(dims.map((d) => d.id));
  const titulos = new Set(dims.map((d) => normalizarTitulo(d.title)));
  // Saúde e bem-estar saiu do risco de propósito (mede sintoma, não perigo):
  // a ausência dele num questionário não é lacuna de medição.
  return DOMINIOS_REFERENCIA.filter(
    (r) => r.id !== "saude" && !ids.has(r.id) && !titulos.has(normalizarTitulo(r.title)),
  ).map((r) => r.title);
}

/** Abaixo disto o resultado de um GES reflete poucas pessoas. */
export const MIN_RESPOSTAS_REPRESENTATIVAS = 3;

/** Rótulo do grupo que soma os GES com menos de 3 respostas. */
export const ROTULO_DEMAIS_SETORES = "Demais setores agrupados";

/**
 * GES com menos de 3 respondentes: o resultado do grupo é atribuível à
 * pessoa. O relatório não imprime percentual, P, S, faixa nem ranking desses
 * GES e direciona para avaliação qualitativa em campo.
 */
export function gesAvaliacaoQualitativa(nRespostas: number): boolean {
  return nRespostas < MIN_RESPOSTAS_REPRESENTATIVAS;
}

/**
 * Até este tamanho, um subgrupo de função dentro de um GES permite
 * identificação indireta em empresas pequenas (ex.: "Auxiliar (3)").
 */
export const MAX_FUNCAO_SUPRIMIDA = 3;

export type ResultadoSupressaoFuncoes = {
  /** Linhas prontas para exibição na coluna "Funções avaliadas" da Seção 04. */
  linhasExibicao: string[];
  /** Nomes de função seguros para exibição (sem identificar subgrupos <= 3). */
  nomesVisiveis: string[];
  /** Indica se houve supressão primária ou secundária de subgrupos. */
  teveSupressao: boolean;
};

/**
 * Aplica supressão primária (subgrupos com n <= 3) e supressão secundária
 * complementar na apresentação das funções de um GES: quando existe ao menos
 * um subgrupo pequeno (<= 3), ocultam-se nome/quantidade dos subgrupos
 * pequenos e suprimem-se as contagens individuais das demais funções do GES
 * para impedir reconstrução por diferença em relação ao total da linha.
 */
export function suprimirSubgruposFuncoes(funcoes: FuncaoAgg[]): ResultadoSupressaoFuncoes {
  const mapa = new Map<string, number>();
  funcoes.forEach((f) => {
    const k = String(f.funcao ?? "")
      .replace(/[,;\s]+$/g, "")
      .trim();
    if (!k) return;
    mapa.set(k, (mapa.get(k) ?? 0) + f.n);
  });
  const dedup = Array.from(mapa, ([funcao, n]) => ({ funcao, n }));
  if (dedup.length === 0) {
    return { linhasExibicao: [], nomesVisiveis: [], teveSupressao: false };
  }

  const pequenas = dedup.filter((f) => f.n <= MAX_FUNCAO_SUPRIMIDA);
  if (pequenas.length === 0) {
    return {
      linhasExibicao: dedup.map((f) => `${f.funcao} (${f.n})`),
      nomesVisiveis: dedup.map((f) => f.funcao),
      teveSupressao: false,
    };
  }

  const maiores = dedup.filter((f) => f.n > MAX_FUNCAO_SUPRIMIDA);
  if (maiores.length === 0) {
    return {
      linhasExibicao: ["Função(ões) omitida(s) por sigilo"],
      nomesVisiveis: [],
      teveSupressao: true,
    };
  }

  const linhasExibicao = [
    ...maiores.map((f) => `${f.funcao} (qtd. omitida por sigilo)`),
    "Demais funções — omitidas por sigilo",
  ];
  return {
    linhasExibicao,
    nomesVisiveis: maiores.map((f) => f.funcao),
    teveSupressao: true,
  };
}

/** "P4 (67%)": P com o percentual de origem, para auditoria. */
export function rotuloProbabilidade(prob: number, scorePct: number): string {
  return `P${prob} (${Math.round(scorePct)}%)`;
}

/**
 * Classificação PROVISÓRIA (P × S) de um fator enquadrado, para o AEP atender
 * ao item 1.5.7.3.2 (i) da NR-01 — "avaliação dos riscos, incluindo a
 * classificação" — enquanto a avaliação de campo não é feita:
 * - P: triagem pelo percentual do questionário (faixas 0–20 … 81–100%);
 * - S: referência do método para a consequência potencial do Guia MTE.
 * Sempre marcada como provisória: o responsável técnico confirma ou ajusta P,
 * S e os controles existentes em campo (Guia MTE, p. 12 — avaliação
 * qualitativa pelo profissional, NR-17 item 17.3.1.1).
 * `null` quando o fator não tem enquadramento, severidade ou respostas.
 */
export type ClassificacaoProvisoria = { p: number; s: number; valor: number; faixa: Nivel5 };

export function classificacaoProvisoria(f: LinhaFator): ClassificacaoProvisoria | null {
  if (!classificavel(f) || !f.sev) return null;
  return { p: f.prob, s: f.sev, valor: f.risco.valor, faixa: f.risco.nivel5 };
}

export const MARCA_PROVISORIA = "PROVISÓRIA — confirmar em campo";

/**
 * Conteúdo mínimo do inventário de riscos (NR-01, subitem 1.5.7.3.2), que o
 * Guia MTE (p. 13) aplica também à AEP: o que este relatório já traz e o que
 * fica a cargo do responsável técnico em campo. Não declara como atendido o
 * que o questionário não levanta.
 */
export type SituacaoItemInventario = "Atendido" | "Parcial" | "Provisório" | "Pendente";
export type ItemConteudoMinimo = {
  item: string;
  conteudo: string;
  situacao: SituacaoItemInventario;
  onde: string;
};

export function conteudoMinimoInventario(opts: {
  temControlesInformados: boolean;
  /** O cadastro traz quantos trabalhadores há em cada GES (Manual GRO/PGR, p. 92). */
  temTotalPorGes?: boolean;
}): ItemConteudoMinimo[] {
  return [
    {
      item: "a",
      conteudo: "Caracterização dos processos e ambientes de trabalho",
      situacao: "Pendente",
      onde: "Não levantado pelo questionário. Descrever em campo (processo produtivo, setores, postos).",
    },
    {
      item: "b",
      conteudo: "Caracterização das atividades",
      situacao: "Parcial",
      onde: "GES e funções na seção 04. Descrever a atividade real em campo (Guia MTE, p. 11).",
    },
    {
      item: "c",
      conteudo: "Descrição dos perigos, com fontes e/ou circunstâncias",
      situacao: "Parcial",
      onde: "Fator do Guia MTE e indício do questionário na seção 07. Identificar fontes e circunstâncias em campo.",
    },
    {
      item: "d",
      conteudo: "Possíveis lesões ou agravos à saúde",
      situacao: "Atendido",
      onde: "Seção 07, conforme a listagem do Guia MTE.",
    },
    {
      item: "e",
      conteudo: "Grupos de trabalhadores expostos",
      situacao: opts.temTotalPorGes ? "Atendido" : "Parcial",
      onde: opts.temTotalPorGes
        ? "GES nas seções 04 e 07."
        : "GES nas seções 04 e 07. Falta informar quantos trabalhadores há em cada GES (Manual GRO/PGR, p. 92).",
    },
    {
      item: "f",
      conteudo: "Medidas de prevenção implementadas",
      situacao: opts.temControlesInformados ? "Parcial" : "Pendente",
      onde: opts.temControlesInformados
        ? "Controles informados pela empresa na seção 07. Confirmar implementação e eficácia em campo."
        : "Nenhum controle informado. Verificar em campo e registrar.",
    },
    {
      item: "g",
      conteudo: "Caracterização da exposição",
      situacao: "Pendente",
      onde: "Descrever duração, frequência e intensidade da exposição em campo (Guia MTE, p. 12).",
    },
    {
      item: "h",
      conteudo: "Resultados da avaliação de ergonomia (NR-17)",
      situacao: "Parcial",
      onde: "Esta AEP cobre só os fatores psicossociais. Mobiliário, máquinas, cargas e conforto (NR-17) precisam de avaliação própria.",
    },
    {
      item: "i",
      conteudo: "Avaliação dos riscos, incluindo a classificação para o plano de ação",
      situacao: "Provisório",
      onde: "Classificação P × S provisória na seção 07, a confirmar em campo.",
    },
  ];
}

export function textoClassificacaoProvisoria(f: LinhaFator): string | null {
  const c = classificacaoProvisoria(f);
  if (!c) return null;
  // Percentual de comportamentos ofensivos por GES não é impresso: comparado
  // com o resultado geral, indicaria de qual setor veio o relato.
  const origem =
    dimensaoCanonica(f.dim.id) === "ofensivos"
      ? "percentual omitido por sigilo"
      : `${Math.round(f.scorePct)}%`;
  return (
    `P${c.p} × S${c.s} = ${c.valor} — ${c.faixa}\n` +
    `${MARCA_PROVISORIA}. P pela triagem do questionário (${origem}); ` +
    `S pela consequência potencial (Guia MTE).`
  );
}

/** Linha do inventário: um perigo do Guia MTE e os domínios que o indicam. */
export type LinhaInventario = { fator: LinhaFator; indicios: LinhaFator[] };

/**
 * TODOS os fatores do GES que vão ao inventário e ao plano, do maior para o
 * menor risco. Antes só entrava o `fatorPrincipal`: um GES com 75% em
 * comportamentos ofensivos saía sem nenhuma linha de assédio quando outro
 * domínio era maior, e a NR-01 (1.5.4.4.2) pede o nível de CADA risco.
 *
 * Domínios que apontam para o mesmo perigo (Demandas e Interface → sobrecarga)
 * formam uma linha só, com a maior classificação. Domínio não mapeado fica por
 * último, sem classificação; Saúde e bem-estar continua fora.
 *
 * `relatoOfensivo`: o relato já tem linha própria (verificação sigilosa, sem
 * setor). Repetir comportamentos ofensivos por GES com risco TOLERÁVEL diria
 * "monitorar" ao lado de "verificar já" e poderia indicar o setor do relato;
 * a linha por GES só aparece de MODERADO para cima.
 */
export function linhasInventarioDoGes(
  s: Pick<LinhaSetorAep, "fatores">,
  relatoOfensivo = false,
): LinhaInventario[] {
  const ordenados = s.fatores
    .filter(classificavel)
    .filter(
      (f) =>
        !relatoOfensivo || dimensaoCanonica(f.dim.id) !== "ofensivos" || f.risco.nivel !== "Baixo",
    )
    .sort((a, b) => b.risco.valor - a.risco.valor || b.scorePct - a.scorePct);
  const porPerigo = new Map<string, LinhaInventario>();
  for (const f of ordenados) {
    const { perigo } = mteParaDimensao(f.dim);
    const linha = porPerigo.get(perigo);
    if (linha) linha.indicios.push(f);
    else porPerigo.set(perigo, { fator: f, indicios: [f] });
  }
  const naoMapeados = s.fatores
    .filter((f) => f.n > 0 && f.semEnquadramento === "nao_mapeado")
    .map((f) => ({ fator: f, indicios: [f] }));
  return [...porPerigo.values(), ...naoMapeados];
}

/**
 * Houve ao menos uma resposta acima da opção de menor risco nos itens de
 * OCORRÊNCIA de comportamentos ofensivos? A média dilui: 1 pessoa em 22 com
 * "Sempre" em tudo dá 5%. Só responde sim ou não, para o relatório inteiro —
 * nunca quantas pessoas nem de qual setor — e exige 3 ou mais respondentes.
 */
export function haRelatoComportamentoOfensivo(
  dims: ReadonlyArray<Dimension>,
  respostas: ReadonlyArray<Pick<Resposta, "answers">>,
): boolean {
  return dims
    .filter((d) => dimensaoCanonica(d.id) === "ofensivos")
    .some((d) => {
      const riscos = respostas
        .map((r) => maiorRiscoMarcado(d, r.answers))
        .filter((v): v is number => v !== null);
      return riscos.length >= MIN_RESPOSTAS_REPRESENTATIVAS && riscos.some((v) => v > 1);
    });
}

/** Maior risco (1–5) marcado nos itens principais do domínio, ou `null` sem resposta. */
function maiorRiscoMarcado(d: Dimension, answers: Resposta["answers"]): number | null {
  const vals = perguntasIndicadorPrincipal(d)
    .filter((q) => answers[q.id])
    .map((q) => (q.reverse ? 6 - answers[q.id] : answers[q.id]));
  return vals.length ? Math.max(...vals) : null;
}

/** Domínios que a coleta não mediu: fora do instrumento ou sem nenhuma resposta. */
export function dominiosNaoMedidos(
  data: Pick<AepDataset, "fatoresGerais" | "dominiosNaoContemplados">,
): string[] {
  return [
    ...new Set([
      ...data.dominiosNaoContemplados,
      ...data.fatoresGerais.filter((f) => f.n === 0).map((f) => f.dim.title),
    ]),
  ];
}

/**
 * Ressalva de amostra reduzida para o ranking executivo: mesma
 * regra do inventário (< 3 respostas). Vazio quando a amostra basta.
 */
export function notaAmostraReduzida(nRespostas: number): string {
  if (nRespostas >= MIN_RESPOSTAS_REPRESENTATIVAS) return "";
  return `${nRespostas} resposta${nRespostas === 1 ? "" : "s"} — resultado provisório`;
}

/**
 * Nível P×S como aparece no inventário. Com menos de 3 respostas a faixa
 * ganha a ressalva "provisório"; pontuação e faixa não mudam.
 */
export function rotuloNivelPxS(nivel5: string, nRespostas: number): string {
  return nRespostas < MIN_RESPOSTAS_REPRESENTATIVAS ? `${nivel5}\n— provisório` : nivel5;
}

export type FundamentacaoSeveridade = {
  dominio: string;
  /** Domínio canônico (`dimensaoCanonica`), `null` se não mapeado. */
  canonico: string | null;
  perigo: string;
  consequencia: string;
  /** `null` = domínio não mapeado: avaliação técnica pendente, sem S. */
  severidade: Nivel | null;
  /** Nível da escala do método que corresponde a S, ex.: "4 — transtornos psicológicos". */
  nivelEscala: string;
  justificativa: string;
  criterioRevisao: string;
  /** Presente quando o Guia lista DORT entre as consequências do perigo. */
  tratamentoDort?: string;
};

/**
 * Regra de revisão comum a todos os domínios. S é a gravidade da
 * consequência potencial; frequência, duração da exposição e controles
 * existentes entram na Probabilidade. Misturar os dois faria a mesma
 * exposição contar duas vezes no P×S.
 */
export const NOTA_SEPARACAO_P_S =
  "A severidade (S) expressa a gravidade da consequência potencial. Frequência, duração da exposição e controles existentes alteram a Probabilidade (P), não a Severidade.";

/**
 * DORT é consequência física; a escala de severidade do método descreve
 * consequências psicológicas. Equiparar DORT a um nível dessa escala seria
 * presumir uma correspondência que a escala não demonstra.
 */
export const NOTA_DORT =
  "DORT (consequência física) não é classificada na escala de severidade deste método, que descreve consequências psicológicas: a S da linha é dada pelo transtorno mental. O potencial de DORT deve ser avaliado na análise ergonômica (NR-17) e lançado no inventário de riscos ergonômicos do PGR, com critério de severidade próprio.";

/**
 * Nível da escala que corresponde a uma consequência potencial do Guia MTE.
 * Só "Transtorno mental" tem correspondência definida (nível 4 —
 * transtornos psicológicos). Qualquer outra consequência devolve `null`:
 * cabe ao responsável técnico enquadrá-la, não ao sistema presumir.
 */
export function nivelDaConsequencia(consequencia: string): Nivel | null {
  return /transtorno mental/i.test(consequencia) ? 4 : null;
}

const T4 =
  "transtorno mental, que corresponde ao nível 4 da escala do método (transtornos psicológicos)";

// Justificativa e critério de revisão por domínio. A severidade é referência
// do método, não medida do questionário: o responsável técnico revisa conforme
// o perigo e a consequência confirmados em campo.
const JUSTIFICATIVA_SEVERIDADE: Record<string, { justificativa: string; criterioRevisao: string }> =
  {
    demandas: {
      justificativa: `O Guia MTE associa sobrecarga e ritmo excessivo a ${T4}.`,
      criterioRevisao:
        "Rever S só se o responsável técnico identificar consequência potencial de outro nível da escala. Duração, frequência da exposição e controles alteram P, não S.",
    },
    organizacao: {
      justificativa: `Os perigos do Guia MTE ligados a este domínio (baixo controle, má gestão de mudanças, baixa clareza de papel) têm como consequência potencial ${T4}.`,
      criterioRevisao:
        "Rever S só se o responsável técnico identificar consequência potencial de outro nível da escala. Grau de exposição (ex.: baixo controle com alta exigência) altera P, não S.",
    },
    relacoes: {
      justificativa: `O Guia MTE associa falta de suporte e maus relacionamentos no trabalho a ${T4}.`,
      criterioRevisao:
        "Rever S só se o responsável técnico identificar consequência potencial de outro nível da escala. Frequência dos conflitos altera P, não S. Indício de assédio é tratado em Comportamentos ofensivos.",
    },
    interface: {
      justificativa: `Interferência do trabalho na vida pessoal, enquadrada tecnicamente em sobrecarga; o Guia MTE associa sobrecarga a ${T4}.`,
      criterioRevisao:
        "S4 vale enquanto o enquadramento em sobrecarga for confirmado em campo; se o perigo de origem for outro, adotar o nível da consequência potencial desse perigo.",
    },
    ofensivos: {
      justificativa: `O Guia MTE associa assédio e eventos violentos ou traumáticos a ${T4}. S4 é a referência.`,
      criterioRevisao:
        "S5 (adoecimento grave) só se o responsável técnico identificar consequência potencial mais grave que transtorno mental, com justificativa registrada no PGR. Frequência ou confirmação de ocorrência alteram P, não S.",
    },
  };

// Domínio mapeado sem texto próprio (ex.: segurança, reconhecimento,
// justiça): a correspondência é a mesma, pelo perigo do Guia.
const JUSTIFICATIVA_MAPEADO = {
  justificativa: `O Guia MTE associa o perigo relacionado a ${T4}.`,
  criterioRevisao:
    "Rever S só se o responsável técnico identificar consequência potencial de outro nível da escala. Exposição, frequência e controles alteram P, não S.",
};

const JUSTIFICATIVA_PENDENTE = {
  justificativa:
    "Domínio não mapeado ao Guia MTE: perigo e consequência potencial a identificar em campo. Sem S e sem classificação P×S até essa identificação (avaliação técnica pendente).",
  criterioRevisao:
    "O responsável técnico identifica em campo o perigo e a consequência potencial e só então atribui S pelo nível correspondente da escala; exposição e frequência alteram P, não S.",
};

/**
 * Tabela do anexo "Fundamentação da severidade": uma linha por domínio do
 * instrumento aplicado. Perigo e consequência vêm de `mteParaDim`, a mesma
 * fonte do inventário, para as duas tabelas nunca divergirem.
 */
export function fundamentacaoSeveridade(
  dims: ReadonlyArray<{ id: string; title: string; questions?: DimRef["questions"] }>,
): FundamentacaoSeveridade[] {
  // Só domínios enquadráveis em um dos 13 fatores: o anexo fundamenta a S de
  // perigos; Saúde e bem-estar e domínio não mapeado não são perigos.
  return dims
    .filter((d) => severidadeEfetiva({ id: d.id, questions: d.questions ?? [] }) !== null)
    .map((d) => {
      const mte = mteParaDim(d.id);
      const severidade = severidadeDaDimensao(d.id);
      const canonica = dimensaoCanonica(d.id);
      const just =
        severidade === null || !canonica
          ? JUSTIFICATIVA_PENDENTE
          : (JUSTIFICATIVA_SEVERIDADE[canonica] ?? JUSTIFICATIVA_MAPEADO);
      return {
        dominio: d.title,
        canonico: canonica,
        perigo: mte.perigo,
        consequencia: mte.consequencia,
        severidade,
        nivelEscala:
          severidade === null
            ? "Avaliação técnica pendente"
            : `${severidade} — ${ESCALA_SEVERIDADE[severidade]}`,
        ...just,
        ...(/dort/i.test(mte.consequencia) ? { tratamentoDort: NOTA_DORT } : {}),
      };
    });
}

// ----- Classificação das medidas existentes (NR-01 / GRO-PGR) -----
export type EfetividadeMedida = "Inexistente" | "Insuficiente" | "Parcial" | "Adequada" | "Eficaz";

export function efetividadeMedidas(nivel: NivelRisco): EfetividadeMedida {
  switch (nivel) {
    case "Crítico":
      return "Inexistente";
    case "Alto":
      return "Insuficiente";
    case "Médio":
      return "Parcial";
    case "Baixo":
      return "Eficaz";
  }
}

export function necessidadeMelhoria(nivel: NivelRisco): string {
  switch (nivel) {
    case "Crítico":
      return "Implementação imediata";
    case "Alto":
      return "Implementação prioritária";
    case "Médio":
      return "Aprimoramento programado";
    case "Baixo":
      return "Manutenção / monitoramento";
  }
}

export function alertaEspecial(nomeFator: string): string {
  return `[ ! ] ALERTA ESPECIAL - ${nomeFator}. Foram identificados indícios que exigem atenção institucional imediata. Considerando o potencial de dano à saúde, à integridade, à dignidade e ao ambiente de trabalho, a empresa deve tratar o fator com prioridade máxima, sigilo, proteção das pessoas envolvidas e adoção de medidas institucionais adequadas (apuração formal, acompanhamento clínico/psicossocial, comunicação institucional e registro no PGR).`;
}

// ----- GES cadastrados (todos os GES registrados, com ou sem avaliação) -----
export type GesCadastradoSetor = { setor: string; avaliado: boolean };
export type GesCadastrado = {
  ges: string; // valor cru, ex.: "01"
  gesFormatado: string; // "GES 01"
  label: string; // "GES 01 — FINANCEIRO / PCP / RH"
  setores: GesCadastradoSetor[]; // todos os setores vinculados ao GES
  avaliado: boolean; // true se ≥ 1 setor teve resposta
  totalRespostas: number; // soma das respostas dos setores do GES
  justificativa?: string; // justificativa preenchida pelo técnico (quando sem avaliação)
};

// ----- Responsável Técnico (obrigatório para o relatório final) -----
export type GesInventario = {
  label: string;
  ges: string | null;
  n: number;
  funcoes: FuncaoAgg[];
  /** `null` quando n < 3: o resultado seria atribuível à pessoa. */
  perigos: LinhaPerigo[] | null;
  /** Para recalcular com o P ajustado em campo. */
  respostas: Resposta[];
};

export type LinhaEstatistica = {
  label: string;
  n: number;
  /** `null` = grupo isolado com menos de 3 respostas (sem números, por sigilo). */
  dominios: Array<{ dominio: string; titulo: string; criticidade: number }> | null;
};

export type ResponsavelTecnico = {
  nome: string;
  formacao: string;
  registro: string;
  cargo?: string;
  dataEmissao?: string;
};

// ----- Estrutura final consolidada -----
export type AepDataset = {
  empresa: Empresa | null;
  empresaNome: string;
  setorFiltro: string; // "Todos" ou nome
  campanhaNome: string; // "Todas" ou nome
  periodo: { inicio?: string; fim?: string };
  /**
   * Quando as respostas do recorte foram efetivamente coletadas — menor e
   * maior `criadoEm` das respostas que entraram no relatório.
   *
   * Derivado dos dados, não do filtro: `periodo` só é preenchido quando o
   * usuário exporta com uma campanha de escopo selecionado, e antes disso a
   * "Data da Avaliação" caía silenciosamente na data de HOJE. Uma coleta feita
   * em julho era impressa como se tivesse sido feita no dia da emissão.
   *
   * Vazio apenas quando nenhuma resposta tem `criadoEm` legível.
   */
  coleta: { inicio?: string; fim?: string };
  responsavelTecnico: string;
  responsavelTec?: ResponsavelTecnico;
  /** Data/hora em que o PDF foi gerado. Não confundir com `coleta`. */
  emitidoEm: string;
  totalRespostas: number;
  versaoQuestionario?: { nome: string; contagem: ContagemVersoes };
  totalConvidados?: number; // para taxa de participação
  taxaParticipacao?: number; // 0-100
  // Totais de trabalhadores para o relatório técnico (anti-fiscalização)
  totaisTrabalhadores?: {
    cadastrados?: number; // total cadastrado na empresa
    abrangidos?: number; // total nos GES avaliados
  };
  fatoresGerais: LinhaFator[];
  /** Indicadores descritivos separados de Interface (i1) e Ofensivos (of6). */
  indicadoresComplementares?: IndicadorComplementarQuestionario[];
  /** Domínios de referência que o instrumento aplicado não contém. */
  dominiosNaoContemplados: string[];
  /** Perguntas do questionário aplicado que receberam ao menos uma resposta. */
  itensRespondidos: number;
  /** Há relato de comportamento ofensivo (sim/não; sem contagem nem setor). */
  relatoOfensivo: boolean;
  /**
   * Quais perigos tiveram relato: assédio e eventos violentos separados.
   * Nunca diz quantas pessoas nem de qual setor.
   */
  relatosOfensivos: Perigo[];
  /**
   * Inventário (seção 05): uma entrada por GES, NUNCA agrupada. GES com menos
   * de 3 respostas fica com `perigos: null` (avaliar em campo, sem nota).
   */
  gesInventario: GesInventario[];
  /**
   * Tabela estatística do questionário (seção 03). Aqui, e só aqui, os GES
   * com menos de 3 respostas são somados em "Demais setores agrupados".
   */
  estatisticaQuestionario: LinhaEstatistica[];
  /** Perguntas da versão aplicada que não entram no risco. */
  itensForaDoRisco: number;
  /** Severidade adotada por domínio do instrumento, com justificativa. */
  fundamentacaoSeveridade: FundamentacaoSeveridade[];
  setores: LinhaSetorAep[];
  top10: LinhaFator[];
  /**
   * Há GES com menos de 3 respostas sem grupo para somar. Os totais da empresa
   * (fatores gerais, contagens) já o excluem, e o PDF omite o total de
   * respondentes para não permitir a reconstrução por diferença.
   */
  temGesIsolado?: boolean;
  setorMaisCritico?: LinhaSetorAep;
  contagemNiveis: Record<NivelRisco, number>;
  imp: {
    /** `null` = nenhum fator classificável: sem índice (não é "saudável"). */
    score: number | null;
    nivel: "Saudável" | "Atenção" | "Vulnerável" | "Crítico" | "Avaliação pendente";
    cor: [number, number, number];
    emoji: string;
  };
  // GES cadastrados — incluem todos os GES do sistema, mesmo sem avaliação
  gesCadastrados: GesCadastrado[];
  gesAvaliados: GesCadastrado[];
  gesSemAvaliacao: GesCadastrado[];
  // Marca o PDF como rascunho (marca d'água "RASCUNHO — NÃO VÁLIDO PARA FISCALIZAÇÃO")
  rascunho?: boolean;
};

export function assertAgrupamentoGesAplicado(data: AepDataset): void {
  // O grupo "Demais setores agrupados" não é um GES: confere os GES que o compõem.
  const linhas = (data.setores ?? []).flatMap((s) =>
    s.agrupados ? s.agrupados.map((a) => ({ ...s, ges: a.ges, label: a.label })) : [s],
  );
  if (linhas.length === 0) return;
  const semGesOuRotulo = linhas.some((s) => !s.ges || !/^GES\s+/i.test(s.label));
  const gesVistos = new Set<string>();
  const gesDuplicado = linhas.some((s) => {
    const k = `${s.codigoEmpresa.toLowerCase()}|${formatGes(s.ges).toUpperCase()}`;
    if (!k) return true;
    if (gesVistos.has(k)) return true;
    gesVistos.add(k);
    return false;
  });
  if (semGesOuRotulo || gesDuplicado) throw new Error(MSG_RELATORIO_GES_BLOQUEADO);
}

// ----- Índice de Maturidade Psicossocial (0-100) -----
// 100 = ambiente saudável; 0 = ambiente crítico. Baseado na média ponderada
// do valor de risco (P×S) dos fatores avaliados.
export function calcularIMP(fatores: LinhaFator[]): AepDataset["imp"] {
  const validos = fatores.filter(classificavel);
  // Sem fator classificável não há índice: ausência de dados ou só domínios
  // não mapeados não significa ambiente saudável.
  if (validos.length === 0) {
    return { score: null, nivel: "Avaliação pendente", cor: [156, 163, 175], emoji: "⚪" };
  }
  const media = validos.reduce((a, f) => a + f.risco.valor, 0) / validos.length;
  // 1 = melhor, 25 = pior → score 100..0
  const score = Math.max(0, Math.min(100, Math.round(100 - ((media - 1) / 24) * 100)));
  if (score >= 80) return { score, nivel: "Saudável", cor: [0, 184, 148], emoji: "🟢" };
  if (score >= 60) return { score, nivel: "Atenção", cor: [253, 203, 110], emoji: "🟡" };
  if (score >= 40) return { score, nivel: "Vulnerável", cor: [225, 112, 85], emoji: "🟠" };
  return { score, nivel: "Crítico", cor: [214, 48, 49], emoji: "🔴" };
}

export function buildAepDataset(opts: {
  empresa: Empresa | null;
  empresaNome: string;
  setorFiltro: string;
  campanhaNome: string;
  periodo?: { inicio?: string; fim?: string };
  responsavelTecnico: string;
  responsavelTec?: ResponsavelTecnico;
  totalConvidados?: number;
  respostas: Resposta[];
  gesPorSetor?: GesMap;
  agruparPorGes?: boolean;
  /** Todos os GES cadastrados no sistema (filtrados pela empresa do recorte). */
  gesCadastrados?: Array<{ codigoEmpresa: string; setor: string; ges: string }>;
  /** Justificativa textual por GES (chave = gesFormatado, ex.: "GES 14"). */
  justificativasSemAvaliacao?: Record<string, string>;
  /** Total de trabalhadores cadastrados na empresa (anti-fiscalização). */
  totalTrabalhadoresCadastrados?: number;
  /** Total de trabalhadores abrangidos pelos GES avaliados. */
  totalTrabalhadoresAbrangidos?: number;
  /** Marca o PDF como rascunho (marca d'água, sem validade fiscal). */
  rascunho?: boolean;
  /** Quando informado, bloqueia montagem do dataset com respostas fora do recorte selecionado. */
  escopoSetorialPermitido?: Array<{ nome: string; ges?: string | null }>;
  /**
   * Estrutura do instrumento contra a qual pontuar. Omitida, usa a versão
   * carregada no global — comportamento correto enquanto existe uma só versão.
   *
   * Ao pontuar respostas de uma versão que não é a vigente, o chamador precisa
   * informar a estrutura daquela versão (ver `dimensoesDaVersao`), senão os
   * códigos de `answers` não encontram pergunta nenhuma e tudo zera.
   */
  dimensoes?: Dimension[];
  /**
   * Versão do questionário avaliada e contagem do recorte (respostas sem versão
   * e de outras versões ficam fora da pontuação e são informadas no relatório).
   */
  versaoQuestionario?: { nome: string; contagem: ContagemVersoes };
}): AepDataset {
  const respostas = opts.respostas;
  const agruparPorGes = opts.agruparPorGes ?? true;
  const dims = opts.dimensoes ?? DIMENSIONS;

  const escopoSetorialPermitido = opts.escopoSetorialPermitido ?? [];
  if (escopoSetorialPermitido.length > 0) {
    const nomesPermitidos = new Set(
      escopoSetorialPermitido.map((s) => normalizarChaveGes(s.nome)).filter(Boolean),
    );
    const gesPermitidos = new Set(
      escopoSetorialPermitido.map((s) => formatGes(s.ges).toUpperCase()).filter(Boolean),
    );
    const foraEscopo = respostas.filter((r) => {
      const setor = r.setor?.trim() ?? "";
      const setorOk = nomesPermitidos.size > 0 && nomesPermitidos.has(normalizarChaveGes(setor));
      const ges = lookupGes(r.codigoEmpresa, setor, opts.gesPorSetor);
      const gesOk =
        nomesPermitidos.size === 0 && !!ges && gesPermitidos.has(formatGes(ges).toUpperCase());
      return !(setorOk || gesOk);
    });
    if (foraEscopo.length > 0) {
      const setores = [...new Set(foraEscopo.map((r) => r.setor?.trim()).filter(Boolean))].join(
        ", ",
      );
      const err: any = new Error(
        "O relatório de reavaliação está tentando incluir setores fora do escopo da campanha.",
      );
      err.code = "ESCOPO_REAVALIACAO_INVALIDO";
      err.setoresForaEscopo = setores;
      throw err;
    }
  }

  // Validação obrigatória: nenhuma resposta com setor preenchido pode estar sem função
  const pendentes = respostasSemFuncao(respostas);
  if (pendentes.length > 0) {
    const setoresAfetados = [...new Set(pendentes.map((r) => r.setor.trim()))].join(", ");
    const amostraIds = pendentes
      .slice(0, 5)
      .map((r) => r.id)
      .join(", ");
    const err: any = new Error(
      `${pendentes.length} resposta(s) do setor "${setoresAfetados}" estão sem função vinculada. ` +
        `Abra Admin → Respostas, filtre por esse setor e edite cada resposta para informar a função/cargo. ` +
        `IDs de exemplo: ${amostraIds}${pendentes.length > 5 ? "…" : ""}.`,
    );
    err.code = "FUNCAO_OBRIGATORIA";
    err.pendentes = pendentes;
    throw err;
  }

  // Respostas sem setor preenchido não podem ser agrupadas por GES.
  if (agruparPorGes) {
    const semSetor = respostas.filter((r) => !r.setor?.trim());
    if (semSetor.length > 0) {
      const amostraIds = semSetor
        .slice(0, 5)
        .map((r) => r.id)
        .join(", ");
      const err: any = new Error(
        `${semSetor.length} resposta(s) estão sem setor preenchido e não podem ser agrupadas por GES. ` +
          `Abra Admin → Respostas, filtre por "sem setor" e edite cada resposta informando o setor (e a função). ` +
          `IDs de exemplo: ${amostraIds}${semSetor.length > 5 ? "…" : ""}.`,
      );
      err.code = "SETOR_OBRIGATORIO";
      err.pendentes = semSetor;
      throw err;
    }
  }

  const validacaoGes = validarSetorGes(respostas, opts.gesPorSetor);
  if (agruparPorGes && validacaoGes.semGes.length > 0) {
    const setoresLista = validacaoGes.semGes
      .slice(0, 5)
      .map((x) => `"${x.setor}"${x.codigo ? ` (${x.codigo})` : ""}`)
      .join(", ");
    const err: any = new Error(
      `${validacaoGes.semGes.length} setor(es) sem GES cadastrado: ${setoresLista}` +
        `${validacaoGes.semGes.length > 5 ? "…" : ""}. ` +
        `Abra Admin → Setores e vincule cada setor acima a um GES antes de exportar o AEP.`,
    );
    err.code = "AGRUPAMENTO_GES_INVALIDO";
    err.semGes = validacaoGes.semGes;
    throw err;
  }

  // Fatores gerais — calculados depois do agrupamento (ver abaixo), sobre
  // as respostas que podem ser publicadas.
  const calcularFatoresGerais = (base: Resposta[]): LinhaFator[] =>
    dims.map((d) => {
      const scores = base
        .map((r) => dimensionRiskScoreOuNulo(d, r.answers))
        .filter((v): v is number => v !== null);
      const scorePct = scores.length
        ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
        : 0;
      const prob = probabilidadeFromPct(scorePct);
      const sev = severidadeDaDimensao(d.id);
      const enq = enquadramentoDaDimensao(d);
      return {
        dim: d,
        scorePct,
        prob,
        sev: sev ?? 0,
        pendente: sev === null || "motivo" in enq,
        semEnquadramento: "motivo" in enq ? enq.motivo : null,
        n: scores.length,
        risco: classificarRisco(prob, sev ?? 0),
        classifPsico: classifPsicoFromPct(scorePct),
      };
    });

  // Mapa de setores cadastrados por GES formatado (exibir o GES com TODOS os
  // setores vinculados — o agrupamento é por GES, não por setor isolado).
  const setoresPorGesFormatado = new Map<string, string[]>();
  (opts.gesCadastrados ?? []).forEach((row) => {
    const setor = row.setor?.trim();
    const ges = row.ges?.trim();
    if (!setor || !ges) return;
    const gf = formatGes(ges);
    const arr = setoresPorGesFormatado.get(gf) ?? [];
    if (!arr.some((s) => normalizarChaveGes(s) === normalizarChaveGes(setor))) arr.push(setor);
    setoresPorGesFormatado.set(gf, arr);
  });

  // Setores — agrupados por (empresa + setor) ou (empresa + GES) quando solicitado
  type Bucket = {
    setoresNomes: Set<string>;
    ges: string | null;
    codigoEmpresa: string;
    items: Resposta[];
  };
  const buckets = new Map<string, Bucket>();
  respostas.forEach((r) => {
    const setor = r.setor?.trim() || "(Sem setor)";
    const codigo = (r.codigoEmpresa ?? "").trim();
    const ges = lookupGes(codigo, setor, opts.gesPorSetor);
    const gesKey = formatGes(ges).toUpperCase();
    const key =
      agruparPorGes && gesKey
        ? `${codigo.toLowerCase()}|GES|${gesKey}`
        : `${codigo.toLowerCase()}|S|${setor.toUpperCase()}`;
    let b = buckets.get(key);
    if (!b) {
      b = { setoresNomes: new Set(), ges, codigoEmpresa: codigo, items: [] };
      buckets.set(key, b);
    }
    b.setoresNomes.add(setor);
    b.items.push(r);
  });
  // GES com menos de 3 respostas têm resultado atribuível à pessoa. Em vez de
  // omiti-los, somam-se num grupo "Demais setores agrupados" quando são 2 ou
  // mais e juntos têm 3 ou mais respostas (decisão do responsável técnico,
  // dez/2026; Guia MTE, p. 10: manter o anonimato). Um único GES pequeno, ou
  // pequenos que somados não chegam a 3, seguem em avaliação qualitativa.
  type Descritor = { b: Bucket; setorJoin: string; label: string };
  const descritores: Descritor[] = [...buckets.values()].map((b) => {
    const gesFmt = formatGes(b.ges);
    const setoresCadastrados =
      agruparPorGes && gesFmt
        ? (setoresPorGesFormatado.get(gesFmt) ?? [...b.setoresNomes])
        : [...b.setoresNomes];
    const setorJoin = [...new Set([...setoresCadastrados, ...b.setoresNomes])]
      .sort((x, y) => x.localeCompare(y, "pt-BR"))
      .join(" / ");
    return { b, setorJoin, label: formatSetorLabel(setorJoin, b.ges) };
  });
  const pequenosPorEmpresa = new Map<string, Descritor[]>();
  descritores
    .filter((d) => gesAvaliacaoQualitativa(d.b.items.length))
    .forEach((d) => {
      const k = d.b.codigoEmpresa.toLowerCase();
      pequenosPorEmpresa.set(k, [...(pequenosPorEmpresa.get(k) ?? []), d]);
    });
  const agrupaveis = new Set<Descritor>();
  const gruposDemais: Descritor[][] = [];
  pequenosPorEmpresa.forEach((lista) => {
    const total = lista.reduce((n, d) => n + d.b.items.length, 0);
    if (lista.length >= 2 && !gesAvaliacaoQualitativa(total)) {
      lista.forEach((d) => agrupaveis.add(d));
      gruposDemais.push(lista);
    }
  });

  // GES pequeno que não teve com quem somar: o resultado dele não pode
  // entrar nos totais da empresa, senão o total menos os GES publicados
  // revela o grupo por subtração (Guia MTE, p. 10; Manual GRO/PGR, 17.1.1).
  const isoladas = descritores.filter(
    (d) => gesAvaliacaoQualitativa(d.b.items.length) && !agrupaveis.has(d),
  );
  const foraDoConsolidado = new Set<Resposta>(isoladas.flatMap((d) => d.b.items));
  const respostasConsolidado = respostas.filter((r) => !foraDoConsolidado.has(r));
  const fatoresGerais = calcularFatoresGerais(respostasConsolidado);

  const setores: LinhaSetorAep[] = [];
  const montarLinha = (
    arr: Resposta[],
    meta: {
      setor: string;
      ges: string | null;
      label: string;
      codigoEmpresa: string;
      agrupados?: LinhaSetorAep["agrupados"];
    },
  ) => {
    const fatores: LinhaFator[] = dims.map((d) => {
      const scores = arr
        .map((r) => dimensionRiskScoreOuNulo(d, r.answers))
        .filter((v): v is number => v !== null);
      const scorePct = scores.length
        ? Math.round(scores.reduce((a, b2) => a + b2, 0) / scores.length)
        : 0;
      const prob = probabilidadeFromPct(scorePct);
      const sev = severidadeDaDimensao(d.id);
      const enq = enquadramentoDaDimensao(d);
      return {
        dim: d,
        scorePct,
        prob,
        sev: sev ?? 0,
        pendente: sev === null || "motivo" in enq,
        semEnquadramento: "motivo" in enq ? enq.motivo : null,
        n: scores.length,
        risco: classificarRisco(prob, sev ?? 0),
        classifPsico: classifPsicoFromPct(scorePct),
      };
    });
    // Só domínio mapeado e respondido concorre a fator principal. Sem nenhum,
    // o GES fica pendente: nada de principal "artificial" com P×S = 0.
    // Empate de P×S (comum desde que todos os domínios têm S4): vence o maior
    // percentual, não a ordem do questionário.
    const fatoresValidos = fatores.filter(classificavel);
    const fatorPrincipal = fatoresValidos.length
      ? fatoresValidos.reduce((a, b2) =>
          b2.risco.valor > a.risco.valor ||
          (b2.risco.valor === a.risco.valor && b2.scorePct > a.scorePct)
            ? b2
            : a,
        )
      : null;
    const riscoMaior = fatorPrincipal?.risco ?? null;
    const funcMap = new Map<string, number>();
    arr.forEach((r) => {
      const f = r.cargo?.trim();
      if (!f) return;
      funcMap.set(f, (funcMap.get(f) ?? 0) + 1);
    });
    const funcoes: FuncaoAgg[] = [...funcMap.entries()]
      .map(([funcao, n]) => ({ funcao, n }))
      .sort((a, b2) => b2.n - a.n);
    setores.push({
      setor: meta.setor,
      ges: meta.ges,
      label: meta.label,
      codigoEmpresa: meta.codigoEmpresa,
      n: arr.length,
      funcoes,
      fatores,
      fatorPrincipal,
      riscoMaior,
      ...(meta.agrupados ? { agrupados: meta.agrupados } : {}),
    });
  };
  // Quando agrupado por GES, o rótulo traz TODOS os setores cadastrados no
  // GES, mesmo os sem resposta neste ciclo: o GES é avaliado como um todo.
  descritores
    .filter((d) => !agrupaveis.has(d))
    .forEach((d) =>
      montarLinha(d.b.items, {
        setor: d.setorJoin,
        ges: d.b.ges,
        label: d.label,
        codigoEmpresa: d.b.codigoEmpresa,
      }),
    );
  gruposDemais.forEach((lista) => {
    const ordenada = [...lista].sort((a, b2) =>
      a.label.localeCompare(b2.label, "pt-BR", { numeric: true }),
    );
    montarLinha(
      ordenada.flatMap((d) => d.b.items),
      {
        setor: ordenada.map((d) => d.setorJoin).join(" / "),
        ges: null,
        label: `${ROTULO_DEMAIS_SETORES}: ${ordenada.map((d) => d.label).join("; ")}`,
        codigoEmpresa: ordenada[0].b.codigoEmpresa,
        agrupados: ordenada.map((d) => ({ ges: d.b.ges, setor: d.setorJoin, label: d.label })),
      },
    );
  });
  setores.sort((a, b) => {
    // O grupo "Demais setores agrupados" vai por último.
    if (!!a.agrupados !== !!b.agrupados) return a.agrupados ? 1 : -1;
    const ga = Number(String(a.ges ?? "").replace(/\D/g, ""));
    const gb = Number(String(b.ges ?? "").replace(/\D/g, ""));
    if (Number.isFinite(ga) && Number.isFinite(gb) && ga !== gb) return ga - gb;
    return a.label.localeCompare(b.label, "pt-BR", { numeric: true });
  });

  // Top 10 fatores (combina geral + por setor para obter mais críticos)
  // Grupos com menos de 3 respostas não entram em ranking nem contagem.
  const setoresPublicaveis = setores.filter((s) => !gesAvaliacaoQualitativa(s.n));
  const todos: LinhaFator[] = [
    ...fatoresGerais,
    ...setoresPublicaveis.flatMap((s) =>
      s.fatores.map((f) => ({ ...f, dim: { ...f.dim, title: `${f.dim.title} — ${s.label}` } })),
    ),
  ].filter(classificavel);
  const top10 = [...todos]
    .sort((a, b) => b.risco.valor - a.risco.valor || b.scorePct - a.scorePct)
    .slice(0, 10);

  const contagem: Record<NivelRisco, number> = { Baixo: 0, Médio: 0, Alto: 0, Crítico: 0 };
  fatoresGerais.forEach((f) => {
    if (classificavel(f)) contagem[f.risco.nivel] += 1;
  });
  setoresPublicaveis.forEach((s) =>
    s.fatores.forEach((f) => {
      if (classificavel(f)) contagem[f.risco.nivel] += 1;
    }),
  );

  const taxa =
    opts.totalConvidados && opts.totalConvidados > 0
      ? Math.min(100, Math.round((respostas.length / opts.totalConvidados) * 100))
      : undefined;

  // -------- GES cadastrados (todos os GES do sistema) --------
  // Conjunto de chaves "<codigoEmpresa lower>|<setor normalizado>" com pelo menos uma resposta.
  const setoresAvaliadosSet = new Set<string>();
  respostas.forEach((r) => {
    const setor = r.setor?.trim();
    if (!setor) return;
    setoresAvaliadosSet.add(gesMapKey((r.codigoEmpresa ?? "").trim(), setor));
  });
  // Agrupa todos os GES cadastrados por gesFormatado
  const gesAgg = new Map<string, GesCadastrado>();
  (opts.gesCadastrados ?? []).forEach((row) => {
    const setor = row.setor?.trim();
    const ges = row.ges?.trim();
    if (!setor || !ges) return;
    const gesFormatado = formatGes(ges);
    let g = gesAgg.get(gesFormatado);
    if (!g) {
      g = {
        ges,
        gesFormatado,
        label: gesFormatado,
        setores: [],
        avaliado: false,
        totalRespostas: 0,
      };
      gesAgg.set(gesFormatado, g);
    }
    const avaliado = setoresAvaliadosSet.has(gesMapKey((row.codigoEmpresa ?? "").trim(), setor));
    if (!g.setores.some((x) => normalizarChaveGes(x.setor) === normalizarChaveGes(setor))) {
      g.setores.push({ setor, avaliado });
    }
  });
  const respostasPorChave = new Map<string, number>();
  respostas.forEach((r) => {
    const setor = r.setor?.trim();
    if (!setor) return;
    const k = gesMapKey((r.codigoEmpresa ?? "").trim(), setor);
    respostasPorChave.set(k, (respostasPorChave.get(k) ?? 0) + 1);
  });
  const gesCadastrados: GesCadastrado[] = [...gesAgg.values()]
    .map((g) => {
      const setoresOrd = [...g.setores].sort((a, b) => a.setor.localeCompare(b.setor, "pt-BR"));
      const avaliado = setoresOrd.some((s) => s.avaliado);
      const total = setoresOrd.reduce((acc, s) => {
        // soma respostas dos setores; precisa código de empresa - tenta usar primeiro código disponível
        return (
          acc +
          (opts.gesCadastrados ?? [])
            .filter(
              (r) =>
                normalizarChaveGes(r.setor) === normalizarChaveGes(s.setor) &&
                formatGes(r.ges) === g.gesFormatado,
            )
            .reduce(
              (a, r) =>
                a +
                (respostasPorChave.get(gesMapKey((r.codigoEmpresa ?? "").trim(), s.setor)) ?? 0),
              0,
            )
        );
      }, 0);
      return {
        ...g,
        setores: setoresOrd,
        avaliado,
        totalRespostas: total,
        label: `${g.gesFormatado} — ${setoresOrd.map((s) => s.setor).join(" / ")}`,
      };
    })
    .sort((a, b) => {
      const na = Number(String(a.ges).replace(/\D/g, ""));
      const nb = Number(String(b.ges).replace(/\D/g, ""));
      if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
      return a.label.localeCompare(b.label, "pt-BR", { numeric: true });
    });
  // Aplica justificativas informadas pelo técnico (chave = gesFormatado)
  const justMap = opts.justificativasSemAvaliacao ?? {};
  gesCadastrados.forEach((g) => {
    const j = justMap[g.gesFormatado] || justMap[g.gesFormatado.toUpperCase()];
    if (j && j.trim()) g.justificativa = j.trim();
  });
  const gesAvaliados = gesCadastrados.filter((g) => g.avaliado);
  const gesSemAvaliacao = gesCadastrados.filter((g) => !g.avaliado);

  // ---- Inventário por GES (nunca agrupado) e estatística do questionário ----
  const ordemGes = (g: string | null) => Number(String(g ?? "").replace(/\D/g, "")) || 999;
  const funcoesDe = (arr: Resposta[]): FuncaoAgg[] => {
    const m = new Map<string, number>();
    arr.forEach((r) => {
      const f = r.cargo?.trim();
      if (f) m.set(f, (m.get(f) ?? 0) + 1);
    });
    return [...m.entries()].map(([funcao, n]) => ({ funcao, n })).sort((a, b) => b.n - a.n);
  };
  // Com relato, nenhum GES mostra assédio / eventos violentos (indicaria o setor).
  const relatos = relatosOfensivos(respostas, dims);
  const gesInventario: GesInventario[] = [...descritores]
    .sort(
      (a, b) => ordemGes(a.b.ges) - ordemGes(b.b.ges) || a.label.localeCompare(b.label, "pt-BR"),
    )
    .map((d) => ({
      label: d.label,
      ges: d.b.ges,
      n: d.b.items.length,
      funcoes: funcoesDe(d.b.items),
      perigos: gesAvaliacaoQualitativa(d.b.items.length)
        ? null
        : relatos.length
          ? semPerigosOfensivos(perigosDoGrupo(d.b.items, dims))
          : perigosDoGrupo(d.b.items, dims),
      respostas: d.b.items,
    }));
  const estatisticaQuestionario: LinhaEstatistica[] = [
    ...descritores
      .filter((d) => !agrupaveis.has(d))
      .sort((a, b) => ordemGes(a.b.ges) - ordemGes(b.b.ges))
      .map((d) => ({
        label: d.label,
        n: d.b.items.length,
        dominios: gesAvaliacaoQualitativa(d.b.items.length)
          ? null
          : dominiosDoGrupo(d.b.items, dims),
      })),
    ...gruposDemais.map((lista) => {
      const items = lista.flatMap((d) => d.b.items);
      return {
        label: `${ROTULO_DEMAIS_SETORES}: ${lista.map((d) => d.label).join("; ")}`,
        n: items.length,
        dominios: dominiosDoGrupo(items, dims),
      };
    }),
  ];

  const dataset: AepDataset = {
    gesInventario,
    estatisticaQuestionario,
    itensForaDoRisco: itensForaDoRisco(dims),
    empresa: opts.empresa,
    empresaNome: /todas as empresas/i.test(opts.empresaNome)
      ? "Consolidado Geral"
      : opts.empresaNome,
    setorFiltro: opts.setorFiltro,
    campanhaNome: opts.campanhaNome,
    periodo: opts.periodo ?? {},
    coleta: periodoDeColeta(respostas),
    responsavelTecnico: opts.responsavelTecnico,
    responsavelTec: opts.responsavelTec,
    emitidoEm: new Date().toLocaleString("pt-BR"),
    totalRespostas: respostas.length,
    versaoQuestionario: opts.versaoQuestionario,
    totalConvidados: opts.totalConvidados,
    taxaParticipacao: taxa,
    totaisTrabalhadores: {
      cadastrados: opts.totalTrabalhadoresCadastrados,
      abrangidos: opts.totalTrabalhadoresAbrangidos,
    },
    rascunho: opts.rascunho ?? false,
    fatoresGerais,
    indicadoresComplementares: indicadoresComplementaresDoQuestionario(dims, respostasConsolidado),
    dominiosNaoContemplados: dominiosNaoContemplados(dims),
    itensRespondidos: dims
      .flatMap((d) => d.questions)
      .filter((q) => respostas.some((r) => r.answers?.[q.id])).length,
    relatoOfensivo: relatos.length > 0,
    relatosOfensivos: relatos,
    fundamentacaoSeveridade: fundamentacaoSeveridade(dims),
    setores,
    top10,
    temGesIsolado: isoladas.length > 0,
    setorMaisCritico: setoresPublicaveis
      .filter((x) => x.riscoMaior)
      .sort((a, b) => b.riscoMaior!.valor - a.riscoMaior!.valor)[0],
    contagemNiveis: contagem,
    imp: calcularIMP(fatoresGerais),
    gesCadastrados,
    gesAvaliados,
    gesSemAvaliacao,
  };

  if (agruparPorGes) assertAgrupamentoGesAplicado(dataset);
  return dataset;
}
