export const STATUS_PLANO = ["pendente", "em_andamento", "concluida"] as const;
export type StatusPlano = (typeof STATUS_PLANO)[number];

export const STATUS_PLANO_ROTULO: Record<StatusPlano, string> = {
  pendente: "Pendente",
  em_andamento: "Em andamento",
  concluida: "Concluída",
};

export const GES_CHAVE_RELATO = "__relato__";

export type AcaoPlano = {
  gesChave: string;
  perigo: string;
  medidas: string;
  responsavel: string;
  prazo: string;
  acompanhamento: string;
  afericao: string;
  status: StatusPlano;
};

export type AcoesPlano = Record<string, AcaoPlano>;

export function chaveAcaoPlano(gesChave: string, perigo: string): string {
  return `${gesChave}::${perigo}`;
}

export function acaoPlanoVazia(gesChave: string, perigo: string, medidas = "", prazo = ""): AcaoPlano {
  return {
    gesChave,
    perigo,
    medidas,
    responsavel: "",
    prazo,
    acompanhamento: "",
    afericao: "",
    status: "pendente",
  };
}

export function statusPlanoValido(v: unknown): v is StatusPlano {
  return STATUS_PLANO.includes(v as StatusPlano);
}

export function lerAcaoPlano(valor: unknown, gesChave: string, perigo: string): AcaoPlano | null {
  if (!valor || typeof valor !== "object") return null;
  const item = valor as Partial<AcaoPlano>;
  return {
    gesChave,
    perigo,
    medidas: String(item.medidas ?? "").trim(),
    responsavel: String(item.responsavel ?? "").trim(),
    prazo: String(item.prazo ?? "").trim(),
    acompanhamento: String(item.acompanhamento ?? "").trim(),
    afericao: String(item.afericao ?? "").trim(),
    status: statusPlanoValido(item.status) ? item.status : "pendente",
  };
}

export function chaveRascunhoPlano(empresaId: string, campanhaId: string | null): string {
  return `psicosafety:aep-plano:${empresaId}:${campanhaId ?? "todas"}`;
}

export function medidasComoLista(texto: string): string[] {
  return texto
    .split(/\n+/)
    .map((l) => l.replace(/^[•\-]\s*/, "").trim())
    .filter(Boolean);
}

export function medidasComoTexto(lista: string[]): string {
  return lista.map((m) => m.trim()).filter(Boolean).join("\n");
}
