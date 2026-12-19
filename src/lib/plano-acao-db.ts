import { supabase } from "@/integrations/supabase/client";
import {
  chaveAcaoPlano,
  statusPlanoValido,
  type AcaoPlano,
  type AcoesPlano,
} from "@/lib/plano-acao";

type LinhaBanco = {
  ges_chave: string;
  perigo: string;
  medidas: string | null;
  responsavel: string | null;
  prazo: string | null;
  acompanhamento: string | null;
  afericao: string | null;
  status: string | null;
};

function daLinha(row: LinhaBanco): AcaoPlano {
  return {
    gesChave: row.ges_chave,
    perigo: row.perigo,
    medidas: row.medidas ?? "",
    responsavel: row.responsavel ?? "",
    prazo: row.prazo ?? "",
    acompanhamento: row.acompanhamento ?? "",
    afericao: row.afericao ?? "",
    status: statusPlanoValido(row.status) ? row.status : "pendente",
  };
}

export async function carregarAcoesPlano(
  empresaId: string,
  campanhaId: string | null,
): Promise<AcoesPlano> {
  let consulta = supabase
    .from("aep_plano_acao")
    .select("ges_chave, perigo, medidas, responsavel, prazo, acompanhamento, afericao, status")
    .eq("empresa_id", empresaId);
  consulta = campanhaId ? consulta.eq("campanha_id", campanhaId) : consulta.is("campanha_id", null);
  const { data, error } = await consulta;
  if (error) throw error;
  const out: AcoesPlano = {};
  for (const row of (data ?? []) as LinhaBanco[]) {
    const acao = daLinha(row);
    out[chaveAcaoPlano(acao.gesChave, acao.perigo)] = acao;
  }
  return out;
}

export async function salvarAcaoPlano(
  empresaId: string,
  campanhaId: string | null,
  acao: AcaoPlano,
): Promise<void> {
  const payload = {
    empresa_id: empresaId,
    campanha_id: campanhaId,
    ges_chave: acao.gesChave,
    perigo: acao.perigo,
    medidas: acao.medidas.trim(),
    responsavel: acao.responsavel.trim(),
    prazo: acao.prazo.trim(),
    acompanhamento: acao.acompanhamento.trim(),
    afericao: acao.afericao.trim(),
    status: acao.status,
    atualizado_em: new Date().toISOString(),
  };
  let busca = supabase
    .from("aep_plano_acao")
    .select("id")
    .eq("empresa_id", empresaId)
    .eq("ges_chave", acao.gesChave)
    .eq("perigo", acao.perigo);
  busca = campanhaId ? busca.eq("campanha_id", campanhaId) : busca.is("campanha_id", null);
  const { data: existente, error: erroBusca } = await busca.maybeSingle();
  if (erroBusca) throw erroBusca;
  if (existente?.id) {
    const { error } = await supabase.from("aep_plano_acao").update(payload).eq("id", existente.id);
    if (error) throw error;
    return;
  }
  const { error } = await supabase.from("aep_plano_acao").insert(payload);
  if (error) throw error;
}
