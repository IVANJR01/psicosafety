import {
  chaveEscopoMedida,
  normalizarDominioId,
  normalizarTextoDedup,
  STATUS_ACAO_LABEL,
  type AcaoPreventivaAprovada,
  type AnexoEvidencia,
  type ControleExistenteRegistro,
  type EficaciaControle,
  type RespostaControleExistente,
  type StatusAcaoPreventiva,
  type SugestaoCatalogo,
  type SugestaoRejeitada,
} from "./medidas-preventivas";

export type MedidasPreventivasState = {
  acoes: AcaoPreventivaAprovada[];
  controles: ControleExistenteRegistro[];
  rejeitadas: SugestaoRejeitada[];
  catalogoCustom: SugestaoCatalogo[];
  excluidosIds?: string[];
};

export const STATUS_PLANO_MEDIDAS_STATE = "__plano_acao_medidas_v1";

const STORAGE_PREFIX = "psicosafety:medidas-preventivas:v1:";

export function criarEstadoInicialMedidas(): MedidasPreventivasState {
  return {
    acoes: [],
    controles: [],
    rejeitadas: [],
    catalogoCustom: [],
  };
}

export function estadoTemConteudo(s: MedidasPreventivasState): boolean {
  return (
    s.acoes.length > 0 ||
    s.controles.length > 0 ||
    s.rejeitadas.length > 0 ||
    s.catalogoCustom.length > 0 ||
    (s.excluidosIds?.length ?? 0) > 0
  );
}

function parseTsMs(val?: string | null): number {
  if (!val) return 0;
  const ms = Date.parse(val);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Mescla estado do Supabase com eventual estado local sem duplicar IDs,
 * priorizando o registro mais recente (`atualizadoEm` / `rejeitadaEm`) quando existir em ambos
 * e respeitando tombstones em `excluidosIds` para evitar ressuscitação de itens excluídos.
 */
export function mesclarEstadoMedidas(
  remoto: MedidasPreventivasState,
  local: MedidasPreventivasState,
): MedidasPreventivasState {
  const excluidos = new Set<string>([
    ...(remoto.excluidosIds ?? []),
    ...(local.excluidosIds ?? []),
  ]);

  const mergeById = <T extends { id: string }>(
    remItems: T[],
    locItems: T[],
    getTs: (item: T) => number,
  ): T[] => {
    const map = new Map<string, T>();
    for (const item of locItems) {
      if (!excluidos.has(item.id)) map.set(item.id, item);
    }
    for (const item of remItems) {
      if (excluidos.has(item.id)) continue;
      const existente = map.get(item.id);
      if (!existente) {
        map.set(item.id, item);
      } else {
        const tsRem = getTs(item);
        const tsLoc = getTs(existente);
        map.set(item.id, tsLoc > tsRem ? existente : item);
      }
    }
    return Array.from(map.values());
  };

  const mergedExcluidos = Array.from(excluidos);
  return {
    acoes: mergeById(remoto.acoes, local.acoes, (a) => parseTsMs(a.atualizadoEm)),
    controles: mergeById(remoto.controles, local.controles, (c) => parseTsMs(c.atualizadoEm)),
    rejeitadas: mergeById(remoto.rejeitadas, local.rejeitadas, (r) => parseTsMs(r.rejeitadaEm)),
    catalogoCustom: mergeById(remoto.catalogoCustom, local.catalogoCustom, () => 0),
    ...(mergedExcluidos.length > 0 ? { excluidosIds: mergedExcluidos } : {}),
  };
}

function genId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  throw new Error("Web Crypto API indisponível para geração de identificador.");
}

function nowIso(): string {
  return new Date().toISOString();
}

