import type { Dimension } from "@/lib/copsoq";
import { DIMENSIONS } from "@/lib/copsoq";
import {
  dimIdParaPerigoMte,
  enquadramentoDaDimensao,
  formatGes,
  MTE_MAPA,
} from "@/lib/exports/aep-data";
import {
  avaliarEficaciaConjuntoControles,
  filtrarMedidasJaCobertasPorControleEficaz,
  validarControleExistente,
  type AcaoPlanoEstruturada,
  type ControleExistenteAvaliado,
} from "@/lib/controles-avaliacao";
import { classificarRiscoCompleto, faixaPxS, type FaixaPxS, type Nivel } from "@/lib/risco-matriz";

export const FONTES_EVIDENCIA_CAMPO = [
  "Observação das atividades",
  "Entrevistas",
  "Diálogo com trabalhadores",
  "Análise das condições reais de trabalho",
  "Verificação dos controles existentes",
] as const;

export type FonteEvidenciaCampo = (typeof FONTES_EVIDENCIA_CAMPO)[number];
export type OrigemPerigoCampo = "catalogo_mte" | "campo_exclusivo";

export const STATUS_EFETIVO_INTERNO = "__ges_efetivo_v1";
export const STATUS_AVALIACAO_INTERNA = "__avaliacao_ocupacional_v1";
export const MARCADOR_CAMPO_EXCLUSIVO = "campo_exclusivo";

export type RegistroEfetivoGes = {
  id: string;
  empresaId: string;
  setorId?: string | null;
  ges: string;
  setorNome: string;
  numTrabalhadores: number;
  observacao?: string;
  atualizadoEm?: string | null;
};

export type AnexoEvidenciaCampo = {
  id: string;
  nome: string;
  tipo: string;
  tamanhoBytes: number;
  dataUrl: string;
  storageBucket?: string;
  storagePath?: string;
  adicionadoEm: string;
};

export type HistoricoAvaliacaoCampo = {
  id: string;
  data: string;
  usuario: string;
  acao: string;
  prob: 1 | 2 | 3 | 4 | 5;
  sev: 1 | 2 | 3 | 4 | 5;
  valorPxS: number;
  classificacao: FaixaPxS;
  detalhe: string;
};

export type StatusAvaliacaoCampo = "em_andamento" | "concluida" | "revisada";

export const ORIENTACAO_CONTROLE_POR_CLASSIFICACAO: Record<FaixaPxS, string> = {
  TRIVIAL: "Manter condições existentes.",
  TOLERÁVEL: "Manter monitoramento e avaliar melhorias.",
  MODERADO: "Avaliar controles adicionais.",
  SUBSTANCIAL: "Estabelecer medidas de controle necessárias.",
  INTOLERÁVEL: "Priorizar ações imediatas.",
};

export function orientacaoControleParaPxS(prob: number, sev: number): {
  valor: number;
  classificacao: FaixaPxS;
  orientacao: string;
} {
  const valor = Math.max(1, Math.min(25, Math.round(prob) * Math.round(sev)));
  const classificacao = faixaPxS(valor);
  return {
    valor,
    classificacao,
    orientacao: ORIENTACAO_CONTROLE_POR_CLASSIFICACAO[classificacao],
  };
}

export type RegistroAvaliacaoOcupacional = {
  id: string;
  empresaId: string;
  campanhaId?: string | null;
  ges: string;
  setorNome?: string | null;
  localTrabalho?: string;
  atividade?: string;
  origemPerigo: OrigemPerigoCampo;
  fonteIdentificacao?: string;
  fonteCircunstancia?: string;
  trabalhadoresExpostos?: number | null;
  dimId?: string | null;
  perigo: string;
  agente: string;
  consequencia: string;
  prob: 1 | 2 | 3 | 4 | 5;
  sev: 1 | 2 | 3 | 4 | 5;
  probSemControles?: 1 | 2 | 3 | 4 | 5 | null;
  probResidual?: 1 | 2 | 3 | 4 | 5 | null;
  sevResidual?: 1 | 2 | 3 | 4 | 5 | null;
  evidencias: string[];
  evidenciaDetalhe?: string;
  observacoes?: string;
  condicoesReais?: string;
  frequenciaExposicao?: string;
  duracaoExposicao?: string;
  eficaciaControles?: "nao_avaliada" | "eficaz" | "parcialmente_eficaz" | "ineficaz";
  controlesExistentes: string;
  controlesAvaliados?: ControleExistenteAvaliado[];
  decisaoTecnica?: string;
  statusAvaliacao?: StatusAvaliacaoCampo;
  anexos?: AnexoEvidenciaCampo[];
  historico?: HistoricoAvaliacaoCampo[];
  justificativa: string;
  medidasRecomendadas?: string[];
  acoesPlano?: AcaoPlanoEstruturada[];
  responsavelNome: string;
  dataAvaliacao: string; // YYYY-MM-DD
  atualizadoEm?: string | null;
};

