import { AGRAVOS, CATALOGO_20, type Perigo } from "@/lib/aep-catalogo";

/** Perigos do Guia MTE disponíveis para a avaliação de campo. */
export const PERIGOS_CAMPO = Object.keys(AGRAVOS) as Perigo[];

export type PerigoCampo = {
  perigo: Perigo;
  fonte: string;
  p: number;
  s: number;
  medidas: string;
  exposicao: string;
};

/** Mínimo de caracteres da justificativa (evita "ok", "ajustado"). */
export const MIN_JUSTIFICATIVA = 10;

/** Placeholder das medidas que a empresa já tem — nunca vem do plano de ação. */
export { PLACEHOLDER_MEDIDAS_EXISTENTES } from "@/lib/medidas-aep";

export type AjustePCampo = {
  /** Presente só quando o P de campo é diferente do questionário. */
  p?: number;
  justificativa: string;
  /** Medidas que a empresa já possui hoje — nunca vem do plano de ação. */
  medidas?: string;
  exposicao?: string;
};

export type AjustesPSetor = Partial<Record<Perigo, AjustePCampo>>;

export type AvaliacaoCampoSetor = {
  gesChave: string;
  processo: string;
  expostos: number | null;
  medidas: string;
  exposicao: string;
  perigos: PerigoCampo[];
  /** Ajuste de P, medidas e exposição por perigo. */
  ajustesP?: AjustesPSetor;
};

export type AvaliacoesCampo = Record<string, AvaliacaoCampoSetor>;

export function avaliacaoVazia(gesChave: string): AvaliacaoCampoSetor {
  return {
    gesChave,
    processo: "",
    expostos: null,
    medidas: "",
    exposicao: "",
    perigos: [],
    ajustesP: {},
  };
}

export function ajustePValido(
  ajuste: AjustePCampo | undefined,
): ajuste is AjustePCampo & { p: number } {
  return Boolean(
    ajuste &&
      Number.isInteger(ajuste.p) &&
      (ajuste.p ?? 0) >= 1 &&
      (ajuste.p ?? 0) <= 5 &&
      ajuste.justificativa.trim().length >= MIN_JUSTIFICATIVA,
  );
}

export function detalhePerigoVazio(): AjustePCampo {
  return { justificativa: "", medidas: "", exposicao: "" };
}

function detalheTemConteudo(d: AjustePCampo): boolean {
  return Boolean(
    d.p != null ||
      d.justificativa.trim() ||
      (d.medidas ?? "").trim() ||
      (d.exposicao ?? "").trim(),
  );
}

/** Lê o JSON do banco: medidas/exposição e, se houver, o P com justificativa. */
export function lerDetalhesPerigo(valor: unknown): AjustesPSetor {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return {};
  const out: AjustesPSetor = {};
  for (const [perigo, bruto] of Object.entries(valor as Record<string, unknown>)) {
    if (!PERIGOS_CAMPO.includes(perigo as Perigo) || !bruto || typeof bruto !== "object") continue;
    const item = bruto as Partial<AjustePCampo>;
    const p = Number(item.p);
    const detalhe: AjustePCampo = {
      justificativa: String(item.justificativa ?? "").trim(),
      medidas: String(item.medidas ?? "").trim(),
      exposicao: String(item.exposicao ?? "").trim(),
    };
    if (Number.isInteger(p) && p >= 1 && p <= 5) detalhe.p = p;
    if (detalheTemConteudo(detalhe)) out[perigo as Perigo] = detalhe;
  }
  return out;
}

/** Só os ajustes de P válidos (P 1–5 e justificativa). */
export function lerAjustesP(valor: unknown): AjustesPSetor {
  const out: AjustesPSetor = {};
  for (const [perigo, detalhe] of Object.entries(lerDetalhesPerigo(valor))) {
    if (ajustePValido(detalhe)) out[perigo as Perigo] = detalhe;
  }
  return out;
}

/** Mapas que `calcularInventario` e os PDFs já entendem. */
export function ajustesDasAvaliacoes(avaliacoes: AvaliacoesCampo): {
  ajustes: Record<string, Partial<Record<Perigo, number>>>;
  justificativas: Record<string, Partial<Record<Perigo, string>>>;
} {
  const ajustes: Record<string, Partial<Record<Perigo, number>>> = {};
  const justificativas: Record<string, Partial<Record<Perigo, string>>> = {};
  for (const setor of Object.values(avaliacoes)) {
    for (const [perigo, ajuste] of Object.entries(lerAjustesP(setor.ajustesP))) {
      if (!ajustePValido(ajuste)) continue;
      (ajustes[setor.gesChave] ??= {})[perigo as Perigo] = ajuste.p;
      (justificativas[setor.gesChave] ??= {})[perigo as Perigo] = ajuste.justificativa;
    }
  }
  return { ajustes, justificativas };
}

