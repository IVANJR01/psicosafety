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

export type AvaliacaoCampoSetor = {
  gesChave: string;
  processo: string;
  expostos: number | null;
  medidas: string;
  exposicao: string;
  perigos: PerigoCampo[];
};

export type AvaliacoesCampo = Record<string, AvaliacaoCampoSetor>;

export function avaliacaoVazia(gesChave: string): AvaliacaoCampoSetor {
  return { gesChave, processo: "", expostos: null, medidas: "", exposicao: "", perigos: [] };
}

/** Há algum dado de campo salvo para o setor. */
export function setorTemAvaliacaoCampo(a: AvaliacaoCampoSetor | undefined): boolean {
  if (!a) return false;
  return Boolean(
    a.processo.trim() ||
      a.expostos != null ||
      a.medidas.trim() ||
      a.exposicao.trim() ||
      a.perigos.length > 0,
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

/** Efetivo salvo em campo, no formato que a seção 03 já usa. */
export function efetivoDasAvaliacoes(avaliacoes: AvaliacoesCampo): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of Object.values(avaliacoes)) {
    if (a.expostos != null) out[a.gesChave] = a.expostos;
  }
  return out;
}