export type InputSalvarEfetivoGes = {
  id?: string;
  empresaId: string;
  setorId?: string | null;
  ges: string;
  setorNome: string;
  numTrabalhadores: number;
  observacao?: string;
};

export type InputSalvarAvaliacaoOcupacional = {
  id?: string;
  empresaId: string;
  campanhaId?: string | null;
  ges: string;
  setorNome?: string | null;
  localTrabalho?: string;
  atividade?: string;
  origemPerigo: OrigemPerigoCampo;
  fonteIdentificacao?: string;
  fonteCircunstancia?: string;
  trabalhadoresExpostos?: number | null;
  dimId?: string | null;
  perigo: string;
  agente: string;
  consequencia: string;
  prob: number;
  sev: number;
  probSemControles?: number | null;
  probResidual?: number | null;
  sevResidual?: number | null;
  evidencias: string[];
  evidenciaDetalhe?: string;
  observacoes?: string;
  condicoesReais?: string;
  frequenciaExposicao?: string;
  duracaoExposicao?: string;
  eficaciaControles?: "nao_avaliada" | "eficaz" | "parcialmente_eficaz" | "ineficaz";
  controlesExistentes: string;
  controlesAvaliados?: ControleExistenteAvaliado[];
  decisaoTecnica?: string;
  statusAvaliacao?: StatusAvaliacaoCampo;
  anexos?: AnexoEvidenciaCampo[];
  historico?: HistoricoAvaliacaoCampo[];
  justificativa: string;
  medidasRecomendadas?: string[];
  acoesPlano?: AcaoPlanoEstruturada[];
  responsavelNome: string;
  dataAvaliacao: string;
};

export type AutorizacaoEmpresaResult =
  | { ok: true; role: "admin" | "tecnico" | "consultor" }
  | { ok: false; motivo: string };

/**
 * Garante autorização no servidor para consulta e persistência de efetivo e
 * avaliações ocupacionais em campo (apenas `admin`, `tecnico` ou `consultor`
 * proprietário da empresa).
 */
export function autorizarAcessoEmpresaCampo(params: {
  userRoles: string[];
  userId: string;
  empresaId: string;
  empresaOwnerUserId?: string | null;
  profileEmpresaId?: string | null;
}): AutorizacaoEmpresaResult {
  const roles = params.userRoles.map((r) => String(r).trim().toLowerCase());
  if (roles.includes("admin")) return { ok: true, role: "admin" };

  const pertenceAoUsuario =
    (Boolean(params.empresaOwnerUserId) && params.empresaOwnerUserId === params.userId) ||
    (Boolean(params.profileEmpresaId) && params.profileEmpresaId === params.empresaId);

  if (roles.includes("tecnico")) {
    if (pertenceAoUsuario) return { ok: true, role: "tecnico" };
    return {
      ok: false,
      motivo:
        "Acesso negado: Técnico SST não vinculado à empresa selecionada não pode acessar ou editar avaliações ocupacionais.",
    };
  }
  if (roles.includes("consultor")) {
    if (pertenceAoUsuario) return { ok: true, role: "consultor" };
    return {
      ok: false,
      motivo:
        "Acesso negado: este consultor não está vinculado à empresa selecionada para registrar avaliações ocupacionais.",
    };
  }
  return {
    ok: false,
    motivo:
      "Acesso negado: somente Administrador, Técnico SST autorizado ou Consultor responsável podem gerenciar avaliações ocupacionais e evidências de campo.",
  };
}

export function ehErroEsquemaAusente(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = String((err as any).code ?? "").toUpperCase();
  const msg = String((err as any).message ?? "");
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST205" ||
    code === "PGRST204" ||
    /does not exist|schema cache|Could not find/i.test(msg)
  );
}

