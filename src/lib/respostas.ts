import { supabase } from "@/integrations/supabase/client";
import {
  COPSOQ_II_BR_ITENS,
  VERSAO_COPSOQ_II_BR_CODIGO,
  ehVersaoCopsoqIIBr,
  versaoVigenteInfo,
  type Answers,
} from "./copsoq";
import { fetchAllPaginado } from "./supabase-paginacao";

export type Resposta = {
  id: string;
  empresaId?: string | null;
  codigoEmpresa: string;
  nomeEmpresa: string;
  setor: string;
  cargo: string;
  answers: Answers;
  criadoEm: string;
  campanhaId?: string | null;
  /**
   * Versão do instrumento sob a qual esta resposta foi coletada.
   *
   * `answers` é indexado pelo código da pergunta, e o mesmo código significa
   * coisas diferentes em versões diferentes — "a2" era previsibilidade num
   * instrumento e pode ser outra coisa no seguinte. Sem saber a versão, não há
   * como pontuar corretamente.
   *
   * Nulo apenas em respostas anteriores ao versionamento.
   */
  versaoId?: string | null;
};

function mapRow(r: any): Resposta {
  return {
    id: r.id,
    empresaId: r.empresa_id ?? null,
    codigoEmpresa: r.codigo_empresa,
    nomeEmpresa: r.nome_empresa,
    setor: r.setor ?? "",
    cargo: r.funcao ?? "",
    answers: r.answers as Answers,
    criadoEm: r.created_at,
    campanhaId: r.campanha_id ?? null,
    versaoId: r.versao_id ?? null,
  };
}

/**
 * @deprecated Não usar em painéis sem verificação explícita de papel técnico no servidor.
 * Utilizar `getDadosPainelAdmin` (`admin-respostas.functions.ts`).
 */
export async function listRespostas(): Promise<Resposta[]> {
  const rows = await fetchAllPaginado<any>((from, to) =>
    supabase
      .from("respostas")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to),
  );
  return rows.map(mapRow);
}

/**
 * @deprecated Não usar em visualizações gerenciais do Portal da Empresa (expõe linhas
 * individuais via RLS atual `"Empresa users read own respostas"` até a remoção dessa
 * policy por migration). Usar `getResumoGerencialEmpresa` (`empresa-resumo.functions.ts`).
 */
export async function listRespostasEmpresa(empresaId: string): Promise<Resposta[]> {
  const rows = await fetchAllPaginado<any>((from, to) =>
    supabase
      .from("respostas")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to),
  );
  return rows.map(mapRow);
}

const UUID_VERSAO_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODIGOS_COPSOQ_II_BR_SET = new Set(COPSOQ_II_BR_ITENS.map((i) => i.codigoOriginal));
const CODIGO_LEGADO_RE = /^(d\d+|a\d+|r\d+|i\d+|s\d+|o\d+|p\d+|of\d+|q\d+)$/i;

export function ehUuidVersaoValido(versaoId: string): boolean {
  return UUID_VERSAO_RE.test(versaoId.trim());
}

/**
 * Impede gravação cruzada entre versões distintas (ex.: respostas `d1..of6`
 * rotuladas como `copsoq-ii-br-v1` ou respostas `1A..23` rotuladas como `interno-v1`).
 */
export function validarCoerenciaRespostasVersao(
  versao: { id?: string | null; codigo?: string | null } | string | null | undefined,
  answers: Record<string, unknown>,
): void {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    throw new Error("Respostas inválidas (answers_invalidas).");
  }
  const keys = Object.keys(answers).filter((k) => !k.endsWith("_fontes") && !k.endsWith("__fontes"));
  if (keys.length === 0) return;

  const temOficial = keys.some((k) => CODIGOS_COPSOQ_II_BR_SET.has(k));
  const temLegado = keys.some((k) => CODIGO_LEGADO_RE.test(k));

  const ehOficial =
    typeof versao === "string"
      ? ehVersaoCopsoqIIBr(versao)
      : ehVersaoCopsoqIIBr(
          versao?.id || versao?.codigo
            ? { id: versao?.id ?? "", codigo: versao?.codigo ?? "" }
            : null,
        );
  const codigo = typeof versao === "string" ? versao : (versao?.codigo ?? "");

  if (ehOficial && temLegado) {
    throw new Error(
      "Respostas de estrutura legada incompatíveis com a versão COPSOQ II-Br selecionada (versao_incompativel).",
    );
  }
  if (codigo === "interno-v1" && temOficial) {
    throw new Error(
      "Respostas do COPSOQ II-Br não podem ser gravadas sob a versão interno-v1 (versao_incompativel).",
    );
  }
}

