import type { Dimension } from "@/lib/copsoq";
import {
  AGRAVOS,
  DOMINIO_TITULO,
  enquadrarItem,
  type ItemCatalogo,
  type Perigo,
  type Sentido,
} from "@/lib/aep-catalogo";

/**
 * Cálculo automático P × S por perigo — mesmas fórmulas da planilha
 * "modelo_calculo_psicosafety_aep.xlsx".
 */

export type Nivel = "Trivial" | "Tolerável" | "Moderado" | "Substancial" | "Intolerável";

/** Criticidade (%) a partir da média 1–5 do item. */
export function criticidade(media: number, sentido: Sentido): number {
  const c = sentido === "direta" ? (media - 1) / 4 : (5 - media) / 4;
  return Math.min(100, Math.max(0, c * 100));
}

/**
 * P provisório (triagem): 0–20 → 1 · 21–40 → 2 · 41–60 → 3 · 61–80 → 4 · 81–100 → 5.
 *
 * Arredonda a 6 casas antes dos cortes: a criticidade do perigo é a média das
 * criticidades dos itens, e em ponto flutuante itens de médias 1; 2,2; 2,2
 * dão 20,000000000000004 — passaria de 20 e viraria P2 enquanto o PDF
 * imprime "20%" (P1 pela tabela).
 */
export function probabilidade(critBruta: number): 1 | 2 | 3 | 4 | 5 {
  const crit = Math.round(critBruta * 1e6) / 1e6;
  if (crit <= 20) return 1;
  if (crit <= 40) return 2;
  if (crit <= 60) return 3;
  if (crit <= 80) return 4;
  return 5;
}

export function nivelDoRisco(r: number): Nivel {
  if (r <= 3) return "Trivial";
  if (r <= 8) return "Tolerável";
  if (r <= 12) return "Moderado";
  if (r <= 15) return "Substancial";
  return "Intolerável";
}

/** Só Moderado, Substancial e Intolerável (R ≥ 9) entram no Plano de Ação. */
export function vaiParaPlano(r: number): boolean {
  return r >= 9;
}

export const P_ROTULO: Record<number, string> = {
  1: "Rara",
  2: "Pouco provável",
  3: "Possível",
  4: "Provável",
  5: "Muito provável",
};

export const S_ROTULO: Record<number, string> = {
  1: "Leve — desconforto leve e transitório",
  2: "Menor — fadiga mental leve",
  3: "Moderada — estresse ocupacional",
  4: "Maior — transtornos psicológicos / DORT",
  5: "Crítica — adoecimento ou lesão grave",
};

export const DIRETRIZ: Record<Nivel, string> = {
  Trivial: "Nenhuma ação corretiva necessária",
  Tolerável: "Manter controles e monitorar",
  Moderado: "Controle adicional — confirmar em campo",
  Substancial: "Controle necessário — prazo prioritário",
  Intolerável: "Ação imediata obrigatória",
};

/** Prazos máximos do plano (mesmos da seção de critérios). */
export const PRAZO: Record<Nivel, string> = {
  Intolerável: "Imediato (até 30 dias)",
  Substancial: "Até 90 dias",
  Moderado: "Até 180 dias",
  Tolerável: "Monitorar (até 12 meses)",
  Trivial: "—",
};

export type ResultadoItem = {
  item: ItemCatalogo;
  media: number;
  n: number;
  criticidade: number;
};

export type LinhaPerigo = {
  perigo: Perigo;
  itens: ResultadoItem[];
  /** Média da criticidade dos itens do perigo. */
  criticidade: number;
  /** P calculado pelo questionário (triagem). */
  pQuestionario: 1 | 2 | 3 | 4 | 5;
  /** P usado (pode ter sido ajustado pelo responsável técnico em campo). */
  p: 1 | 2 | 3 | 4 | 5;
  ajustado: boolean;
  /** S do perigo = a maior S entre os itens (NR-01, 1.5.4.4.4.1). */
  s: 1 | 2 | 3 | 4 | 5;
  r: number;
  nivel: Nivel;
  plano: boolean;
  agravos: string;
};

type RespostaMin = { answers: Record<string, unknown> };

/**
 * Respondentes mínimos para reconhecer relato de comportamento ofensivo.
 * A nota do item em si usa qualquer resposta válida: a NR-01 avalia o GES
 * mesmo com um trabalhador (1.5.4.3.1, "c").
 */
export const MIN_RESPOSTAS_ITEM = 3;

/** Itens respondidos do grupo, com média e criticidade. */
export function resultadosDosItens(respostas: RespostaMin[], dims: Dimension[]): ResultadoItem[] {
  const out: ResultadoItem[] = [];
  for (const d of dims) {
    for (const q of d.questions) {
      const item = enquadrarItem(d.id, q);
      if (!item) continue;
      const valores = respostas
        .map((r) => Number(r.answers?.[q.id]))
        .filter((v) => Number.isFinite(v) && v >= 1 && v <= 5);
      if (valores.length < 1) continue;
      const media = valores.reduce((a, b) => a + b, 0) / valores.length;
      out.push({ item, media, n: valores.length, criticidade: criticidade(media, item.sentido) });
    }
  }
  return out;
}

export function montarLinha(
  perigo: Perigo,
  itens: ResultadoItem[],
  pAjustado?: number,
): LinhaPerigo {
  const crit = itens.reduce((a, i) => a + i.criticidade, 0) / itens.length;
  const pQ = probabilidade(crit);
  const p = (pAjustado && pAjustado >= 1 && pAjustado <= 5 ? pAjustado : pQ) as LinhaPerigo["p"];
  const s = Math.max(...itens.map((i) => i.item.s)) as LinhaPerigo["s"];
  const r = p * s;
  return {
    perigo,
    itens,
    criticidade: crit,
    pQuestionario: pQ,
    p,
    ajustado: p !== pQ,
    s,
    r,
    nivel: nivelDoRisco(r),
    plano: vaiParaPlano(r),
    agravos: AGRAVOS[perigo],
  };
}

