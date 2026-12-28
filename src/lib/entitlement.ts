/**
 * Entitlement da conta: o que o plano permite agora.
 *
 * A decisão é SEMPRE do banco (função entitlement_da_conta e gatilhos em
 * empresas/campanhas). Este módulo só lê o resultado e traduz os erros de
 * limite em mensagens para a tela — nunca libera nada por conta própria.
 */

export type SituacaoEntitlement =
  "admin" | "sem_assinatura" | "ativa" | "tolerancia" | "cancelada" | "bloqueada";

export type Entitlement = {
  situacao: SituacaoEntitlement;
  /** Falso enquanto o interruptor geral estiver desligado (nada é bloqueado). */
  aplicaLimites: boolean;
  podeColetar: boolean;
  podeCriarEmpresa: boolean;
  planoNome: string | null;
  cicloInicio: string | null;
  cicloFim: string | null;
  maxEmpresas: number | null;
  empresasOcupadas: number | null;
  quotaMensal: number | null;
  respostasConsumidas: number | null;
  respostasRestantes: number | null;
  cancelamentoAgendado: boolean;
};

const SITUACOES: ReadonlySet<string> = new Set([
  "admin",
  "sem_assinatura",
  "ativa",
  "tolerancia",
  "cancelada",
  "bloqueada",
]);

function numeroOuNulo(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function textoOuNulo(v: unknown): string | null {
  return typeof v === "string" && v !== "" ? v : null;
}

/**
 * Converte o JSON da função SQL. Qualquer valor inesperado vira a leitura
 * mais restritiva para a TELA ("bloqueada"); o banco continua decidindo.
 */
export function lerEntitlement(raw: unknown): Entitlement {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const situacao = (
    typeof o.situacao === "string" && SITUACOES.has(o.situacao) ? o.situacao : "bloqueada"
  ) as SituacaoEntitlement;
  return {
    situacao,
    aplicaLimites: o.aplica_limites === true,
    podeColetar: o.pode_coletar === true,
    podeCriarEmpresa: o.pode_criar_empresa === true,
    planoNome: textoOuNulo(o.plano_nome),
    cicloInicio: textoOuNulo(o.ciclo_inicio),
    cicloFim: textoOuNulo(o.ciclo_fim),
    maxEmpresas: numeroOuNulo(o.max_empresas),
    empresasOcupadas: numeroOuNulo(o.empresas_ocupadas),
    quotaMensal: numeroOuNulo(o.quota_mensal),
    respostasConsumidas: numeroOuNulo(o.respostas_consumidas),
    respostasRestantes: numeroOuNulo(o.respostas_restantes),
    cancelamentoAgendado: o.cancelamento_agendado === true,
  };
}

export const ROTULO_SITUACAO: Record<SituacaoEntitlement, string> = {
  admin: "Administrador (sem limites)",
  sem_assinatura: "Sem assinatura",
  ativa: "Assinatura ativa",
  tolerancia: "Pagamento pendente (em tolerância)",
  cancelada: "Assinatura cancelada (somente leitura)",
  bloqueada: "Assinatura sem pagamento em dia",
};

/** Mostrar o painel de uso só faz sentido com plano e limites conhecidos. */
export function temUsoParaMostrar(e: Entitlement): boolean {
  return (
    e.situacao !== "admin" &&
    e.situacao !== "sem_assinatura" &&
    e.quotaMensal !== null &&
    e.maxEmpresas !== null
  );
}

const MENSAGENS_LIMITE: Record<string, string> = {
  LIMITE_EMPRESAS:
    "Seu plano já está no limite de empresas ativas neste ciclo. Faça upgrade para cadastrar ou reativar outra empresa.",
  QUOTA_ESGOTADA:
    "As respostas incluídas no seu plano neste ciclo acabaram. A coleta volta no próximo ciclo ou com upgrade.",
  ASSINATURA_NAO_ATIVA:
    "Sua assinatura não está em dia. Regularize o pagamento para criar empresas ou campanhas. Seus dados continuam disponíveis para consulta.",
};

/**
 * Se o erro do banco for um bloqueio de plano, devolve a mensagem para o
 * usuário; senão, devolve null e o chamador trata o erro como antes.
 */
export function mensagemDeLimite(erro: unknown): string | null {
  const texto =
    erro && typeof erro === "object" && "message" in erro
      ? String((erro as { message: unknown }).message)
      : typeof erro === "string"
        ? erro
        : "";
  for (const codigo of Object.keys(MENSAGENS_LIMITE)) {
    if (texto.includes(codigo)) return MENSAGENS_LIMITE[codigo];
  }
  return null;
}

/** Repassa o erro, trocando-o pela mensagem amigável quando é um limite. */
export function erroComMensagemDeLimite(erro: unknown): unknown {
  const msg = mensagemDeLimite(erro);
  return msg ? new Error(msg) : erro;
}
