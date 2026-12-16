import { supabase } from "@/integrations/supabase/client";
import { gerarCodigoAleatorioSeguro } from "./plan-limits-server";

export type DenunciaCategoria =
  | "assedio_moral"
  | "assedio_sexual"
  | "violencia"
  | "ameaca"
  | "discriminacao"
  | "conflito"
  | "outros";

export const CATEGORIA_LABEL: Record<DenunciaCategoria, string> = {
  assedio_moral: "Assédio Moral",
  assedio_sexual: "Assédio Sexual",
  violencia: "Violência",
  ameaca: "Ameaça",
  discriminacao: "Discriminação",
  conflito: "Conflito Interpessoal",
  outros: "Outros",
};

export type DenunciaStatus = "recebida" | "em_analise" | "investigacao" | "concluida" | "arquivada";

export const STATUS_LABEL: Record<DenunciaStatus, string> = {
  recebida: "Recebida",
  em_analise: "Em análise",
  investigacao: "Em investigação",
  concluida: "Concluída",
  arquivada: "Arquivada",
};

export type Denuncia = {
  id: string;
  protocolo: string;
  consulta_token: string;
  empresa_id: string | null;
  codigo_empresa: string | null;
  categoria: DenunciaCategoria;
  descricao: string;
  setor: string | null;
  anonima: boolean;
  nome_denunciante: string | null;
  contato_denunciante: string | null;
  status: DenunciaStatus;
  parecer: string | null;
  created_at: string;
  updated_at: string;
};

function genProtocolo() {
  const y = new Date().getFullYear();
  return `D-${y}-${gerarCodigoAleatorioSeguro(6)}`;
}
function genToken() {
  return crypto
    .getRandomValues(new Uint8Array(12))
    .reduce((s, b) => s + b.toString(16).padStart(2, "0"), "");
}

function isRpcIndisponivel(err: any): boolean {
  const code = String(err?.code ?? "");
  const msg = String(err?.message ?? "");
  return (
    code === "42883" ||
    code === "PGRST202" ||
    /submeter_denuncia_publica/i.test(msg)
  );
}

export async function criarDenuncia(input: {
  codigoEmpresa?: string;
  categoria: DenunciaCategoria;
  descricao: string;
  setor?: string;
  anonima: boolean;
  nome?: string;
  contato?: string;
}): Promise<{ protocolo: string; token: string }> {
  const codigo = (input.codigoEmpresa || "").trim();
  if (!codigo) {
    throw new Error("Informe o nome/código da empresa para registrar a denúncia.");
  }

  // 1) Caminho preferencial via RPC SECURITY DEFINER (funciona para anônimos após bloqueio de SELECT em empresas)
  const { data: rpcData, error: rpcErr } = await supabase.rpc(
    "submeter_denuncia_publica" as any,
    {
      p_codigo_empresa: codigo,
      p_categoria: input.categoria,
      p_descricao: input.descricao,
      p_setor: input.setor || null,
      p_anonima: input.anonima,
      p_nome: input.anonima ? null : input.nome || null,
      p_contato: input.anonima ? null : input.contato || null,
    },
  );
  if (!rpcErr) {
    const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    if (row?.protocolo && row?.consulta_token) {
      return { protocolo: String(row.protocolo), token: String(row.consulta_token) };
    }
  } else if (!isRpcIndisponivel(rpcErr)) {
    const msg = String(rpcErr.message ?? "");
    if (msg.includes("empresa_nao_encontrada")) {
      throw new Error("Empresa não encontrada. Confira o nome/código informado pelo RH.");
    }
    if (msg.includes("descricao_curta")) {
      throw new Error("Descreva a ocorrência com pelo menos 10 caracteres.");
    }
    throw rpcErr;
  }

  // 2) Fallback antes da migration 20261216140000: utiliza get_empresa_publica sem .or() interpolado
  let empresa_id: string | null = null;
  let codigoNorm = codigo;
  const { data: empPub } = await supabase.rpc("get_empresa_publica" as any, { p_codigo: codigo });
  if (empPub && (empPub as any).id) {
    empresa_id = String((empPub as any).id);
    codigoNorm = String((empPub as any).codigo ?? codigo);
  } else {
    const [{ data: byCode }, { data: byName }] = await Promise.all([
      supabase.from("empresas").select("id,codigo").ilike("codigo", codigo).maybeSingle(),
      supabase.from("empresas").select("id,codigo").ilike("nome", codigo).maybeSingle(),
    ]);
    const match = byCode ?? byName;
    if (!match) {
      throw new Error("Empresa não encontrada. Confira o nome/código informado pelo RH.");
    }
    empresa_id = match.id;
    codigoNorm = match.codigo ?? codigo;
  }

  for (let i = 0; i < 5; i++) {
    const protocolo = genProtocolo();
    const consulta_token = genToken();
    const { error } = await supabase.from("denuncias" as any).insert({
      protocolo,
      consulta_token,
      empresa_id,
      codigo_empresa: codigoNorm,
      categoria: input.categoria,
      descricao: input.descricao,
      setor: input.setor || null,
      anonima: input.anonima,
      nome_denunciante: input.anonima ? null : input.nome || null,
      contato_denunciante: input.anonima ? null : input.contato || null,
    });
    if (!error) return { protocolo, token: consulta_token };
    if (!String(error.message).includes("duplicate")) throw error;
  }
  throw new Error("Não foi possível registrar a denúncia, tente novamente.");
}

export async function listarDenuncias(): Promise<Denuncia[]> {
  const { data, error } = await supabase
    .from("denuncias" as any)
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as Denuncia[];
}

export async function atualizarStatus(id: string, status: DenunciaStatus, parecer?: string) {
  const { error } = await supabase
    .from("denuncias" as any)
    .update({ status, parecer: parecer ?? null })
    .eq("id", id);
  if (error) throw error;
}

export async function consultarPorProtocolo(
  protocolo: string,
  token: string,
): Promise<Denuncia | null> {
  // Usa RPC SECURITY DEFINER — anônimo não tem mais SELECT direto na tabela.
  const { data, error } = await supabase.rpc("consultar_denuncia_publica" as any, {
    p_protocolo: protocolo,
    p_token: token,
  });
  if (error) return null;
  const row = Array.isArray(data) ? data[0] : data;
  return (row as unknown as Denuncia) ?? null;
}

// ---------- Auditoria de acesso ----------
export type DenunciaAcesso = {
  id: string;
  denuncia_id: string;
  user_id: string | null;
  user_email: string | null;
  acao: string;
  ip: string | null;
  user_agent: string | null;
  created_at: string;
};

export async function registrarAcessoDenuncia(denunciaId: string, acao: string = "view") {
  await supabase.rpc("registrar_acesso_denuncia" as any, {
    p_denuncia_id: denunciaId,
    p_acao: acao,
    p_ip: null,
    p_user_agent: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 300) : null,
  });
}

export async function listarAcessosDenuncia(denunciaId: string): Promise<DenunciaAcesso[]> {
  const { data, error } = await supabase
    .from("denuncia_acessos" as any)
    .select("*")
    .eq("denuncia_id", denunciaId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []) as unknown as DenunciaAcesso[];
}
