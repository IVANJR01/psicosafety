export type PaginaResultado<T> = {
  data: T[] | null;
  error: any;
};

/**
 * Busca todas as linhas em lotes determinísticos (`pageSize = 1000` por padrão),
 * verificando erro em cada lote e evitando duplicidades por `id` caso ocorram
 * inserções concorrentes entre páginas.
 *
 * O chamador deve sempre aplicar ordenação determinística com desempate por
 * `id` (ex.: `.order("created_at", { ascending: false }).order("id", { ascending: false })`).
 */
export async function fetchAllPaginado<T extends { id?: string | null }>(
  buildQuery: (from: number, to: number) => PromiseLike<PaginaResultado<T>>,
  pageSize = 1000,
): Promise<T[]> {
  const rows: T[] = [];
  const seenIds = new Set<string>();
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await buildQuery(from, from + pageSize - 1);
    if (error) throw error;
    const batch = data ?? [];
    for (const row of batch) {
      const rowId = typeof row.id === "string" ? row.id : null;
      if (rowId) {
        if (seenIds.has(rowId)) continue;
        seenIds.add(rowId);
      }
      rows.push(row);
    }
    if (batch.length < pageSize) break;
  }
  return rows;
}

/**
 * Monta filtro PostgREST `.or(...)` para contemplar respostas vinculadas por
 * `empresa_id` e respostas históricas/órfãs com `empresa_id IS NULL` cujo
 * `codigo_empresa` corresponda exatamente às empresas autorizadas.
 */
export function filtroRespostasEmpresasPostgrest(
  empresas: Array<{ id: string; codigo?: string | null }>,
): string | null {
  const ids = empresas.map((e) => e.id.trim()).filter(Boolean);
  if (ids.length === 0) return null;
  const codigos = [
    ...new Set(empresas.map((e) => (e.codigo ?? "").trim()).filter(Boolean)),
  ];
  if (ids.length === 1) {
    const id = ids[0];
    if (codigos.length === 0) return `empresa_id.eq.${id}`;
    const cod = codigos[0].replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return `empresa_id.eq.${id},and(empresa_id.is.null,codigo_empresa.eq."${cod}")`;
  }
  const idsList = ids.join(",");
  if (codigos.length === 0) return `empresa_id.in.(${idsList})`;
  const quotedCodigos = codigos
    .map((c) => `"${c.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`)
    .join(",");
  return `empresa_id.in.(${idsList}),and(empresa_id.is.null,codigo_empresa.in.(${quotedCodigos}))`;
}