/** Uma linha por perigo do Guia MTE, do maior para o menor risco. */
export function perigosDoGrupo(
  respostas: RespostaMin[],
  dims: Dimension[],
  ajustesP: Partial<Record<Perigo, number>> = {},
): LinhaPerigo[] {
  const porPerigo = new Map<Perigo, ResultadoItem[]>();
  for (const it of resultadosDosItens(respostas, dims)) {
    porPerigo.set(it.item.perigo, [...(porPerigo.get(it.item.perigo) ?? []), it]);
  }
  return [...porPerigo.entries()]
    .map(([perigo, itens]) => montarLinha(perigo, itens, ajustesP[perigo]))
    .sort((a, b) => b.r - a.r || b.criticidade - a.criticidade);
}

/** Perigos de comportamentos ofensivos: relato tem tratamento sigiloso próprio. */
export const PERIGOS_OFENSIVOS: readonly Perigo[] = [
  "Assédio de qualquer natureza no trabalho",
  "Eventos violentos ou traumáticos",
];

export function ehPerigoOfensivo(perigo: Perigo): boolean {
  return PERIGOS_OFENSIVOS.includes(perigo);
}

/**
 * Com relato, nenhum GES mostra linha de assédio ou de eventos violentos: a
 * presença (ou a ausência) dessas linhas num setor indicaria de onde veio o
 * relato. O relato vai para uma linha única da empresa, sem setor.
 */
export function semPerigosOfensivos(linhas: LinhaPerigo[]): LinhaPerigo[] {
  return linhas.filter((l) => !ehPerigoOfensivo(l.perigo));
}

/**
 * Frequência mínima (1–5, já no sentido de risco) para contar como relato:
 * 4 = "Frequentemente", 5 = "Sempre". "Raramente" e "Às vezes" são episódios
 * pontuais e entram só pela média (decisão do responsável técnico, dez/2026).
 */
export const FREQUENCIA_MINIMA_RELATO = 4;
/** Criticidade média do perigo (0–100%) a partir da qual há relato mesmo sem frequência alta. */
export const CRITICIDADE_MINIMA_RELATO = 50;

/**
 * Perigos de comportamento ofensivo com relato, por gradação: ao menos uma
 * pessoa marcou "Frequentemente" ou "Sempre" num item do perigo, ou a
 * criticidade média do perigo chegou a 50%. Antes, um único "Raramente"
 * já virava relato. A média dilui (1 em
 * 22 com "Sempre" dá 5%), por isso a regra é por pessoa. Assédio (humilhação,
 * assédio moral/sexual, discriminação) e eventos violentos (ameaça,
 * intimidação, agressão) são separados, para não rotular violência como
 * assédio. Exige 3+ respondentes no perigo; nunca diz quantos nem de onde.
 */
export function relatosOfensivos(respostas: RespostaMin[], dims: Dimension[]): Perigo[] {
  const out: Perigo[] = [];
  for (const perigo of PERIGOS_OFENSIVOS) {
    const itens = dims.flatMap((d) =>
      d.questions
        .map((q) => ({ q, item: enquadrarItem(d.id, q) }))
        .filter(({ item }) => item?.perigo === perigo),
    );
    if (!itens.length) continue;
    let respondentes = 0;
    let relato = false;
    const todos: number[] = [];
    for (const r of respostas) {
      const riscos = itens
        .map(({ q, item }) => {
          const v = Number(r.answers?.[q.id]);
          if (!Number.isFinite(v) || v < 1 || v > 5) return null;
          return item!.sentido === "invertida" ? 6 - v : v;
        })
        .filter((v): v is number => v !== null);
      if (!riscos.length) continue;
      respondentes += 1;
      todos.push(...riscos);
      if (riscos.some((v) => v >= FREQUENCIA_MINIMA_RELATO)) relato = true;
    }
    const criticidade = todos.length
      ? (todos.reduce((a, v) => a + (v - 1) / 4, 0) / todos.length) * 100
      : 0;
    if (criticidade >= CRITICIDADE_MINIMA_RELATO) relato = true;
    if (relato && respondentes >= MIN_RESPOSTAS_ITEM) out.push(perigo);
  }
  return out;
}

/** Criticidade média por domínio (tabela estatística do questionário). */
export function dominiosDoGrupo(
  respostas: RespostaMin[],
  dims: Dimension[],
): Array<{ dominio: string; titulo: string; criticidade: number }> {
  const porDom = new Map<string, number[]>();
  for (const it of resultadosDosItens(respostas, dims)) {
    porDom.set(it.item.dominio, [...(porDom.get(it.item.dominio) ?? []), it.criticidade]);
  }
  return Object.keys(DOMINIO_TITULO)
    .filter((d) => porDom.has(d))
    .map((d) => {
      const v = porDom.get(d)!;
      return {
        dominio: d,
        titulo: DOMINIO_TITULO[d],
        criticidade: v.reduce((a, b) => a + b, 0) / v.length,
      };
    });
}

/** Perguntas da versão que não entram no risco (sintomas, satisfação, proteção, sem enquadramento). */
export function itensForaDoRisco(dims: Dimension[]): number {
  return dims.reduce((n, d) => n + d.questions.filter((q) => !enquadrarItem(d.id, q)).length, 0);
}

export function fmtPct(v: number): string {
  const r = Math.round(v * 10) / 10;
  return `${Number.isInteger(r) ? r : r.toFixed(1).replace(".", ",")}%`;
}
