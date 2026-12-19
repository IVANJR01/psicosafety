import { supabase } from "@/integrations/supabase/client";
import {
  lerDetalhesPerigo,
  lerPerigosCampo,
  perigoCampoValido,
  type AvaliacaoCampoSetor,
  type AvaliacoesCampo,
} from "@/lib/avaliacao-campo";

type LinhaBanco = {
  ges_chave: string;
  processo: string | null;
  expostos: number | null;
  medidas: string | null;
  exposicao: string | null;
  perigos: unknown;
  ajustes_p?: unknown;
};

function daLinha(row: LinhaBanco): AvaliacaoCampoSetor {
  return {
    gesChave: row.ges_chave,
    processo: row.processo ?? "",
    expostos: row.expostos,
    medidas: row.medidas ?? "",
    exposicao: row.exposicao ?? "",
    perigos: lerPerigosCampo(row.perigos),
    ajustesP: lerDetalhesPerigo(row.ajustes_p),
  };
}

export async function carregarAvaliacoesCampo(
  empresaId: string,
  campanhaId: string | null,
): Promise<AvaliacoesCampo> {
  let consulta = supabase
    .from("aep_avaliacao_campo")
    .select("ges_chave, processo, expostos, medidas, exposicao, perigos, ajustes_p")
    .eq("empresa_id", empresaId);
  consulta = campanhaId ? consulta.eq("campanha_id", campanhaId) : consulta.is("campanha_id", null);
  const { data, error } = await consulta;
  if (error) throw error;
  const out: AvaliacoesCampo = {};
  for (const row of (data ?? []) as LinhaBanco[]) out[row.ges_chave] = daLinha(row);
  return out;
}

export async function salvarAvaliacaoCampo(
  empresaId: string,
  campanhaId: string | null,
  avaliacao: AvaliacaoCampoSetor,
): Promise<void> {
  const payload = {
    empresa_id: empresaId,
    campanha_id: campanhaId,
    ges_chave: avaliacao.gesChave,
    processo: avaliacao.processo.trim(),
    expostos: avaliacao.expostos,
    medidas: avaliacao.medidas.trim(),
    exposicao: avaliacao.exposicao.trim(),
    perigos: avaliacao.perigos.filter(perigoCampoValido),
    ajustes_p: lerDetalhesPerigo(avaliacao.ajustesP),
    atualizado_em: new Date().toISOString(),
  };
  let busca = supabase
    .from("aep_avaliacao_campo")
    .select("id")
    .eq("empresa_id", empresaId)
    .eq("ges_chave", avaliacao.gesChave);
  busca = campanhaId ? busca.eq("campanha_id", campanhaId) : busca.is("campanha_id", null);
  const { data: existente, error: erroBusca } = await busca.maybeSingle();
  if (erroBusca) throw erroBusca;
  if (existente?.id) {
    const { error } = await supabase
      .from("aep_avaliacao_campo")
      .update(payload)
      .eq("id", existente.id);
    if (error) throw error;
    return;
  }
  const { error } = await supabase.from("aep_avaliacao_campo").insert(payload);
  if (error) throw error;
}
