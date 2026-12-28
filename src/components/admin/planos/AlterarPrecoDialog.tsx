import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { alterarPrecoStripe } from "@/lib/planos-admin.functions";
import { formatarReais, type PlanoCentral } from "@/lib/stripe/planos-admin";

/**
 * "Alterar preço no Stripe": cria um Price NOVO e liga ao plano. O Price
 * anterior não é apagado e as assinaturas existentes não mudam.
 */
export function AlterarPrecoDialog({
  plano,
  modo,
  open,
  onOpenChange,
  onConcluido,
}: {
  plano: PlanoCentral | null;
  modo: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onConcluido: () => void;
}) {
  const alterar = useServerFn(alterarPrecoStripe);
  const [valor, setValor] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (open && plano) {
      setValor(plano.preco_mensal.toFixed(2));
      setErro(null);
    }
  }, [open, plano]);

  if (!plano) return null;
  const atualCentavos = plano.preco?.valor_centavos ?? null;
  const novo = Number(valor.replace(",", "."));
  const novoCentavos = Math.round(novo * 100);
  const valido = Number.isFinite(novo) && novo > 0 && Math.abs(novo * 100 - novoCentavos) < 1e-6;
  const igual = atualCentavos != null && novoCentavos === atualCentavos;

  const confirmar = async () => {
    setEnviando(true);
    setErro(null);
    try {
      const r = await alterar({ data: { planId: plano.id, novoPreco: novo } });
      if (!r || typeof r !== "object") throw new Error(String(r || "Resposta inesperada."));
      toast.success(
        `Novo Price criado (${r.priceId}) e vinculado. Preço exibido: ${formatarReais(r.valorCentavos)}/mês.`,
      );
      onOpenChange(false);
      onConcluido();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !enviando && onOpenChange(v)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {atualCentavos ? "Alterar preço no Stripe" : "Criar preço no Stripe"}
          </DialogTitle>
          <DialogDescription>{plano.nome}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/40 p-3">
            <div>
              <div className="text-xs text-muted-foreground">Cobrado hoje no Stripe</div>
              <div className="font-semibold">
                {atualCentavos ? `${formatarReais(atualCentavos)}/mês` : "Sem Price vinculado"}
              </div>
              {plano.preco && (
                <div className="font-mono text-[11px] text-muted-foreground break-all">
                  {plano.preco.stripe_price_id}
                </div>
              )}
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Modo</div>
              <div className="font-semibold">{modo === "test" ? "Teste" : "Live"}</div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="novo-preco">Novo preço mensal (R$)</Label>
            <Input
              id="novo-preco"
              inputMode="decimal"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              disabled={enviando}
            />
            {!valido && valor !== "" && (
              <p className="text-xs text-destructive">
                Informe um valor maior que zero, com até 2 casas.
              </p>
            )}
            {igual && <p className="text-xs text-amber-700">Este já é o preço cobrado.</p>}
          </div>

          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950 space-y-1.5">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4" /> Como funciona
            </div>
            <ul className="list-disc pl-5 space-y-1 text-xs">
              <li>
                No Stripe, um Price é <strong>imutável</strong>: o valor não pode ser editado. Por
                isso será criado um <strong>Price novo</strong> no mesmo Product.
              </li>
              <li>O novo Price passa a ser usado nos próximos checkouts deste plano.</li>
              <li>
                O Price anterior <strong>não é apagado</strong>: fica no histórico e continua no
                Stripe.
              </li>
              <li>
                <strong>Nenhuma assinatura existente é alterada.</strong>{" "}
                {plano.uso.assinaturas > 0
                  ? `As ${plano.uso.assinaturas} assinatura(s) deste plano continuam no preço em que foram feitas.`
                  : "Este plano não tem assinaturas ativas."}
              </li>
              <li>O preço exibido no PsicoSafety é atualizado junto, para não divergir.</li>
            </ul>
          </div>

          {erro && (
            <p className="rounded-md border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">
              {erro}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={enviando}>
            Cancelar
          </Button>
          <Button onClick={confirmar} disabled={!valido || igual || enviando}>
            {enviando && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {valido ? `Criar Price de ${formatarReais(novoCentavos)}/mês` : "Criar Price"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
