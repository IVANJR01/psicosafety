import { Link } from "@tanstack/react-router";
import { AlertTriangle, CreditCard, Info, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { estadoComercial, type Entitlement } from "@/lib/entitlement";

const TOM = {
  info: { classe: "border-primary/25 bg-primary/5", Icone: Info },
  alerta: { classe: "border-amber-300 bg-amber-50 text-amber-950", Icone: AlertTriangle },
  bloqueio: { classe: "border-destructive/30 bg-destructive/5", Icone: Lock },
} as const;

/** Aviso do estado da assinatura no topo do painel (só informa). */
export function AvisoAssinatura({
  ent,
  semAcao = false,
}: {
  ent: Entitlement | null;
  /** Na própria tela de planos o botão não faz sentido. */
  semAcao?: boolean;
}) {
  const estado = ent ? estadoComercial(ent) : null;
  if (!estado) return null;
  const { classe, Icone } = TOM[estado.tom];
  return (
    <div
      role="status"
      className={`mb-6 flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center ${classe}`}
    >
      <Icone className="h-5 w-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{estado.titulo}</p>
        <p className="text-sm text-muted-foreground">{estado.descricao}</p>
      </div>
      {estado.acao && !semAcao && (
        <Button asChild size="sm">
          <Link to="/admin/assinar">
            <CreditCard className="mr-2 h-4 w-4" /> {estado.acao}
          </Link>
        </Button>
      )}
    </div>
  );
}
