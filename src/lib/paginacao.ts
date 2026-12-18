/**
 * O Supabase devolve no máximo 1.000 linhas por consulta, sem avisar. Acima
 * disso a empresa teria o risco calculado sobre parte das respostas. Esta
 * função busca página por página até acabar.
 *
 * A consulta montada deve ter ordenação estável (ex.: `.order("id")`), senão
 * linhas podem se repetir ou faltar entre as páginas.
 */
export async function buscarTodas<T>(
  montar: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  tamanhoPagina = 1000,
): Promise<T[]> {
  const todas: T[] = [];
  for (let de = 0; ; de += tamanhoPagina) {
    const { data, error } = await montar(de, de + tamanhoPagina - 1);
    if (error) throw error;
    const pagina = data ?? [];
    todas.push(...pagina);
    if (pagina.length < tamanhoPagina) return todas;
  }
}
