import { normalizarChaveGes } from "./exports/aep-data";

export type NivelTriagemSugestao = "BAIXO" | "MEDIO" | "ALTO";

export type RespostaControleExistente =
  | "sim_existe"
  | "existe_parcialmente"
  | "nao_existe"
  | "nao_verificada";

export type EficaciaControle =
  | "nao_avaliada"
  | "eficaz"
  | "parcialmente_eficaz"
  | "ineficaz";

export type StatusAcaoPreventiva =
  | "aprovada"
  | "pendente_inicio"
  | "em_andamento"
  | "implementada"
  | "eficacia_verificada"
  | "requer_ajustes"
  | "cancelada";

export const STATUS_ACAO_OPTIONS: Array<{ value: StatusAcaoPreventiva; label: string }> = [
  { value: "aprovada", label: "Aprovada" },
  { value: "pendente_inicio", label: "Pendente de início" },
  { value: "em_andamento", label: "Em andamento" },
  { value: "implementada", label: "Implementada" },
  { value: "eficacia_verificada", label: "Eficácia verificada" },
  { value: "requer_ajustes", label: "Requer ajustes" },
  { value: "cancelada", label: "Cancelada" },
];

export const STATUS_ACAO_LABEL: Record<StatusAcaoPreventiva, string> = {
  aprovada: "Aprovada",
  pendente_inicio: "Pendente de início",
  em_andamento: "Em andamento",
  implementada: "Implementada",
  eficacia_verificada: "Eficácia verificada",
  requer_ajustes: "Requer ajustes",
  cancelada: "Cancelada",
};

export const RESPOSTA_CONTROLE_LABEL: Record<RespostaControleExistente, string> = {
  sim_existe: "Sim, já existe",
  existe_parcialmente: "Existe parcialmente",
  nao_existe: "Não existe",
  nao_verificada: "Não foi verificada",
};

export const EFICACIA_CONTROLE_LABEL: Record<EficaciaControle, string> = {
  nao_avaliada: "Não avaliada",
  eficaz: "Eficaz",
  parcialmente_eficaz: "Parcialmente eficaz",
  ineficaz: "Ineficaz",
};

export type SugestaoCatalogo = {
  id: string;
  dominioId: string;
  titulo: string;
  descricao?: string;
  prioridade?: "normal" | "prioritaria";
  personalizada?: boolean;
};

export type ControleExistenteRegistro = {
  id: string;
  empresaId: string;
  codigoEmpresa: string;
  setor: string;
  ges: string;
  dominioId: string;
  dominioTitulo: string;
  fatorRisco: string;
  resposta: RespostaControleExistente;
  descricao: string;
  evidencia: string;
  implementado: boolean;
  eficacia: EficaciaControle;
  atualizadoEm: string;
  atualizadoPor: string;
};

export type AnexoEvidencia = {
  id: string;
  nome: string;
  tipo: string;
  tamanhoBytes: number;
  dataUrl: string;
  storageBucket?: string;
  storagePath?: string;
  adicionadoEm: string;
};

export type HistoricoAlteracaoAcao = {
  id: string;
  data: string;
  usuario: string;
  acao: string;
  detalhe: string;
};

export type AcaoPreventivaAprovada = {
  id: string;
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
  responsavel: string;
  prazo: string;
  status: StatusAcaoPreventiva;
  evidenciaImplementacao: string;
  dataImplementacao: string;
  verificacaoEficacia: string;
  justificativaCancelamento?: string;
  anexos: AnexoEvidencia[];
  historico: HistoricoAlteracaoAcao[];
  criadoEm: string;
  atualizadoEm: string;
};

export type SugestaoRejeitada = {
  id: string;
  empresaId: string;
  setor: string;
  ges: string;
  dominioId: string;
  sugestaoId: string;
  titulo: string;
  motivo?: string;
  rejeitadaEm: string;
  rejeitadaPor: string;
};

export function classificarNivelSugestao(scorePct: number): NivelTriagemSugestao {
  if (scorePct >= 80) return "ALTO";
  if (scorePct >= 50) return "MEDIO";
  return "BAIXO";
}

export function deveGerarSugestoes(params: {
  nRespostas: number;
  scorePct: number;
  dominioId: string;
  ehDescritivo?: boolean;
}): { gerar: boolean; nivel: NivelTriagemSugestao | null; prioritario: boolean; motivo: string } {
  const { nRespostas, scorePct, dominioId, ehDescritivo } = params;
  if (nRespostas <= 0) {
    return { gerar: false, nivel: null, prioritario: false, motivo: "Sem respostas na coleta." };
  }
  const dimNorm = normalizarDominioId(dominioId);
  if (ehDescritivo || dimNorm === "saude") {
    return {
      gerar: false,
      nivel: null,
      prioritario: false,
      motivo: "Indicador exclusivamente descritivo: não gera ação automática.",
    };
  }
  const nivel = classificarNivelSugestao(scorePct);
  if (nivel === "BAIXO") {
    return {
      gerar: false,
      nivel,
      prioritario: false,
      motivo: "Criticidade BAIXA (0–49%): não gera plano de ação automático.",
    };
  }
  return {
    gerar: true,
    nivel,
    prioritario: nivel === "ALTO",
    motivo:
      nivel === "ALTO"
        ? "Criticidade ALTA (80–100%): sugestões prioritárias para análise do responsável técnico."
        : "Criticidade MÉDIA (50–79%): sugestões de medidas preventivas para análise do responsável técnico.",
  };
}

