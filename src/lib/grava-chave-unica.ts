import { supabase } from "@/integrations/supabase/client";
import { ehViolacaoUnica } from "@/lib/supabase-erro";

type TabelaUnica = "aep_avaliacao_campo" | "aep_plano_acao";

/**
 * Índice único usa `coalesce(campanha_id, '000…')`, então `.is(null)` / `.eq(id)`
 * é o filtro correto — não dá para usar `onConflict` no PostgREST (42P10).
 */
export function aplicarFiltroCampanha<
  T extends { eq: (coluna: string, valor: string) => T; is: (coluna: string, valor: null) => T },
>(consulta: T, campanhaId: string | null): T {
  return campanhaId ? consulta.eq("campanha_id", campanhaId) : consulta.is("campanha_id", null);
}

export async function buscarIdPorChaveUnica(
  tabela: TabelaUnica,
  empresaId: string,
  campanhaId: string | null,
  extras: Record<string, string>,
): Promise<string | null> {
  let consulta = supabase.from(tabela).select("id").eq("empresa_id", empresaId);
  for (const [coluna, valor] of Object.entries(extras)) {
    consulta = consulta.eq(coluna, valor);
  }
  consulta = aplicarFiltroCampanha(consulta, campanhaId);
  const { data, error } = await consulta.maybeSingle();
  if (error) throw error;
  const id = (data as { id?: unknown } | null)?.id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

export async function gravarPorChaveUnica(
  tabela: TabelaUnica,
  empresaId: string,
  campanhaId: string | null,
  extras: Record<string, string>,
  payloadInsert: Record<string, unknown>,
  payloadUpdate: Record<string, unknown>,
): Promise<void> {
  const existente = await buscarIdPorChaveUnica(tabela, empresaId, campanhaId, extras);
  if (existente) {
    const { error } = await supabase.from(tabela).update(payloadUpdate as never).eq("id", existente);
    if (error) throw error;
    return;
  }
  const { error } = await supabase.from(tabela).insert(payloadInsert as never);
  if (!error) return;
  if (!ehViolacaoUnica(error)) throw error;
  const concorrente = await buscarIdPorChaveUnica(tabela, empresaId, campanhaId, extras);
  if (!concorrente) throw error;
  const { error: erroUpdate } = await supabase
    .from(tabela)
    .update(payloadUpdate as never)
    .eq("id", concorrente);
  if (erroUpdate) throw erroUpdate;
}
