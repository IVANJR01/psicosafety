import { cn } from "@/lib/utils";
import type { StatusStripePlano } from "@/lib/stripe/planos-admin";

const MAPA: Record<StatusStripePlano, { rotulo: string; classes: string; ponto: string }> = {
  configurado: {
    rotulo: "Configurado",
    classes: "bg-emerald-500/10 text-emerald-700 border-emerald-500/30",
    ponto: "bg-emerald-500",
  },
  nao_configurado: {
    rotulo: "Não configurado",
    classes: "bg-amber-500/10 text-amber-800 border-amber-500/30",
    ponto: "bg-amber-500",
  },
  atencao: {
    rotulo: "Requer atenção",
    classes: "bg-amber-500/10 text-amber-800 border-amber-500/40",
    ponto: "bg-amber-500",
  },
  invalido: {
    rotulo: "Inválido",
    classes: "bg-destructive/10 text-destructive border-destructive/30",
    ponto: "bg-destructive",
  },
};

export function StripeStatusBadge({
  status,
  className,
}: {
  status: StatusStripePlano;
  className?: string;
}) {
  const m = MAPA[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        m.classes,
        className,
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", m.ponto)} aria-hidden />
      {m.rotulo}
    </span>
  );
}