export function normalizarDominioId(dominioId: string): string {
  const k = (dominioId || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  if (k.includes("demand") || k.includes("exigenc")) return "demandas";
  if (k.includes("organiz")) return "organizacao";
  if (k.includes("relac") || k.includes("lideran")) return "relacoes";
  if (k.includes("interface")) return "interface";
  if (k.includes("saude") || k.includes("bem")) return "saude";
  if (k.includes("comport") || k.includes("ofens")) return "comportamentos";
  if (k.includes("valor")) return "valores";
  return k;
}

export const CATALOGO_SUGESTOES_POR_DOMINIO: Record<string, SugestaoCatalogo[]> = {
  demandas: [
    { id: "dem-1", dominioId: "demandas", titulo: "Revisar distribuição de tarefas." },
    { id: "dem-2", dominioId: "demandas", titulo: "Avaliar metas e prazos." },
    { id: "dem-3", dominioId: "demandas", titulo: "Verificar horas extras e jornadas." },
    { id: "dem-4", dominioId: "demandas", titulo: "Avaliar dimensionamento da equipe." },
    { id: "dem-5", dominioId: "demandas", titulo: "Organizar pausas e períodos de recuperação." },
  ],
  organizacao: [
    { id: "org-1", dominioId: "organizacao", titulo: "Clarificar funções e responsabilidades." },
    { id: "org-2", dominioId: "organizacao", titulo: "Melhorar distribuição das atividades." },
    { id: "org-3", dominioId: "organizacao", titulo: "Ampliar autonomia quando possível." },
    { id: "org-4", dominioId: "organizacao", titulo: "Melhorar planejamento e comunicação." },
  ],
  relacoes: [
    { id: "rel-1", dominioId: "relacoes", titulo: "Capacitar lideranças." },
    { id: "rel-2", dominioId: "relacoes", titulo: "Melhorar comunicação interna." },
    { id: "rel-3", dominioId: "relacoes", titulo: "Implantar práticas de feedback." },
    { id: "rel-4", dominioId: "relacoes", titulo: "Criar procedimentos para gestão de conflitos." },
  ],
  interface: [
    { id: "int-1", dominioId: "interface", titulo: "Avaliar jornadas e escalas." },
    { id: "int-2", dominioId: "interface", titulo: "Revisar horas extras." },
    { id: "int-3", dominioId: "interface", titulo: "Melhorar previsibilidade dos horários." },
    { id: "int-4", dominioId: "interface", titulo: "Estabelecer limites para demandas fora do expediente." },
  ],
  comportamentos: [
    { id: "comp-1", dominioId: "comportamentos", titulo: "Reforçar política de prevenção ao assédio." },
    { id: "comp-2", dominioId: "comportamentos", titulo: "Disponibilizar canal confidencial." },
    { id: "comp-3", dominioId: "comportamentos", titulo: "Implantar protocolo de apuração." },
    { id: "comp-4", dominioId: "comportamentos", titulo: "Capacitar trabalhadores e lideranças." },
    { id: "comp-5", dominioId: "comportamentos", titulo: "Prevenir retaliações contra denunciantes." },
  ],
  valores: [
    { id: "val-1", dominioId: "valores", titulo: "Fortalecer canais de escuta e transparência organizacional." },
    { id: "val-2", dominioId: "valores", titulo: "Alinhar critérios justos de reconhecimento e promoção." },
    { id: "val-3", dominioId: "valores", titulo: "Comunicar claramente mudanças organizacionais e expectativas." },
  ],
};

export function obterSugestoesParaDominio(
  dominioId: string,
  scorePct: number,
  extrasCatalogo: SugestaoCatalogo[] = [],
): SugestaoCatalogo[] {
  const norm = normalizarDominioId(dominioId);
  const base = CATALOGO_SUGESTOES_POR_DOMINIO[norm] ?? [];
  const extras = extrasCatalogo.filter((e) => normalizarDominioId(e.dominioId) === norm);
  const prioritaria = scorePct >= 80 ? "prioritaria" : "normal";
  return [...base, ...extras].map((s) => ({ ...s, prioridade: prioritaria }));
}

export function normalizarTextoDedup(v: string): string {
  return (v || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function chaveEscopoMedida(params: {
  empresaId: string;
  setor: string;
  ges?: string;
  dominioId: string;
}): string {
  return [
    (params.empresaId || "").trim().toLowerCase(),
    normalizarChaveGes(params.setor || ""),
    normalizarDominioId(params.dominioId || ""),
  ].join("|");
}