export function carregarMedidasStore(empresaKey: string): MedidasPreventivasState {
  if (typeof window === "undefined" || !window.localStorage) {
    return criarEstadoInicialMedidas();
  }
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${empresaKey || "default"}`);
    if (!raw) return criarEstadoInicialMedidas();
    const parsed = JSON.parse(raw) as Partial<MedidasPreventivasState>;
    return {
      acoes: Array.isArray(parsed.acoes) ? parsed.acoes : [],
      controles: Array.isArray(parsed.controles) ? parsed.controles : [],
      rejeitadas: Array.isArray(parsed.rejeitadas) ? parsed.rejeitadas : [],
      catalogoCustom: Array.isArray(parsed.catalogoCustom) ? parsed.catalogoCustom : [],
      ...(Array.isArray(parsed.excluidosIds) && parsed.excluidosIds.length > 0
        ? { excluidosIds: parsed.excluidosIds }
        : {}),
    };
  } catch {
    return criarEstadoInicialMedidas();
  }
}

export function salvarMedidasStore(empresaKey: string, state: MedidasPreventivasState): boolean {
  if (typeof window === "undefined" || !window.localStorage) return true;
  try {
    // Evita duplicar DataURL no localStorage quando o arquivo já reside no Supabase Storage
    const compacto: MedidasPreventivasState = {
      ...state,
      acoes: state.acoes.map((a) => ({
        ...a,
        anexos: (a.anexos ?? []).map((anx) =>
          anx.storagePath ? { ...anx, dataUrl: "" } : anx,
        ),
      })),
    };
    window.localStorage.setItem(
      `${STORAGE_PREFIX}${empresaKey || "default"}`,
      JSON.stringify(compacto),
    );
    return true;
  } catch {
    return false;
  }
}

export function buscarControleExistente(
  state: MedidasPreventivasState,
  params: { empresaId: string; setor: string; dominioId: string },
): ControleExistenteRegistro | undefined {
  const target = chaveEscopoMedida(params);
  return state.controles.find(
    (c) =>
      chaveEscopoMedida({
        empresaId: c.empresaId,
        setor: c.setor,
        dominioId: c.dominioId,
      }) === target,
  );
}

export function registrarControleExistente(
  state: MedidasPreventivasState,
  input: {
    empresaId: string;
    codigoEmpresa: string;
    setor: string;
    ges: string;
    dominioId: string;
    dominioTitulo: string;
    fatorRisco: string;
    resposta: RespostaControleExistente;
    descricao?: string;
    evidencia?: string;
    implementado?: boolean;
    eficacia?: EficaciaControle;
  },
  usuario = "Responsável Técnico — SST",
): MedidasPreventivasState {
  const target = chaveEscopoMedida({
    empresaId: input.empresaId,
    setor: input.setor,
    dominioId: input.dominioId,
  });
  const ts = nowIso();
  const eficacia: EficaciaControle =
    input.resposta === "nao_verificada" || input.resposta === "nao_existe"
      ? "nao_avaliada"
      : (input.eficacia ?? "nao_avaliada");
  const implementado =
    input.resposta === "nao_verificada" || input.resposta === "nao_existe"
      ? false
      : Boolean(input.implementado);

  const existente = state.controles.find(
    (c) => chaveEscopoMedida({ empresaId: c.empresaId, setor: c.setor, dominioId: c.dominioId }) === target,
  );

  const novo: ControleExistenteRegistro = {
    id: existente?.id ?? genId("ctrl"),
    empresaId: input.empresaId,
    codigoEmpresa: input.codigoEmpresa,
    setor: input.setor,
    ges: input.ges,
    dominioId: normalizarDominioId(input.dominioId),
    dominioTitulo: input.dominioTitulo,
    fatorRisco: input.fatorRisco,
    resposta: input.resposta,
    descricao: (input.descricao ?? "").trim(),
    evidencia: (input.evidencia ?? "").trim(),
    implementado,
    eficacia,
    atualizadoEm: ts,
    atualizadoPor: usuario,
  };

  return {
    ...state,
    controles: existente
      ? state.controles.map((c) => (c.id === existente.id ? novo : c))
      : [novo, ...state.controles],
  };
}

export function aprovarSugestaoParaPlano(
  state: MedidasPreventivasState,
  input: {
    empresaId: string;
    codigoEmpresa: string;
    setor: string;
    ges: string;
    dominioId: string;
    dominioTitulo: string;
    fatorRisco: string;
    medidaPreventiva: string;
    origem: "sugestao" | "personalizada" | "melhoria_controle";
    sugestaoId?: string;
    responsavel?: string;
    prazo?: string;
    status?: StatusAcaoPreventiva;
  },
  usuario = "Responsável Técnico — SST",
): { state: MedidasPreventivasState; acao?: AcaoPreventivaAprovada; duplicada: boolean; bloqueadaPorControle?: string } {
  const medidaLimpa = (input.medidaPreventiva ?? "").trim();
  if (!medidaLimpa) {
    return { state, duplicada: false };
  }

  const escopo = chaveEscopoMedida({
    empresaId: input.empresaId,
    setor: input.setor,
    dominioId: input.dominioId,
  });
  const normMedida = normalizarTextoDedup(medidaLimpa);

  const jaExiste = state.acoes.some(
    (a) =>
      a.status !== "cancelada" &&
      chaveEscopoMedida({ empresaId: a.empresaId, setor: a.setor, dominioId: a.dominioId }) === escopo &&
      normalizarTextoDedup(a.medidaPreventiva) === normMedida,
  );
  if (jaExiste) {
    return { state, duplicada: true };
  }

  const ts = nowIso();
  const statusInicial: StatusAcaoPreventiva = input.status ?? "aprovada";
  const nova: AcaoPreventivaAprovada = {
    id: genId("acao"),
    empresaId: input.empresaId,
    codigoEmpresa: input.codigoEmpresa,
    setor: input.setor,
    ges: input.ges,
    dominioId: normalizarDominioId(input.dominioId),
    dominioTitulo: input.dominioTitulo,
    fatorRisco: input.fatorRisco,
    medidaPreventiva: medidaLimpa,
    origem: input.origem,
    sugestaoId: input.sugestaoId,
    responsavel: (input.responsavel ?? "").trim() || "Definir responsável",
    prazo: (input.prazo ?? "").trim() || "Definir prazo",
    status: statusInicial,
    evidenciaImplementacao: "",
    dataImplementacao: "",
    verificacaoEficacia: "",
    anexos: [],
    historico: [
      {
        id: genId("hist"),
        data: ts,
        usuario,
        acao: "Aprovação no Plano de Ação",
        detalhe: `Medida aprovada (${STATUS_ACAO_LABEL[statusInicial]}): ${medidaLimpa}`,
      },
    ],
    criadoEm: ts,
    atualizadoEm: ts,
  };

  // Se havia sido rejeitada antes no mesmo escopo, remove da lista de rejeitadas
  const rejeitadasAtualizadas = input.sugestaoId
    ? state.rejeitadas.filter(
        (r) =>
          !(
            chaveEscopoMedida({ empresaId: r.empresaId, setor: r.setor, dominioId: r.dominioId }) === escopo &&
            r.sugestaoId === input.sugestaoId
          ),
      )
    : state.rejeitadas;

  return {
    state: {
      ...state,
      acoes: [nova, ...state.acoes],
      rejeitadas: rejeitadasAtualizadas,
    },
    acao: nova,
    duplicada: false,
  };
}

export function atualizarAcaoAprovada(
  state: MedidasPreventivasState,
  acaoId: string,
  patch: Partial<
    Pick<
      AcaoPreventivaAprovada,
      | "medidaPreventiva"
      | "responsavel"
      | "prazo"
      | "status"
      | "evidenciaImplementacao"
      | "dataImplementacao"
      | "verificacaoEficacia"
      | "justificativaCancelamento"
    >
  >,
  usuario = "Responsável Técnico — SST",
): { state: MedidasPreventivasState; erro?: string } {
  const atual = state.acoes.find((a) => a.id === acaoId);
  if (!atual) return { state, erro: "Ação não encontrada." };

  const novoStatus = patch.status ?? atual.status;
  const justificativa = (patch.justificativaCancelamento ?? atual.justificativaCancelamento ?? "").trim();
  if (novoStatus === "cancelada" && !justificativa) {
    return { state, erro: "Informe a justificativa para cancelar a ação." };
  }

  const mudancas: string[] = [];
  if (patch.medidaPreventiva !== undefined && patch.medidaPreventiva.trim() !== atual.medidaPreventiva) {
    mudancas.push(`Medida alterada para "${patch.medidaPreventiva.trim()}"`);
  }
  if (patch.status !== undefined && patch.status !== atual.status) {
    mudancas.push(
      `Status: ${STATUS_ACAO_LABEL[atual.status]} → ${STATUS_ACAO_LABEL[patch.status]}${
        patch.status === "cancelada" ? ` (Justificativa: ${justificativa})` : ""
      }`,
    );
  }
  if (patch.responsavel !== undefined && patch.responsavel.trim() !== atual.responsavel) {
    mudancas.push(`Responsável: ${patch.responsavel.trim()}`);
  }
  if (patch.prazo !== undefined && patch.prazo.trim() !== atual.prazo) {
    mudancas.push(`Prazo: ${patch.prazo.trim()}`);
  }
  if (patch.evidenciaImplementacao !== undefined && patch.evidenciaImplementacao !== atual.evidenciaImplementacao) {
    mudancas.push("Evidência de implementação atualizada");
  }
  if (patch.dataImplementacao !== undefined && patch.dataImplementacao !== atual.dataImplementacao) {
    mudancas.push(`Data de implementação: ${patch.dataImplementacao || "—"}`);
  }
  if (patch.verificacaoEficacia !== undefined && patch.verificacaoEficacia !== atual.verificacaoEficacia) {
    mudancas.push("Verificação de eficácia atualizada");
  }

  const ts = nowIso();
  const atualizada: AcaoPreventivaAprovada = {
    ...atual,
    ...patch,
    medidaPreventiva:
      patch.medidaPreventiva !== undefined ? patch.medidaPreventiva.trim() || atual.medidaPreventiva : atual.medidaPreventiva,
    responsavel: patch.responsavel !== undefined ? patch.responsavel.trim() || atual.responsavel : atual.responsavel,
    prazo: patch.prazo !== undefined ? patch.prazo.trim() || atual.prazo : atual.prazo,
    justificativaCancelamento: novoStatus === "cancelada" ? justificativa : atual.justificativaCancelamento,
    atualizadoEm: ts,
    historico:
      mudancas.length > 0
        ? [
            {
              id: genId("hist"),
              data: ts,
              usuario,
              acao: "Atualização de acompanhamento",
              detalhe: mudancas.join(" · "),
            },
            ...atual.historico,
          ]
        : atual.historico,
  };

  return {
    state: {
      ...state,
      acoes: state.acoes.map((a) => (a.id === acaoId ? atualizada : a)),
    },
  };
}

export function rejeitarSugestao(
  state: MedidasPreventivasState,
  input: {
    empresaId: string;
    setor: string;
    ges: string;
    dominioId: string;
    sugestaoId: string;
    titulo: string;
    motivo?: string;
  },
  usuario = "Responsável Técnico — SST",
): MedidasPreventivasState {
  const escopo = chaveEscopoMedida({
    empresaId: input.empresaId,
    setor: input.setor,
    dominioId: input.dominioId,
  });
  const jaRejeitada = state.rejeitadas.some(
    (r) =>
      chaveEscopoMedida({ empresaId: r.empresaId, setor: r.setor, dominioId: r.dominioId }) === escopo &&
      r.sugestaoId === input.sugestaoId,
  );
  if (jaRejeitada) return state;

  const nova: SugestaoRejeitada = {
    id: genId("rej"),
    empresaId: input.empresaId,
    setor: input.setor,
    ges: input.ges,
    dominioId: normalizarDominioId(input.dominioId),
    sugestaoId: input.sugestaoId,
    titulo: input.titulo,
    motivo: (input.motivo ?? "").trim() || undefined,
    rejeitadaEm: nowIso(),
    rejeitadaPor: usuario,
  };

  return {
    ...state,
    rejeitadas: [nova, ...state.rejeitadas],
  };
}

export function adicionarAnexoAcao(
  state: MedidasPreventivasState,
  acaoId: string,
  anexo: Omit<AnexoEvidencia, "id" | "adicionadoEm">,
  usuario = "Responsável Técnico — SST",
): MedidasPreventivasState {
  const atual = state.acoes.find((a) => a.id === acaoId);
  if (!atual) return state;
  const ts = nowIso();
  const novoAnexo: AnexoEvidencia = {
    ...anexo,
    id: genId("anx"),
    adicionadoEm: ts,
  };
  const atualizada: AcaoPreventivaAprovada = {
    ...atual,
    anexos: [novoAnexo, ...atual.anexos],
    atualizadoEm: ts,
    historico: [
      {
        id: genId("hist"),
        data: ts,
        usuario,
        acao: "Anexo adicionado",
        detalhe: `${anexo.nome} (${Math.max(1, Math.round(anexo.tamanhoBytes / 1024))} KB)`,
      },
      ...atual.historico,
    ],
  };
  return {
    ...state,
    acoes: state.acoes.map((a) => (a.id === acaoId ? atualizada : a)),
  };
}

export function removerAnexoAcao(
  state: MedidasPreventivasState,
  acaoId: string,
  anexoId: string,
  usuario = "Responsável Técnico — SST",
): MedidasPreventivasState {
  const atual = state.acoes.find((a) => a.id === acaoId);
  if (!atual) return state;
  const alvo = atual.anexos.find((x) => x.id === anexoId);
  if (!alvo) return state;
  const ts = nowIso();
  const atualizada: AcaoPreventivaAprovada = {
    ...atual,
    anexos: atual.anexos.filter((x) => x.id !== anexoId),
    atualizadoEm: ts,
    historico: [
      {
        id: genId("hist"),
        data: ts,
        usuario,
        acao: "Anexo removido",
        detalhe: alvo.nome,
      },
      ...atual.historico,
    ],
  };
  return {
    ...state,
    acoes: state.acoes.map((a) => (a.id === acaoId ? atualizada : a)),
  };
}

export function adicionarSugestaoCatalogo(
  state: MedidasPreventivasState,
  dominioId: string,
  titulo: string,
): MedidasPreventivasState {
  const limpo = titulo.trim();
  if (!limpo) return state;
  const normDom = normalizarDominioId(dominioId);
  const normTxt = normalizarTextoDedup(limpo);
  if (
    state.catalogoCustom.some(
      (c) => normalizarDominioId(c.dominioId) === normDom && normalizarTextoDedup(c.titulo) === normTxt,
    )
  ) {
    return state;
  }
  return {
    ...state,
    catalogoCustom: [
      ...state.catalogoCustom,
      {
        id: genId("cat"),
        dominioId: normDom,
        titulo: limpo,
        personalizada: true,
      },
    ],
  };
}
