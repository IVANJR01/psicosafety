import { isPerfilTecnicoSst } from "./auth";
import type { CampanhaComEmpresa } from "./campanhas";
import type { Dimension } from "./copsoq";
import {
  montarResumoGerencialEmpresa,
  type ResumoGerencialEmpresa,
  type VersaoResumoMeta,
} from "./empresa-resumo-server";
import type { Empresa } from "./empresas";
import type { Resposta } from "./respostas";
import { grupoSelecionado, separarPorVersao } from "./versoes-respostas";

export type EmpresaComOwner = Empresa & { owner_user_id?: string | null };

export type PainelAdminDados =
  | {
      modo: "tecnico";
      podeVerQualitativoSst: true;
      ehAdmin: boolean;
      empresas: Empresa[];
      campanhas: CampanhaComEmpresa[];
      respostas: Resposta[];
      resumos: [];
    }
  | {
      modo: "agregado_gerencial";
      podeVerQualitativoSst: false;
      ehAdmin: false;
      empresas: Empresa[];
      campanhas: CampanhaComEmpresa[];
      /** Sempre vazio para perfis sem papel explícito `admin`/`tecnico`. */
      respostas: [];
      resumos: ResumoGerencialEmpresa[];
    };

export type ResultadoAutorizacaoExclusao =
  { ok: true; motivoSanitizado: string } | { ok: false; status: 400 | 403; erro: string };

/**
 * Política de exclusão excepcional de resposta órfã/inválida:
 * - Somente `admin` pode excluir (técnico SST, consultor e visualizador não possuem exclusão direta).
 * - Se `requestedEmpresaId` for informado, deve corresponder exatamente à empresa da resposta.
 * - Respostas já vinculadas a um setor devem passar por correção de setor, preservando o registro.
 * - Exige motivo auditável com pelo menos 10 caracteres.
 */
export function autorizarExclusaoRespostaExcepcional(params: {
  roles: ReadonlyArray<string>;
  setorAtual: string | null | undefined;
  motivo: string | null | undefined;
  requestedEmpresaId?: string | null;
  targetEmpresaId?: string | null;
}): ResultadoAutorizacaoExclusao {
  if (!params.roles.includes("admin")) {
    return {
      ok: false,
      status: 403,
      erro: "Ocultar resposta é restrito ao perfil Administrador.",
    };
  }
  if (params.requestedEmpresaId && params.requestedEmpresaId !== params.targetEmpresaId) {
    return {
      ok: false,
      status: 403,
      erro: "Acesso negado: resposta pertence a outra organização.",
    };
  }
  if (params.setorAtual && params.setorAtual.trim().length > 0) {
    return {
      ok: false,
      status: 403,
      erro: "Respostas com setor atribuído devem ser corrigidas pelo saneamento, sem ocultar.",
    };
  }
  const motivoLimpo = String(params.motivo ?? "").trim();
  if (motivoLimpo.length < 10) {
    return {
      ok: false,
      status: 400,
      erro: "Informe um motivo detalhado (mínimo 10 caracteres) para registro de auditoria.",
    };
  }
  return { ok: true, motivoSanitizado: motivoLimpo };
}

export type ExclusaoRespostaDbDeps = {
  fetchUserRoles: (userId: string) => Promise<string[]>;
  fetchRespostaMeta: (respostaId: string) => Promise<{
    id: string;
    empresa_id: string | null;
    setor: string | null;
  } | null>;
  executarRpcAtomica: (args: {
    p_resposta_id: string;
    p_motivo: string;
    p_empresa_id: string | null;
    p_admin_user_id: string;
  }) => Promise<{
    data: { ok: boolean; audit_id?: string | null; resposta_id?: string } | null;
    error: { code?: string; message?: string; details?: string } | null;
  }>;
};

/**
 * Orquestrador server-side para OCULTAR uma resposta (regra nº 1: nunca apagar
 * respostas). A resposta continua guardada, sai dos cálculos e pode voltar.
 * A ocultação ocorre EXCLUSIVAMENTE dentro da RPC transacional
 * `ocultar_resposta_auditada` (proposta em supabase/propostas/), que grava a
 * trilha de auditoria na mesma transação. Até a proposta ser aplicada no
 * banco, a RPC não existe e nada é alterado.
 */
