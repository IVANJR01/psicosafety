import type { Dimension } from "./copsoq";
import { relatosOfensivos } from "./aep-calculo";
import {
  aggregateBySetor,
  aggregateDimensions,
  type SetorRow,
  type criticidadeFromScorePct,
} from "./empresa-stats";
import { gesAvaliacaoQualitativa, periodoDeColeta } from "./exports/aep-data";
import {
  motivoSemClassificacao,
  rotuloSemClassificacao,
  type MotivoSemClassificacao,
  type Nivel,
} from "./risco-matriz";
import type { Resposta } from "./respostas";
import {
  contarPorVersao,
  grupoSelecionado,
  separarPorVersao,
  type ContagemVersoes,
} from "./versoes-respostas";

export type VersaoResumoMeta = {
  id: string;
  nome: string;
  codigo?: string;
};

export type DimAggResumo = {
  dimId: string;
  dimTitle: string;
  dimDescription: string;
  score: number;
  n: number;
  criticidade: ReturnType<typeof criticidadeFromScorePct>;
  probPreliminar: Nivel;
  sevReferencia: Nivel | null;
  classificacaoOcupacionalConfirmada: false;
  semClassificacaoMotivo: MotivoSemClassificacao | null;
  semClassificacaoRotulo: string;
};

/**
 * Payload agregado para visualizações gerenciais do Portal da Empresa e PGR.
 *
 * Barreiras de privacidade e anti-inferência no servidor:
 * - Nunca contém linhas individuais de `respostas`, `answers` ou `cargo`.
 * - Setores/GES com menos de 3 respostas válidas são filtrados fora de `setoresColetivos`
 *   e seus nomes, contagens e percentuais nunca trafegam na resposta.
 * - Quando existe qualquer setor `< 3` respostas (`temSetorSigilo === true`), `aggGeral`,
 *   `ultimaResposta` e `periodoColeta` passam a considerar EXCLUSIVAMENTE as respostas dos
 *   setores coletivos (`>= 3`), tornando matematicamente impossível reconstruir as médias
 *   dos grupos suprimidos por subtração ponderada.
 * - `totalRespondentes` e `contagem` retornam `null` quando coexistem setores `< 3` e `>= 3`.
 */
export type ResumoGerencialEmpresa = {
  empresa: { id: string; codigo: string; nome: string };
  versaoId: string | null;
  versaoNome: string;
  versoes: { id: string; nome: string }[];
  temMultiplasVersoes: boolean;
  temHistoricasSemVersao: boolean;
  /** `null` quando há risco de reconstrução por diferença entre total e setores coletivos. */
  totalRespondentes: number | null;
  setoresAvaliadosCount: number;
  temSetorSigilo: boolean;
  relatoOfensivo?: boolean;
  /** `true` quando `aggGeral` foi restrito aos grupos `>= 3` para impedir inferência estatística. */
  escopoGeralRestritoASetoresColetivos: boolean;
  ocultarTotalRespondentes: boolean;
  ultimaResposta: string | null;
  periodoColeta: { inicio?: string; fim?: string };
  /** `null` quando `ocultarTotalRespondentes` é verdadeiro. */
  contagem: ContagemVersoes | null;
  /**
   * `questions` leva só id e texto das perguntas (nenhuma resposta): sem o
   * texto, a tela não sabe se Interface tem itens de interferência na vida
   * pessoal e a mostrava sempre como "sem classificação".
   */
  dimensoes: Array<{
    id: string;
    title: string;
    description: string;
    questions: Array<{ id: string; text: string }>;
  }>;
  aggGeral: DimAggResumo[];
  setoresColetivos: SetorRow[];
};

/**
 * Política de autorização por empresa na Server Function (executada antes de consultar `respostas`):
 * - `admin`: acesso global autorizado.
 * - `tecnico`: acesso restrito às empresas das quais é proprietário (`owner_user_id === userId`)
 *   ou às quais está explicitamente vinculado (`profileEmpresaId === targetEmpresaId`). Não permite
 *   trocar `empresaId` na requisição para acessar organizações de terceiros.
 * - Demais perfis (`empresa`, `visualizador`, `consultor` sem papel técnico): acesso restrito
 *   estritamente à empresa vinculada ao próprio perfil (`profileEmpresaId === targetEmpresaId`),
 *   recusando qualquer tentativa de informar outro `requestedEmpresaId`.
 */
export function autorizarConsultaEmpresa(params: {
  roles: ReadonlyArray<string>;
  userId: string;
  profileEmpresaId: string | null;
  requestedEmpresaId?: string | null;
  targetEmpresaId: string | null;
  empresaOwnerUserId?: string | null;
}): { ok: true } | { ok: false; status: 403; motivo: string } {
  const {
    roles,
    userId,
    profileEmpresaId,
    requestedEmpresaId,
    targetEmpresaId,
    empresaOwnerUserId,
  } = params;

  if (!targetEmpresaId) {
    return { ok: false, status: 403, motivo: "Nenhuma empresa vinculada ao usuário." };
  }

  if (roles.includes("admin")) {
    return { ok: true };
  }

  if (roles.includes("tecnico")) {
    const autorizado =
      (!!empresaOwnerUserId && empresaOwnerUserId === userId) ||
      (!!profileEmpresaId && profileEmpresaId === targetEmpresaId);
    if (!autorizado) {
      return {
        ok: false,
        status: 403,
        motivo: "Usuário técnico sem vínculo/propriedade nesta empresa.",
      };
    }
    return { ok: true };
  }

  if (requestedEmpresaId && requestedEmpresaId !== profileEmpresaId) {
    return {
      ok: false,
      status: 403,
      motivo: "Perfil gerencial não pode consultar empresa diferente do próprio vínculo.",
    };
  }

  if (!profileEmpresaId || profileEmpresaId !== targetEmpresaId) {
    return {
      ok: false,
      status: 403,
      motivo: "Acesso negado a dados de outra organização.",
    };
  }

  return { ok: true };
}