export function chaveRascunhoCampo(empresaId: string, campanhaId: string | null): string {
  return `psicosafety:aep-campo:${empresaId}:${campanhaId ?? "todas"}`;
}

/**
 * Rascunho antigo pode não ter `ajustesP`. Nesse caso o formulário mantém
 * os ajustes já salvos, para o próximo salvamento não apagá-los.
 */
export function mesclarAvaliacaoCampo(
  salva: AvaliacaoCampoSetor | undefined,
  rascunho: AvaliacaoCampoSetor | undefined,
  gesChave: string,
): AvaliacaoCampoSetor {
  const base = salva ?? avaliacaoVazia(gesChave);
  if (!rascunho) return { ...base, gesChave, ajustesP: base.ajustesP ?? {} };
  return {
    ...base,
    ...rascunho,
    gesChave,
    ajustesP: rascunho.ajustesP ?? base.ajustesP ?? {},
  };
}

/** Há algum dado de campo salvo para o setor. */
export function setorTemAvaliacaoCampo(a: AvaliacaoCampoSetor | undefined): boolean {
  if (!a) return false;
  return Boolean(
    a.processo.trim() ||
      a.expostos != null ||
      a.medidas.trim() ||
      a.exposicao.trim() ||
      a.perigos.length > 0 ||
      Object.keys(lerDetalhesPerigo(a.ajustesP)).length > 0,
  );
}

/** S de referência do Guia: a maior S dos itens daquele perigo. */
export function severidadeDoPerigo(perigo: Perigo): number {
  const itens = CATALOGO_20.filter((i) => i.perigo === perigo);
  return itens.length ? Math.max(...itens.map((i) => i.s)) : 4;
}

export function perigoCampoValido(p: PerigoCampo): boolean {
  return (
    PERIGOS_CAMPO.includes(p.perigo) &&
    p.fonte.trim().length > 0 &&
    Number.isInteger(p.p) &&
    p.p >= 1 &&
    p.p <= 5 &&
    Number.isInteger(p.s) &&
    p.s >= 1 &&
    p.s <= 5
  );
}

export function lerPerigosCampo(valor: unknown): PerigoCampo[] {
  if (!Array.isArray(valor)) return [];
  return valor.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const p = item as Partial<PerigoCampo>;
    if (!p.perigo || !PERIGOS_CAMPO.includes(p.perigo)) return [];
    const linha: PerigoCampo = {
      perigo: p.perigo,
      fonte: String(p.fonte ?? ""),
      p: Number(p.p),
      s: Number(p.s),
      medidas: String(p.medidas ?? ""),
      exposicao: String(p.exposicao ?? ""),
    };
    return perigoCampoValido(linha) ? [linha] : [];
  });
}

/** Compara rótulo do GES ignorando caixa, acento, NBSP e traço. */
export function normalizarChaveGesCampo(v: string | null | undefined): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/[—–−]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function valorPorChaveGes<T>(
  mapa: Record<string, T> | undefined,
  label: string,
): T | undefined {
  if (!mapa) return undefined;
  if (Object.prototype.hasOwnProperty.call(mapa, label)) return mapa[label];
  const alvo = normalizarChaveGesCampo(label);
  const hits = Object.entries(mapa).filter(([k]) => normalizarChaveGesCampo(k) === alvo);
  return hits[0]?.[1];
}

/** Avaliação salva do GES, mesmo se a chave diferir só por traço/caixa. */
export function avaliacaoDoGes(
  avaliacoes: AvaliacoesCampo | undefined,
  label: string,
): AvaliacaoCampoSetor | undefined {
  if (!avaliacoes) return undefined;
  const direta = valorPorChaveGes(avaliacoes, label);
  if (direta) return direta;
  const num = /ges\s*(\d+)/i.exec(normalizarChaveGesCampo(label));
  if (!num) return undefined;
  const n = num[1].replace(/^0+/, "") || "0";
  const porNumero = Object.values(avaliacoes).filter((a) => {
    const m = /ges\s*(\d+)/i.exec(normalizarChaveGesCampo(a.gesChave));
    return (m?.[1].replace(/^0+/, "") || "0") === n;
  });
  if (porNumero.length !== 1) return undefined;
  return porNumero.find((a) => a.processo.trim() || a.expostos != null) ?? porNumero[0];
}

/** Efetivo salvo em campo, no formato que a seção 03 já usa. */
export function efetivoDasAvaliacoes(avaliacoes: AvaliacoesCampo): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of Object.values(avaliacoes)) {
    if (a.expostos != null) out[a.gesChave] = a.expostos;
  }
  return out;
}