export async function executarOcultacaoRespostaServer(
  deps: ExclusaoRespostaDbDeps,
  params: {
    userId: string;
    respostaId: string;
    empresaId?: string | null;
    motivo: string;
  },
): Promise<{ ok: true; id: string; auditId: string | null }> {
  const [roles, row] = await Promise.all([
    deps.fetchUserRoles(params.userId),
    deps.fetchRespostaMeta(params.respostaId),
  ]);

  if (!row) {
    if (!roles.includes("admin")) {
      throw new Response("Ocultar resposta é restrito ao perfil Administrador.", { status: 403 });
    }
    throw new Response("Resposta não encontrada.", { status: 404 });
  }

  const authCheck = autorizarExclusaoRespostaExcepcional({
    roles,
    setorAtual: row.setor,
    motivo: params.motivo,
    requestedEmpresaId: params.empresaId ?? null,
    targetEmpresaId: row.empresa_id,
  });
  if (!authCheck.ok) {
    throw new Response(authCheck.erro, { status: authCheck.status });
  }

  const { data: rpcData, error: rpcErr } = await deps.executarRpcAtomica({
    p_resposta_id: row.id,
    p_motivo: authCheck.motivoSanitizado,
    p_empresa_id: params.empresaId ?? row.empresa_id ?? null,
    p_admin_user_id: params.userId,
  });

  if (rpcErr) {
    const msg = `${rpcErr.message ?? ""} ${rpcErr.details ?? ""}`.trim();
    const code = rpcErr.code ?? "";
    if (msg.includes("resposta_com_setor_proibe_exclusao")) {
      throw new Response(
        "Conflito: a resposta recebeu classificação de setor concorrentemente; nada foi ocultado.",
        { status: 409 },
      );
    }
    if (msg.includes("permissao_negada_admin") || msg.includes("empresa_divergente")) {
      throw new Response("Acesso negado para ocultar a resposta.", { status: 403 });
    }
    if (msg.includes("resposta_nao_encontrada") || code === "P0002") {
      throw new Response("Conflito: resposta alterada concorrentemente antes da confirmação.", {
        status: 409,
      });
    }
    if (code === "PGRST202" || code === "42883" || /could not find the function/i.test(msg)) {
      throw new Response(
        "A opção de ocultar ainda não está ativa no banco: aplique a proposta " +
          "supabase/propostas/respostas_ocultar_em_vez_de_apagar.sql. Nada foi alterado.",
        { status: 503 },
      );
    }
    if (msg.includes("motivo_invalido") || code === "22023") {
      throw new Response(
        "Informe um motivo detalhado (mínimo 10 caracteres) para registro de auditoria.",
        { status: 400 },
      );
    }
    throw new Response(
      "Falha ao persistir trilha de auditoria; nada foi ocultado e a resposta segue como estava.",
      { status: 500 },
    );
  }

  if (!rpcData?.ok) {
    throw new Response("Ocultação auditada não confirmada; a resposta segue como estava.", {
      status: 500,
    });
  }

  return {
    ok: true,
    id: rpcData.resposta_id ?? row.id,
    auditId: rpcData.audit_id ?? null,
  };
}

/**
 * Monta o payload administrativo no servidor aplicando duas barreiras:
 * 1. Escopo organizacional: somente `admin` vê todas as empresas; `tecnico`,
 *    `consultor`, `visualizador` e demais recebem apenas empresas onde são
 *    `owner_user_id` ou vinculados via `profile.empresa_id`.
 * 2. Princípio do menor privilégio: somente `admin` ou `tecnico` explícito
 *    recebem `respostas` brutas (`modo: "tecnico"`). `visualizador` e
 *    `consultor` sem papel técnico recebem `respostas: []` e apenas `resumos`
 *    agregados com proteção de `< 3` e anti-inferência estatística.
 */
export function montarPayloadPainelAdmin(params: {
  userId: string;
  roles: ReadonlyArray<string>;
  profileEmpresaId: string | null;
  empresas: EmpresaComOwner[];
  campanhas: CampanhaComEmpresa[];
  respostas: Resposta[];
  dimensoesPorVersao: Map<string, Dimension[]>;
  versoesCatalogo: ReadonlyArray<VersaoResumoMeta>;
}): PainelAdminDados {
  const {
    userId,
    roles,
    profileEmpresaId,
    empresas,
    campanhas,
    respostas,
    dimensoesPorVersao,
    versoesCatalogo,
  } = params;

  const ehAdmin = roles.includes("admin");
  const empresasPermitidas = ehAdmin
    ? empresas
    : empresas.filter(
        (e) =>
          (!!e.owner_user_id && e.owner_user_id === userId) ||
          (!!profileEmpresaId && e.id === profileEmpresaId),
      );

  const idsPermitidos = new Set(empresasPermitidas.map((e) => e.id));
  const codigosPermitidos = new Set(empresasPermitidas.map((e) => e.codigo));

  const campanhasPermitidas = campanhas.filter((c) => idsPermitidos.has(c.empresa_id));
  const respostasPermitidas = respostas.filter(
    (r) =>
      (!!r.empresaId && idsPermitidos.has(r.empresaId)) || codigosPermitidos.has(r.codigoEmpresa),
  );

  // Remove `owner_user_id` ao serializar `empresas` para o cliente.
  const empresasPublicas: Empresa[] = empresasPermitidas.map(
    ({ owner_user_id: _o, ...rest }) => rest,
  );

  if (isPerfilTecnicoSst(roles)) {
    return {
      modo: "tecnico",
      podeVerQualitativoSst: true,
      ehAdmin,
      empresas: empresasPublicas,
      campanhas: campanhasPermitidas,
      respostas: respostasPermitidas,
      resumos: [],
    };
  }

  const resumos: ResumoGerencialEmpresa[] = empresasPermitidas.map((emp) => {
    const respsEmp = respostasPermitidas.filter(
      (r) => r.empresaId === emp.id || r.codigoEmpresa === emp.codigo,
    );
    const sep = separarPorVersao(respsEmp);
    const grupo = grupoSelecionado(sep, null);
    const dims = grupo ? (dimensoesPorVersao.get(grupo.versaoId) ?? []) : [];
    return montarResumoGerencialEmpresa({
      empresa: { id: emp.id, codigo: emp.codigo, nome: emp.nome },
      todasRespostas: respsEmp,
      dimensoesDaVersao: dims,
      versoesCatalogo,
      versaoEscolhida: grupo?.versaoId ?? null,
    });
  });

  return {
    modo: "agregado_gerencial",
    podeVerQualitativoSst: false,
    ehAdmin: false,
    empresas: empresasPublicas,
    campanhas: campanhasPermitidas,
    respostas: [],
    resumos,
  };
}
