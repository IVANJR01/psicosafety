import { MIN_RESPOSTAS_REPRESENTATIVAS } from "./exports/aep-data";

/**
 * Funções com menos de 3 respostas têm resultado atribuível à pessoa e não
 * podem ser exibidas sozinhas (Guia MTE, p. 10: manter o anonimato). Em vez
 * de omiti-las, somam-se num grupo "Demais funções agrupadas" quando são 2
 * ou mais e juntas têm 3 ou mais respostas.
 *
 * Setores e GES não usam este agrupamento: cada um aparece na própria linha
 * e, com menos de 3 respostas, o resultado quantitativo fica omitido.
 *
 * Um único grupo pequeno, ou pequenos que somados não chegam a 3, continuam
 * como estão: quem chama segue tratando-os como amostra protegida.
 */
export const ROTULO_DEMAIS_SETORES = "Demais setores agrupados";
export const ROTULO_DEMAIS_FUNCOES = "Demais funções agrupadas";

export type GrupoAgrupavel<T> = { chave: string; itens: T[]; agrupados?: string[] };

export function agruparGruposPequenos<T>(
  grupos: Map<string, T[]>,
  rotulo: string,
): GrupoAgrupavel<T>[] {
  const todos = [...grupos.entries()].map(([chave, itens]) => ({ chave, itens }));
  const pequenos = todos.filter((g) => g.itens.length < MIN_RESPOSTAS_REPRESENTATIVAS);
  const totalPequenos = pequenos.reduce((n, g) => n + g.itens.length, 0);
  if (pequenos.length < 2 || totalPequenos < MIN_RESPOSTAS_REPRESENTATIVAS) return todos;
  const nomes = pequenos.map((g) => g.chave).sort((a, b) => a.localeCompare(b, "pt-BR"));
  return [
    ...todos.filter((g) => g.itens.length >= MIN_RESPOSTAS_REPRESENTATIVAS),
    {
      chave: `${rotulo} (${nomes.join(", ")})`,
      itens: pequenos.flatMap((g) => g.itens),
      agrupados: nomes,
    },
  ];
}

/** Ordenação que deixa o grupo "Demais … agrupados" por último. */
export function ehGrupoAgrupado(chave: string): boolean {
  return chave.startsWith(ROTULO_DEMAIS_SETORES) || chave.startsWith(ROTULO_DEMAIS_FUNCOES);
}