export function resolverVersaoExplicitaParaGravacao(params: {
  versaoId?: string | null;
  versaoCodigo?: string | null;
  permitirNuloHistorico?: boolean;
}): string | null {
  if (params.versaoId !== undefined) {
    if (params.versaoId === null) {
      if (params.permitirNuloHistorico) return null;
      const vigente = versaoVigenteInfo();
      return vigente?.id && ehUuidVersaoValido(vigente.id) ? vigente.id : null;
    }
    const idTrim = params.versaoId.trim();
    if (!idTrim || !ehUuidVersaoValido(idTrim)) {
      throw new Error("Identificador de versão inválido (versao_invalida).");
    }
    return idTrim;
  }

  if (params.permitirNuloHistorico) {
    return null;
  }
  const vigente = versaoVigenteInfo();
  if (vigente?.id) {
    if (!ehUuidVersaoValido(vigente.id)) {
      throw new Error("Identificador de versão inválido (versao_invalida).");
    }
    return vigente.id;
  }
  return null;
}

function mapErroSubmissaoResposta(error: { message?: string }, fallbackMsg?: string): Error {
  const msg = String(error.message ?? "");
  if (msg.includes("campanha_nao_encontrada")) return new Error("Campanha não encontrada");
  if (msg.includes("campanha_inativa")) return new Error("Campanha inativa");
  if (msg.includes("campanha_nao_iniciada")) return new Error("Campanha ainda não iniciada");
  if (msg.includes("campanha_encerrada")) return new Error("Campanha encerrada");
  if (msg.includes("setor_fora_do_escopo"))
    return new Error("Este setor/GES não faz parte do escopo desta campanha.");
  if (msg.includes("link_expirado")) return new Error("Link expirado");
  if (msg.includes("assinatura_invalida")) return new Error("Link inválido");
  if (msg.includes("empresa_nao_encontrada")) return new Error("Empresa não encontrada");
  if (msg.includes("versao_invalida"))
    return new Error("Identificador de versão inválido ou não cadastrado (versao_invalida).");
  if (msg.includes("respostas_incompativeis_com_versao"))
    return new Error("Respostas incompatíveis com a versão do questionário selecionada.");
  if (msg.includes("versao_vigente_nao_configurada"))
    return new Error("Nenhuma versão vigente do questionário está configurada no servidor.");
  return fallbackMsg ? new Error(fallbackMsg) : new Error(msg);
}

