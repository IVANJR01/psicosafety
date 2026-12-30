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
  /** Falso enquanto o interruptor geral estiver desligado (a quantidade não bloqueia). */
  aplicaLimites: boolean;
  /**
   * Assinatura em dia (ativa ou em tolerância) ou admin. Sem isso a conta
   * fica somente leitura — vale com o interruptor ligado ou desligado.
   */
  podeOperar: boolean;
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
  /** Acesso liberado pelo administrador como demonstração, com prazo. */
  demonstracao: boolean;
  demonstracaoAte: string | null;
  /**
   * Fim de uma demonstração que já acabou (a conta não opera mais por ela).
   * Preenchido pelo servidor; null se nunca houve demonstração ou se ela vale.
   */
  demonstracaoEncerradaEm: string | null;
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
    // Banco antigo (sem o campo): deduz da situação, nunca libera a mais.
    podeOperar:
      typeof o.pode_operar === "boolean"
        ? o.pode_operar
        : situacao === "admin" || situacao === "ativa" || situacao === "tolerancia",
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
    demonstracao: o.demonstracao === true,
    demonstracaoAte: textoOuNulo(o.demonstracao_ate),
    demonstracaoEncerradaEm: textoOuNulo(o.demonstracao_encerrada_em),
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
    "Sem assinatura em dia, a conta fica somente leitura: não é possível criar ou alterar empresas, campanhas e estrutura. Seus dados continuam disponíveis para consulta e exportação.",
  VINCULO_CRUZADO: "Este registro só pode ser ligado a dados da mesma empresa.",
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

export type EstadoComercial = {
  titulo: string;
  descricao: string;
  tom: "info" | "alerta" | "bloqueio";
  /** Texto do botão que leva à tela de assinatura (null = sem botão). */
  acao: string | null;
};

/**
 * Texto do aviso de assinatura, a partir do entitlement (nunca de
 * profiles.status). Admin e assinatura ativa sem pendência: sem aviso.
 */
function dataHora(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
}

/** Demonstração acabou e a conta não opera: hora de escolher um plano. */
export function demonstracaoEncerrada(e: Entitlement): boolean {
  return !!e.demonstracaoEncerradaEm && !e.podeOperar && e.situacao !== "admin";
}

export function estadoComercial(e: Entitlement): EstadoComercial | null {
  if (e.situacao === "ativa" && e.demonstracao) {
    const ate = dataHora(e.demonstracaoAte);
    return {
      titulo: "Você está em demonstração",
      descricao: `Acesso completo${ate ? ` até ${ate}` : ""}, exceto a emissão de relatórios em PDF, que fica disponível com um plano assinado. Assine para continuar sem interrupção.`,
      tom: "alerta",
      acao: "Ver planos",
    };
  }
  if (demonstracaoEncerrada(e)) {
    return {
      titulo: "Sua demonstração terminou",
      descricao:
        "Escolha um plano e faça o pagamento para continuar. Assim que o pagamento for confirmado, a plataforma é liberada. Seus dados continuam guardados.",
      tom: "bloqueio",
      acao: "Escolher um plano",
    };
  }
  switch (e.situacao) {
    case "admin":
      return null;
    case "ativa":
      return e.cancelamentoAgendado
        ? {
            titulo: "Plano ativo até o fim do ciclo",
            descricao:
              "O cancelamento está agendado. Depois do fim do ciclo, a conta fica somente leitura.",
            tom: "info",
            acao: "Gerenciar assinatura",
          }
        : null;
    case "sem_assinatura":
      return {
        titulo: "Assine para começar",
        descricao:
          "Escolha um plano para cadastrar empresas e abrir campanhas. A liberação acontece quando o pagamento é confirmado.",
        tom: "info",
        acao: "Ver planos",
      };
    case "tolerancia":
      return {
        titulo: "Pagamento pendente",
        descricao:
          "Não conseguimos confirmar o último pagamento. Você continua operando por alguns dias; regularize para não ficar somente leitura.",
        tom: "alerta",
        acao: "Regularizar pagamento",
      };
    case "cancelada":
      return {
        titulo: "Acesso somente leitura",
        descricao:
          "A assinatura foi encerrada. Você pode consultar e exportar seus dados, mas não criar nem alterar.",
        tom: "bloqueio",
        acao: "Assinar novamente",
      };
    case "bloqueada":
      return {
        titulo: "Assinatura necessária",
        descricao:
          "A assinatura não está em dia. Seus dados seguem disponíveis para consulta e exportação.",
        tom: "bloqueio",
        acao: "Regularizar assinatura",
      };
  }
}