function formatNomeVersao(id: string | null, catalogo: ReadonlyArray<VersaoResumoMeta>): string {
  if (!id) return "sem versão";
  const v = catalogo.find((x) => x.id === id);
  return v ? `${v.nome}${v.codigo ? ` (${v.codigo})` : ""}` : `versão ${id.slice(0, 8)}`;
}

/**
 * Consolida as respostas no servidor para o perfil gerencial da empresa,
 * aplicando supressão de setores `< 3` respostas e impedindo reconstrução
 * estatística nas médias gerais antes da serialização da resposta HTTP.
 */
export function montarResumoGerencialEmpresa(params: {
  empresa: { id: string; codigo: string; nome: string };
  todasRespostas: Resposta[];
  dimensoesDaVersao: Dimension[];
  versoesCatalogo: ReadonlyArray<VersaoResumoMeta>;
  versaoEscolhida?: string | null;
}): ResumoGerencialEmpresa {
  const {
    empresa,
    todasRespostas,
    dimensoesDaVersao,
    versoesCatalogo,
    versaoEscolhida = null,
  } = params;

  const sep = separarPorVersao(todasRespostas);
  const grupo = grupoSelecionado(sep, versaoEscolhida);
  const versaoId = grupo?.versaoId ?? null;
  const versaoRespostas = grupo ? grupo.respostas : [];

  const versaoNome = formatNomeVersao(versaoId, versoesCatalogo);
  const versoes = sep.grupos.map((g) => ({
    id: g.versaoId,
    nome: formatNomeVersao(g.versaoId, versoesCatalogo),
  }));

  const dims = versaoId ? dimensoesDaVersao : [];
  const setoresAll = aggregateBySetor(versaoRespostas, dims, true);

  const relatoOfensivo = relatosOfensivos(versaoRespostas, dims).length > 0;
  const setoresColetivos = setoresAll.filter((s) => !gesAvaliacaoQualitativa(s.n)).map((s) => ({
    ...s,
    porDim: s.porDim.map((d) => relatoOfensivo && d.dimId === "ofensivos" ? { ...d, score: 0, n: 0 } : d),
  }));
  const temSetorSigilo = setoresAll.some((s) => gesAvaliacaoQualitativa(s.n));
  const ocultarTotalRespondentes = temSetorSigilo && setoresColetivos.length > 0;

  // Anti-inferência estatística: havendo grupos < 3 suprimidos, as médias gerais e
  // datas não incluem as respostas desses grupos para impedir reconstrução algébrica.
  const setoresPublicaveisSet = new Set(setoresColetivos.map((s) => s.setor));
  const respostasPublicaveis = temSetorSigilo
    ? versaoRespostas.filter((r) => setoresPublicaveisSet.has(r.setor || "(sem setor)"))
    : versaoRespostas;

  const aggs = aggregateDimensions(respostasPublicaveis, dims);

  const ultimaMs = respostasPublicaveis
    .map((r) => new Date(r.criadoEm).getTime())
    .filter((t) => Number.isFinite(t));
  const ultimaResposta = ultimaMs.length > 0 ? new Date(Math.max(...ultimaMs)).toISOString() : null;

  const contagemBruta = contarPorVersao(todasRespostas, versaoId);

  return {
    empresa: { id: empresa.id, codigo: empresa.codigo, nome: empresa.nome },
    versaoId,
    versaoNome,
    versoes,
    temMultiplasVersoes: sep.grupos.length > 1,
    temHistoricasSemVersao: sep.semVersao.length > 0,
    totalRespondentes: temSetorSigilo ? null : versaoRespostas.length,
    setoresAvaliadosCount: temSetorSigilo ? setoresColetivos.length : setoresAll.length,
    temSetorSigilo,
    relatoOfensivo,
    escopoGeralRestritoASetoresColetivos: temSetorSigilo,
    ocultarTotalRespondentes,
    ultimaResposta,
    periodoColeta: periodoDeColeta(respostasPublicaveis),
    contagem: temSetorSigilo ? null : contagemBruta,
    dimensoes: dims.map((d) => ({
      id: d.id,
      title: d.title,
      description: d.description,
      questions: d.questions.map((q) => ({ id: q.id, text: q.text })),
    })),
    aggGeral: aggs.map((a) => ({
      dimId: a.dim.id,
      dimTitle: a.dim.title,
      dimDescription: a.dim.description,
      score: a.score,
      n: a.n,
      criticidade: a.criticidade,
      probPreliminar: a.probPreliminar,
      sevReferencia: a.sevReferencia,
      classificacaoOcupacionalConfirmada: false,
      semClassificacaoMotivo: motivoSemClassificacao(a.dim),
      semClassificacaoRotulo: rotuloSemClassificacao(a.dim),
    })),
    setoresColetivos,
  };
}