export function validarInputEfetivoGes(raw: InputSalvarEfetivoGes): {
  empresaId: string;
  setorId: string | null;
  ges: string;
  setorNome: string;
  numTrabalhadores: number;
  observacao: string;
} {
  const empresaId = String(raw.empresaId ?? "").trim();
  if (!empresaId) throw new Error("Empresa obrigatória para salvar o efetivo do GES.");

  const ges = String(raw.ges ?? "").trim();
  const setorNome = String(raw.setorNome ?? "").trim();
  if (!ges && !setorNome) {
    throw new Error("Informe o GES ou nome do setor para registrar o número de trabalhadores.");
  }

  const num = Number(raw.numTrabalhadores);
  if (!Number.isInteger(num) || num < 1 || num > 100000) {
    throw new Error("Número de trabalhadores deve ser um inteiro entre 1 e 100.000.");
  }

  return {
    empresaId,
    setorId: raw.setorId ? String(raw.setorId).trim() : null,
    ges: ges || setorNome,
    setorNome: setorNome || ges,
    numTrabalhadores: num,
    observacao: String(raw.observacao ?? "").trim(),
  };
}

const REGEX_DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

export function validarInputAvaliacaoOcupacional(
  raw: InputSalvarAvaliacaoOcupacional,
): Omit<RegistroAvaliacaoOcupacional, "id" | "atualizadoEm"> {
  const empresaId = String(raw.empresaId ?? "").trim();
  if (!empresaId) throw new Error("Empresa obrigatória para salvar a avaliação ocupacional.");

  const ges = String(raw.ges ?? "").trim();
  const setorNome = raw.setorNome ? String(raw.setorNome).trim() : null;
  if (!ges && !setorNome) {
    throw new Error("Selecione um GES ou setor válido.");
  }

  const origemPerigo: OrigemPerigoCampo =
    raw.origemPerigo === "campo_exclusivo" ? "campo_exclusivo" : "catalogo_mte";

  const perigo = String(raw.perigo ?? "").trim();
  if (perigo.length < 3) {
    throw new Error("Informe o perigo ocupacional (mínimo de 3 caracteres).");
  }

  const agente = String(raw.agente ?? "").trim();
  if (agente.length < 3) {
    throw new Error("Descreva a situação / agente observada em campo (mínimo de 3 caracteres).");
  }

  const consequencia = String(raw.consequencia ?? "").trim();
  if (consequencia.length < 3) {
    throw new Error("Informe os possíveis danos ou consequências à saúde.");
  }

  const probNum = Number(raw.prob);
  if (!Number.isInteger(probNum) || probNum < 1 || probNum > 5) {
    throw new Error("Probabilidade (P) deve ser um inteiro entre 1 e 5.");
  }

  const sevNum = Number(raw.sev);
  if (!Number.isInteger(sevNum) || sevNum < 1 || sevNum > 5) {
    throw new Error("Severidade (S) deve ser um inteiro entre 1 e 5.");
  }

  const fontesPermitidas = new Set<string>(FONTES_EVIDENCIA_CAMPO);
  const evidenciasLimpas = Array.isArray(raw.evidencias)
    ? [
        ...new Set(
          raw.evidencias
            .map((e) => String(e ?? "").trim())
            .filter((e) => fontesPermitidas.has(e)),
        ),
      ]
    : [];
  if (evidenciasLimpas.length === 0) {
    throw new Error("Selecione ao menos uma fonte de evidência de campo válida.");
  }

  const evidenciaDetalhe = String(raw.evidenciaDetalhe ?? "").trim();
  const controlesExistentes = String(raw.controlesExistentes ?? "").trim();
  if (controlesExistentes.length < 3) {
    throw new Error(
      "Informe os controles existentes verificados em campo (ou registre explicitamente a ausência).",
    );
  }

  const justificativa = String(raw.justificativa ?? "").trim();
  if (justificativa.length < 10) {
    throw new Error(
      "Justificativa técnica obrigatória com ao menos 10 caracteres fundamentando P, S e os controles.",
    );
  }

  const responsavelNome = String(raw.responsavelNome ?? "").trim();
  if (responsavelNome.length < 3) {
    throw new Error("Informe o nome do responsável técnico pela avaliação.");
  }

  const dataAvaliacao = String(raw.dataAvaliacao ?? "").trim();
  if (!REGEX_DATA_ISO.test(dataAvaliacao) || Number.isNaN(Date.parse(`${dataAvaliacao}T12:00:00Z`))) {
    throw new Error("Informe uma data de avaliação válida (AAAA-MM-DD).");
  }

  const medidasRecomendadas = Array.isArray(raw.medidasRecomendadas)
    ? raw.medidasRecomendadas.map((m) => String(m ?? "").trim()).filter(Boolean)
    : [];

  const dimId =
    origemPerigo === "campo_exclusivo"
      ? null
      : (raw.dimId ? String(raw.dimId).trim() : null) || dimIdParaPerigoMte(perigo);

  const parseNivelOpcional = (v: unknown, campo: string): 1 | 2 | 3 | 4 | 5 | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 5) {
      throw new Error(`${campo} deve ser um inteiro entre 1 e 5.`);
    }
    return n as 1 | 2 | 3 | 4 | 5;
  };

  const probSemControles = parseNivelOpcional(raw.probSemControles, "Probabilidade sem controles");
  const probResidual = parseNivelOpcional(raw.probResidual, "Probabilidade residual");
  const sevResidual = parseNivelOpcional(raw.sevResidual, "Severidade residual");

  const controlesAvaliados: ControleExistenteAvaliado[] = Array.isArray(raw.controlesAvaliados)
    ? raw.controlesAvaliados.map((c) => {
        const res = validarControleExistente(c);
        if (!res.valido) {
          throw new Error(`Controle existente inválido ("${c.nome || "sem nome"}"): ${res.erros[0]}`);
        }
        return c;
      })
    : [];

  if (controlesAvaliados.length > 0 && probSemControles !== null) {
    const eficaciaConjunto = avaliarEficaciaConjuntoControles(controlesAvaliados);
    const validacaoPxS = classificarRiscoCompleto({
      probSemControles: probSemControles as Nivel,
      probAtual: probNum as Nivel,
      sev: sevNum as Nivel,
      probResidual: probResidual as Nivel | null,
      sevResidual: sevResidual as Nivel | null,
      permiteReducaoPorControles: eficaciaConjunto.permiteReducaoProbabilidade,
    });
    if (validacaoPxS.inconsistencias.length > 0) {
      throw new Error(validacaoPxS.inconsistencias[0]);
    }
  } else if (sevResidual !== null && sevResidual < sevNum) {
    throw new Error(
      "A severidade potencial do dano não deve ser reduzida apenas pela existência de controles.",
    );
  }

  const acoesPlano: AcaoPlanoEstruturada[] = Array.isArray(raw.acoesPlano)
    ? raw.acoesPlano.filter((a) => Boolean(a?.medidaPreventiva?.trim()))
    : [];

  return {
    empresaId,
    campanhaId: raw.campanhaId ? String(raw.campanhaId).trim() : null,
    ges: ges || setorNome || "",
    setorNome,
    localTrabalho: raw.localTrabalho ? String(raw.localTrabalho).trim() : undefined,
    atividade: raw.atividade ? String(raw.atividade).trim() : undefined,
    origemPerigo,
    fonteIdentificacao: raw.fonteIdentificacao ? String(raw.fonteIdentificacao).trim() : undefined,
    fonteCircunstancia: raw.fonteCircunstancia ? String(raw.fonteCircunstancia).trim() : undefined,
    trabalhadoresExpostos:
      raw.trabalhadoresExpostos != null && Number.isFinite(Number(raw.trabalhadoresExpostos))
        ? Math.max(0, Math.floor(Number(raw.trabalhadoresExpostos)))
        : null,
    dimId,
    perigo,
    agente,
    consequencia,
    prob: probNum as 1 | 2 | 3 | 4 | 5,
    sev: sevNum as 1 | 2 | 3 | 4 | 5,
    probSemControles,
    probResidual,
    sevResidual,
    evidencias: evidenciasLimpas,
    evidenciaDetalhe: evidenciaDetalhe || undefined,
    observacoes: raw.observacoes ? String(raw.observacoes).trim() : undefined,
    condicoesReais: raw.condicoesReais ? String(raw.condicoesReais).trim() : undefined,
    frequenciaExposicao: raw.frequenciaExposicao ? String(raw.frequenciaExposicao).trim() : undefined,
    duracaoExposicao: raw.duracaoExposicao ? String(raw.duracaoExposicao).trim() : undefined,
    eficaciaControles: raw.eficaciaControles ?? undefined,
    controlesExistentes,
    controlesAvaliados: controlesAvaliados.length > 0 ? controlesAvaliados : undefined,
    decisaoTecnica: raw.decisaoTecnica ? String(raw.decisaoTecnica).trim() : undefined,
    statusAvaliacao: raw.statusAvaliacao ?? "concluida",
    anexos: Array.isArray(raw.anexos) ? raw.anexos : undefined,
    historico: Array.isArray(raw.historico) ? raw.historico : undefined,
    justificativa,
    medidasRecomendadas: medidasRecomendadas.length > 0 ? medidasRecomendadas : undefined,
    acoesPlano: acoesPlano.length > 0 ? acoesPlano : undefined,
    responsavelNome,
    dataAvaliacao,
  };
}

