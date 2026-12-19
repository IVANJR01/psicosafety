import { supabase } from "@/integrations/supabase/client";
import { aplicarFiltroCampanha, gravarPorChaveUnica } from "@/lib/grava-chave-unica";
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
  consulta = aplicarFiltroCampanha(consulta, campanhaId);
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
  const agora = new Date().toISOString();
  const comuns = {
    medidas: acao.medidas.trim(),
    responsavel: acao.responsavel.trim(),
    prazo: acao.prazo.trim(),
    acompanhamento: acao.acompanhamento.trim(),
    afericao: acao.afericao.trim(),
    status: acao.status,
    atualizado_em: agora,
  };
  await gravarPorChaveUnica(
    "aep_plano_acao",
    empresaId,
    campanhaId,
    { ges_chave: acao.gesChave, perigo: acao.perigo },
    {
      empresa_id: empresaId,
      campanha_id: campanhaId,
      ges_chave: acao.gesChave,
      perigo: acao.perigo,
      ...comuns,
    },
    comuns,
  );
}
