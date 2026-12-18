import { Fragment, useEffect, useMemo, useState } from "react";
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
export type JustificativasP = Record<string, Partial<Record<Perigo, string>>>;
export type ResultadoAjusteP = { ajustes: AjustesP; justificativas: JustificativasP };

/** Mínimo de caracteres da justificativa (evita "ok", "ajustado"). */
export const MIN_JUSTIFICATIVA = 10;

/**
 * Antes de gerar a AEP, o responsável técnico confirma ou ajusta o P de cada
 * perigo, depois da visita a campo. O P do questionário é só triagem.
 * O ajuste vale para esta exportação e não é gravado no banco. Todo P alterado
 * exige justificativa, impressa na seção 05 do PDF (NR-01, 1.5.7.3.3).
 */
export function AjusteProbabilidadeDialog({
  open,
  ges,
  onConfirmar,
  onCancelar,
}: {
  open: boolean;
  ges: GesInventario[];
  onConfirmar: (resultado: ResultadoAjusteP) => void;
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
  const [just, setJust] = useState<Record<string, string>>({});
  useEffect(() => {
    if (open) {
      setP({});
      setJust({});
    }
  }, [open]);

  const alterada = (chave: string, pQ: number) => (p[chave] ?? pQ) !== pQ;
  const faltando = linhas.filter(
    ({ l, chave }) =>
      alterada(chave, l.pQuestionario) && (just[chave] ?? "").trim().length < MIN_JUSTIFICATIVA,
  ).length;

  const confirmar = () => {
    if (faltando > 0) return;
    const ajustes: AjustesP = {};
    const justificativas: JustificativasP = {};
    for (const { ges: g, l, chave } of linhas) {
      if (!alterada(chave, l.pQuestionario)) continue;
      (ajustes[g] ??= {})[l.perigo] = p[chave];
      (justificativas[g] ??= {})[l.perigo] = just[chave].trim();
    }
    onConfirmar({ ajustes, justificativas });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancelar()}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Confirmar a probabilidade (P) em campo</DialogTitle>
          <DialogDescription>
            O P abaixo vem do questionário e é provisório. Ajuste se a visita a campo indicar outro
            valor (exigências da atividade e controles existentes, NR-01, 1.5.4.4.5.3). Todo P
            alterado precisa de justificativa, que sai impressa no inventário (NR-01, 1.5.7.3.3). O
            ajuste vale só para este PDF.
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
              const mudou = alterada(chave, l.pQuestionario);
              const textoJust = just[chave] ?? "";
              const curta = mudou && textoJust.trim().length < MIN_JUSTIFICATIVA;
              return (
                <Fragment key={chave}>
                  <tr className="border-t align-top">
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
                  {mudou && (
                    <tr>
                      <td />
                      <td colSpan={4} className="pb-2">
                        <label htmlFor={`${id}-just`} className="text-xs font-medium">
                          Justificativa do ajuste (obrigatória)
                        </label>
                        <textarea
                          id={`${id}-just`}
                          required
                          rows={2}
                          aria-invalid={curta}
                          className="mt-1 w-full rounded border bg-background px-2 py-1 text-sm"
                          placeholder="O que a visita a campo mostrou (atividade, controles existentes, pessoas ouvidas)"
                          value={textoJust}
                          onChange={(e) => setJust((x) => ({ ...x, [chave]: e.target.value }))}
                        />
                        {curta && (
                          <p className="text-xs text-destructive">
                            Escreva ao menos {MIN_JUSTIFICATIVA} caracteres.
                          </p>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        <DialogFooter>
          <Button variant="outline" onClick={onCancelar}>
            Cancelar
          </Button>
          <Button onClick={confirmar} disabled={faltando > 0}>
            {faltando > 0 ? `Falta justificar ${faltando} ajuste(s)` : "Gerar PDF"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