export async function saveResposta(r: {
  codigoEmpresa: string;
  nomeEmpresa: string;
  setor: string;
  cargo: string;
  answers: Answers | Record<string, unknown>;
  exp?: number;
  sig?: string;
  campanhaCodigo?: string;
  versaoId?: string | null;
  versaoCodigo?: string | null;
}): Promise<void> {
  const pVersaoId = resolverVersaoExplicitaParaGravacao({
    versaoId: r.versaoId,
    versaoCodigo: r.versaoCodigo,
    permitirNuloHistorico: false,
  });
  const metaVersao = {
    id: pVersaoId,
    codigo: r.versaoCodigo ?? versaoVigenteInfo()?.codigo ?? (pVersaoId === VERSAO_COPSOQ_II_BR_CODIGO ? VERSAO_COPSOQ_II_BR_CODIGO : null),
  };
  validarCoerenciaRespostasVersao(metaVersao, r.answers as Record<string, unknown>);

  // 1) Código de campanha → RPC com vigência server-side e versão explícita
  if (r.campanhaCodigo) {
    const { error } = await supabase.rpc("submeter_resposta_campanha" as any, {
      p_codigo: r.campanhaCodigo,
      p_setor: r.setor || null,
      p_funcao: r.cargo || null,
      p_answers: r.answers as any,
      p_versao_id: pVersaoId,
    });
    if (error) {
      throw mapErroSubmissaoResposta(error);
    }
    return;
  }

  // 2) Link assinado (HMAC) → RPC valida assinatura no servidor e registra versão explícita
  if (r.sig && r.exp) {
    const { error } = await supabase.rpc("submeter_resposta_assinada" as any, {
      p_codigo: r.codigoEmpresa,
      p_exp: r.exp,
      p_sig: r.sig,
      p_setor: r.setor || null,
      p_funcao: r.cargo || null,
      p_answers: r.answers as any,
      p_versao_id: pVersaoId,
    });
    if (error) {
      throw mapErroSubmissaoResposta(error);
    }
    return;
  }

  // 3) Fallback legado com versão explícita
  const { error } = await supabase.rpc("submeter_resposta_publica" as any, {
    p_codigo: r.codigoEmpresa,
    p_setor: r.setor || null,
    p_funcao: r.cargo || null,
    p_answers: r.answers as any,
    p_exp: r.exp ?? null,
    p_versao_id: pVersaoId,
  });
  if (error) {
    throw mapErroSubmissaoResposta(error);
  }
}

// ---------- Import histórico (admin) ----------
export type ImportRespostaRow = {
  codigoEmpresa: string;
  setor?: string;
  funcao?: string;
  answers: Answers | Record<string, unknown>;
  criadoEm?: string;
  versaoId?: string | null;
  versaoCodigo?: string | null;
};
export type ImportRespostasResult = {
  inseridas: number;
  erros: { linha: number; mensagem: string }[];
};

export async function bulkImportRespostas(
  rows: ImportRespostaRow[],
): Promise<ImportRespostasResult> {
  const out: ImportRespostasResult = { inseridas: 0, erros: [] };
  for (let i = 0; i < rows.length; i++) {
    const linha = i + 2;
    const r = rows[i];
    if (!r.codigoEmpresa?.trim()) {
      out.erros.push({ linha, mensagem: "codigo_empresa vazio" });
      continue;
    }

    let pVersaoId: string | null = null;
    try {
      pVersaoId = resolverVersaoExplicitaParaGravacao({
        versaoId: r.versaoId,
        versaoCodigo: r.versaoCodigo,
        permitirNuloHistorico: true,
      });
      validarCoerenciaRespostasVersao(
        { id: pVersaoId, codigo: r.versaoCodigo ?? null },
        r.answers as Record<string, unknown>,
      );
    } catch (validationErr: any) {
      out.erros.push({
        linha,
        mensagem: validationErr?.message ?? "identificador de versão inválido",
      });
      continue;
    }

    const { error } = await supabase.rpc("inserir_resposta_admin" as any, {
      p_codigo: r.codigoEmpresa,
      p_setor: r.setor || null,
      p_funcao: r.funcao || null,
      p_answers: r.answers as any,
      p_created_at: r.criadoEm ?? null,
      p_versao_id: pVersaoId,
    });
    if (error) {
      const msg = String(error.message);
      if (msg.includes("empresa_nao_encontrada"))
        out.erros.push({ linha, mensagem: "empresa não encontrada" });
      else if (msg.includes("permissao_negada"))
        out.erros.push({ linha, mensagem: "sem permissão (admin)" });
      else if (msg.includes("versao_invalida"))
        out.erros.push({ linha, mensagem: "identificador de versão inválido (versao_invalida)" });
      else if (msg.includes("respostas_incompativeis_com_versao"))
        out.erros.push({ linha, mensagem: "respostas incompatíveis com a versão informada" });
      else out.erros.push({ linha, mensagem: msg });
    } else {
      out.inseridas++;
    }
  }
  return out;
}
