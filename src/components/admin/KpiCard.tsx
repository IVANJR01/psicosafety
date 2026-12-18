import { type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

type Props = {
  label: string;
  value: React.ReactNode;
  icon?: LucideIcon;
  hint?: React.ReactNode;
  /** Cor só no ícone, e só quando quer dizer algo (ex.: há pendências). */
  tone?: "default" | "primary" | "success" | "warning" | "destructive";
  className?: string;
  /** Sem dados ainda: esqueleto no lugar do número (nunca um 0 provisório). */
  carregando?: boolean;
};

// O número fica sempre na cor do texto. Antes ele herdava a cor do tom, e uma
// fileira de indicadores virava arco-íris — inclusive um "0" pintado de
// vermelho, que sugere alarme onde não há nada.
const iconTone: Record<NonNullable<Props["tone"]>, string> = {
  default: "text-muted-foreground",
  primary: "text-primary",
  success: "text-success",
  warning: "text-amber-600",
  destructive: "text-destructive",
};

export function KpiCard({
  label,
  value,
  icon: Icon,
  hint,
  tone = "default",
  className,
  carregando,
}: Props) {
  return (
    <div className={cn("rounded-xl border bg-card p-4", className)}>
      <div className="flex items-start justify-between gap-2">
        {/* Altura de 2 linhas: numa fileira, os números ficam na mesma altura
            mesmo quando um rótulo quebra e o outro não. */}
        <span className="text-sm text-muted-foreground leading-tight min-h-[2.5em]">{label}</span>
        {Icon && <Icon className={cn("h-4 w-4 shrink-0 mt-0.5", iconTone[tone])} />}
      </div>
      {carregando ? (
        <div aria-busy="true" className="mt-2 space-y-2">
          <Skeleton className="h-7 w-12" />
          <Skeleton className="h-3 w-20" />
          <span className="sr-only">Carregando</span>
        </div>
      ) : (
        <>
          <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {value}
          </div>
          {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
        </>
      )}
    </div>
  );
}