export function formatarDataCampoBr(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate ?? "").trim());
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export type DatasetCampoIntegrado = {
  trabalhadoresPorGes: Record<string, number>;
  avaliacoesOcupacionais: Record<
    string,
    {
      prob: 1 | 2 | 3 | 4 | 5;
      sev?: 1 | 2 | 3 | 4 | 5;
      probSemControles?: 1 | 2 | 3 | 4 | 5 | null;
      probResidual?: 1 | 2 | 3 | 4 | 5 | null;
      sevResidual?: 1 | 2 | 3 | 4 | 5 | null;
      evidencias?: string[];
      controles?: string;
      controlesAvaliados?: ControleExistenteAvaliado[];
      eficaciaResumo?: string;
      justificativa?: string;
      acoesPlano?: AcaoPlanoEstruturada[];
      responsavel?: string;
      dataAvaliacao?: string;
    }
  >;
  evidenciasCampoPorGes: Record<
    string,
    Array<{
      perigo: string;
      agente: string;
      consequencia: string;
      atividade?: string;
      fonteIdentificacao?: string;
      evidencias: string[];
      controles?: string;
      controlesAvaliados?: ControleExistenteAvaliado[];
      eficaciaResumo?: string;
      medidas?: string[];
      acoesPlano?: AcaoPlanoEstruturada[];
      prob: 1 | 2 | 3 | 4 | 5;
      sev: 1 | 2 | 3 | 4 | 5;
      probSemControles?: 1 | 2 | 3 | 4 | 5 | null;
      probResidual?: 1 | 2 | 3 | 4 | 5 | null;
      sevResidual?: 1 | 2 | 3 | 4 | 5 | null;
      justificativa: string;
      responsavel?: string;
      dataAvaliacao?: string;
    }>
  >;
};

