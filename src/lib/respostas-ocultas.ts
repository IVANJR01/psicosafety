import { buscarTodas } from "@/lib/paginacao";

/**
 * Respostas ocultas (regra nº 1: nunca apagar). Uma resposta oculta continua
 * guardada em `respostas`, mas sai de todos os cálculos, telas e relatórios, e
 * pode voltar a qualquer momento.
 *
 * O estado fica na tabela `respostas_ocultas` (proposta em
 * supabase/propostas/respostas_ocultar_em_vez_de_apagar.sql). Enquanto a
 * proposta não é aplicada, a tabela não existe e nenhuma resposta está oculta.
 */

type ClienteMinimo = {
  from: (t: string) => {
    select: (c: string) => {
      order: (c: string) => {
        range: (
          de: number,
          ate: number,
        ) => PromiseLike<{ data: { resposta_id: string }[] | null; error: unknown }>;
      };
    };
  };
};

export async function idsRespostasOcultas(cliente: ClienteMinimo): Promise<Set<string>> {
  try {
    const linhas = await buscarTodas((de, ate) =>
      cliente.from("respostas_ocultas").select("resposta_id").order("resposta_id").range(de, ate),
    );
    return new Set(linhas.map((l) => l.resposta_id));
  } catch (e) {
    // Tabela ainda não criada (proposta não aplicada) ou sem permissão de
    // leitura: trata como "nenhuma oculta". Mostrar uma resposta a mais é
    // seguro; nunca se perde dado.
    console.warn("[respostas-ocultas] lista indisponível, nenhuma oculta aplicada:", e);
    return new Set();
  }
}

export function semOcultas<T extends { id: string }>(linhas: T[], ocultas: Set<string>): T[] {
  return ocultas.size === 0 ? linhas : linhas.filter((l) => !ocultas.has(l.id));
}
