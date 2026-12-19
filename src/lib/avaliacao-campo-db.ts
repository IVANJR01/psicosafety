import { supabase } from "@/integrations/supabase/client";
import {
  lerDetalhesPerigo,
  lerPerigosCampo,
  perigoCampoValido,
  type AvaliacaoCampoSetor,
  type AvaliacoesCampo,
} from "@/lib/avaliacao-campo";
import { aplicarFiltroCampanha, gravarPorChaveUnica } from "@/lib/grava-chave-unica";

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
  consulta = aplicarFiltroCampanha(consulta, campanhaId);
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
  const agora = new Date().toISOString();
  const perigos = avaliacao.perigos.filter(perigoCampoValido);
  const ajustes_p = lerDetalhesPerigo(avaliacao.ajustesP);
  const comuns = {
    processo: avaliacao.processo.trim(),
    expostos: avaliacao.expostos,
    medidas: avaliacao.medidas.trim(),
    exposicao: avaliacao.exposicao.trim(),
    perigos,
    ajustes_p,
    atualizado_em: agora,
  };
  await gravarPorChaveUnica(
    "aep_avaliacao_campo",
    empresaId,
    campanhaId,
    { ges_chave: avaliacao.gesChave },
    {
      empresa_id: empresaId,
      campanha_id: campanhaId,
      ges_chave: avaliacao.gesChave,
      ...comuns,
    },
    comuns,
  );
}