/**
 * Converte registros persistidos de efetivo e avaliações ocupacionais de campo
 * diretamente para os parâmetros esperados por `buildAepDataset`.
 */
const normalizarIdDim = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

export function converterRegistrosCampoParaDataset(
  efetivos: RegistroEfetivoGes[],
  avaliacoes: RegistroAvaliacaoOcupacional[],
  dims: ReadonlyArray<Dimension> = DIMENSIONS,
): DatasetCampoIntegrado {
  const trabalhadoresPorGes: Record<string, number> = {};
  const efetivoPorChaveGes = new Map<string, number>();

  for (const ef of efetivos) {
    if (!Number.isFinite(ef.numTrabalhadores) || ef.numTrabalhadores <= 0) continue;
    const gesFmt = formatGes(ef.ges);
    const keyGes = gesFmt ? gesFmt.toUpperCase() : "";
    if (keyGes) {
      efetivoPorChaveGes.set(keyGes, (efetivoPorChaveGes.get(keyGes) ?? 0) + ef.numTrabalhadores);
      trabalhadoresPorGes[gesFmt] = efetivoPorChaveGes.get(keyGes)!;
      trabalhadoresPorGes[keyGes] = efetivoPorChaveGes.get(keyGes)!;
    }
    if (ef.setorNome?.trim()) {
      const setorTrim = ef.setorNome.trim();
      trabalhadoresPorGes[setorTrim] = ef.numTrabalhadores;
    }
  }

  const avaliacoesOcupacionais: DatasetCampoIntegrado["avaliacoesOcupacionais"] = {};
  const evidenciasCampoPorGes: DatasetCampoIntegrado["evidenciasCampoPorGes"] = {};

  for (const av of avaliacoes) {
    const gesFmt = formatGes(av.ges);
    const gesChaveUpper = gesFmt ? gesFmt.toUpperCase() : "";
    const chaveBucketCampo = gesFmt || av.setorNome?.trim() || av.ges.trim();
    if (!chaveBucketCampo) continue;

    const evidenciasFinal = av.evidenciaDetalhe?.trim()
      ? [...av.evidencias, av.evidenciaDetalhe.trim()]
      : [...av.evidencias];
    const dataBr = formatarDataCampoBr(av.dataAvaliacao);

    // Só vincula diretamente ao domínio do questionário quando o domínio está
    // presente no instrumento ativo e enquadrado no exato perigo selecionado.
    // Demais perigos do catálogo MTE (ex.: Demandas quando não perguntadas,
    // Interface sem itens equivalentes, perigos secundários) e perigos exclusivos
    // de campo vão para `evidenciasCampoPorGes`, garantindo que nunca sejam omitidos.
    const dimAlvo =
      av.origemPerigo === "catalogo_mte" && av.dimId
        ? dims.find((d) => d.id === av.dimId || normalizarIdDim(d.id) === normalizarIdDim(av.dimId ?? ""))
        : undefined;

    const enqDim = dimAlvo ? enquadramentoDaDimensao(dimAlvo) : null;
    const casaComDominioAtivo =
      Boolean(gesChaveUpper) &&
      Boolean(dimAlvo) &&
      enqDim !== null &&
      "fator" in enqDim &&
      enqDim.fator.perigo.trim().toLowerCase() === av.perigo.trim().toLowerCase();

    const controlesDet = av.controlesAvaliados ?? [];
    const efic =
      controlesDet.length > 0 ? avaliarEficaciaConjuntoControles(controlesDet) : null;
    const controleResumoFinal = efic
      ? `${av.controlesExistentes} [Eficácia: ${efic.resumoTexto}]`
      : av.controlesExistentes;
    const medidasFiltradas =
      av.medidasRecomendadas && controlesDet.length > 0
        ? filtrarMedidasJaCobertasPorControleEficaz(av.medidasRecomendadas, controlesDet).mantidas
        : av.medidasRecomendadas;

    if (casaComDominioAtivo && dimAlvo) {
      avaliacoesOcupacionais[`${gesChaveUpper}|${dimAlvo.id}`] = {
        prob: av.prob,
        sev: av.sev,
        probSemControles: av.probSemControles ?? null,
        probResidual: av.probResidual ?? null,
        sevResidual: av.sevResidual ?? null,
        evidencias: evidenciasFinal,
        controles: controleResumoFinal,
        controlesAvaliados: controlesDet.length > 0 ? controlesDet : undefined,
        eficaciaResumo: efic?.resumoTexto,
        justificativa: av.justificativa,
        acoesPlano: av.acoesPlano,
        responsavel: av.responsavelNome,
        dataAvaliacao: dataBr,
      };
      continue;
    }

    if (!evidenciasCampoPorGes[chaveBucketCampo]) {
      evidenciasCampoPorGes[chaveBucketCampo] = [];
    }
    evidenciasCampoPorGes[chaveBucketCampo].push({
      perigo: av.perigo,
      agente: av.agente,
      consequencia: av.consequencia,
      atividade: av.atividade,
      fonteIdentificacao: av.fonteIdentificacao,
      evidencias: evidenciasFinal,
      controles: controleResumoFinal,
      controlesAvaliados: controlesDet.length > 0 ? controlesDet : undefined,
      eficaciaResumo: efic?.resumoTexto,
      medidas: medidasFiltradas,
      acoesPlano: av.acoesPlano,
      prob: av.prob,
      sev: av.sev,
      probSemControles: av.probSemControles ?? null,
      probResidual: av.probResidual ?? null,
      sevResidual: av.sevResidual ?? null,
      justificativa: av.justificativa,
      responsavel: av.responsavelNome,
      dataAvaliacao: dataBr,
    });
  }

  return {
    trabalhadoresPorGes,
    avaliacoesOcupacionais,
    evidenciasCampoPorGes,
  };
}

export { MTE_MAPA };
