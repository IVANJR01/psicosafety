import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { Perigo } from "@/lib/aep-catalogo";
import { fmtPct, nivelDoRisco, P_ROTULO } from "@/lib/aep-calculo";
import type { GesInventario } from "@/lib/exports/aep-data";

export type AjustesP = Record<string, Partial<Record<Perigo, number>>>;

/**
 * Antes de gerar a AEP, o responsável técnico confirma ou ajusta o P de cada
 * perigo, depois da visita a campo. O P do questionário é só triagem.
 * O ajuste vale para esta exportação e não é gravado no banco.
 */
export function AjusteProbabilidadeDialog({
  open,
  ges,
  onConfirmar,
  onCancelar,
}: {
  open: boolean;
  ges: GesInventario[];
  onConfirmar: (ajustes: AjustesP) => void;
  onCancelar: () => void;
}) {
  const linhas = useMemo(
    () =>
      ges.flatMap((g) =>
        (g.perigos ?? []).map((l) => ({ ges: g.label, l, chave: `${g.label}||${l.perigo}` })),
      ),
    [ges],
  );
  const [p, setP] = useState<Record<string, number>>({});
  useEffect(() => {
    if (open) setP({});
  }, [open]);

  const confirmar = () => {
    const ajustes: AjustesP = {};
    for (const { ges: g, l, chave } of linhas) {
      const v = p[chave];
      if (v && v !== l.pQuestionario) (ajustes[g] ??= {})[l.perigo] = v;
    }
    onConfirmar(ajustes);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancelar()}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Confirmar a probabilidade (P) em campo</DialogTitle>
          <DialogDescription>
            O P abaixo vem do questionário e é provisório. Ajuste se a visita a campo indicar outro
            valor (exigências da atividade e controles existentes, NR-01, 1.5.4.4.5.3). O ajuste
            vale só para este PDF.
          </DialogDescription>
        </DialogHeader>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1 pr-2">GES</th>
              <th className="py-1 pr-2">Perigo</th>
              <th className="py-1 pr-2">Questionário</th>
              <th className="py-1 pr-2">P em campo</th>
              <th className="py-1">P × S</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map(({ ges: g, l, chave }, i) => {
              const pAtual = p[chave] ?? l.pQuestionario;
              const r = pAtual * l.s;
              const id = `p-${i}`;
              return (
                <tr key={chave} className="border-t align-top">
                  <td className="py-1.5 pr-2 font-medium">
                    {i === 0 || linhas[i - 1].ges !== g ? g : ""}
                  </td>
                  <td className="py-1.5 pr-2">{l.perigo}</td>
                  <td className="py-1.5 pr-2 whitespace-nowrap">
                    {fmtPct(l.criticidade)} · P{l.pQuestionario}
                  </td>
                  <td className="py-1.5 pr-2">
                    <label htmlFor={id} className="sr-only">
                      P em campo para {l.perigo} em {g}
                    </label>
                    <select
                      id={id}
                      className="rounded border bg-background px-1 py-0.5"
                      value={pAtual}
                      onChange={(e) => setP((x) => ({ ...x, [chave]: Number(e.target.value) }))}
                    >
                      {[1, 2, 3, 4, 5].map((v) => (
                        <option key={v} value={v}>
                          P{v} — {P_ROTULO[v]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-1.5 whitespace-nowrap">
                    {pAtual} × {l.s} = {r} · {nivelDoRisco(r)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <DialogFooter>
          <Button variant="outline" onClick={onCancelar}>
            Cancelar
          </Button>
          <Button onClick={confirmar}>Gerar PDF</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
