import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { Perigo } from "@/lib/aep-catalogo";
import {
  PERIGOS_CAMPO,
  avaliacaoVazia,
  perigoCampoValido,
  severidadeDoPerigo,
  type AvaliacaoCampoSetor,
  type AvaliacoesCampo,
  type PerigoCampo,
} from "@/lib/avaliacao-campo";
import { salvarAvaliacaoCampo } from "@/lib/avaliacao-campo-db";
import type { GesInventario } from "@/lib/exports/aep-data";

export function AvaliacaoCampoPainel({
  empresaId,
  campanhaId,
  ges,
  avaliacoes,
  onSalvo,
}: {
  empresaId: string;
  campanhaId: string | null;
  ges: GesInventario[];
  avaliacoes: AvaliacoesCampo;
  onSalvo: (proxima: AvaliacoesCampo) => void;
}) {
  return (
    <Card>
      <CardContent className="pt-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Avaliação de campo por setor</h2>
          <p className="text-sm text-muted-foreground">
            Preencha processo, expostos, medidas e exposição. Em setor com menos de 3 respostas,
            registre também os perigos observados em campo. O PDF imprime o que estiver salvo.
          </p>
        </div>
        {ges.map((g) => (
          <FormularioSetor
            key={g.label}
            empresaId={empresaId}
            campanhaId={campanhaId}
            ges={g}
            inicial={avaliacoes[g.label] ?? avaliacaoVazia(g.label)}
            onSalvo={(salva) => onSalvo({ ...avaliacoes, [g.label]: salva })}
          />
        ))}
      </CardContent>
    </Card>
  );
}

function FormularioSetor({
  empresaId,
  campanhaId,
  ges,
  inicial,
  onSalvo,
}: {
  empresaId: string;
  campanhaId: string | null;
  ges: GesInventario;
  inicial: AvaliacaoCampoSetor;
  onSalvo: (salva: AvaliacaoCampoSetor) => void;
}) {
  const [form, setForm] = useState(inicial);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => setForm(inicial), [inicial]);

  const pequeno = !ges.perigos;
  const atualizarPerigo = (i: number, patch: Partial<PerigoCampo>) =>
    setForm((f) => ({
      ...f,
      perigos: f.perigos.map((p, idx) => (idx === i ? { ...p, ...patch } : p)),
    }));

  const adicionar = () => {
    const perigo = PERIGOS_CAMPO[0];
    setForm((f) => ({
      ...f,
      perigos: [
        ...f.perigos,
        {
          perigo,
          fonte: "",
          p: 3,
          s: severidadeDoPerigo(perigo),
          medidas: "",
          exposicao: "",
        },
      ],
    }));
  };

  const salvar = async () => {
    if (form.perigos.some((p) => !perigoCampoValido(p))) {
      toast.error("Cada perigo de campo precisa de fonte, P e S entre 1 e 5.");
      return;
    }
    setSalvando(true);
    try {
      await salvarAvaliacaoCampo(empresaId, campanhaId, form);
      onSalvo(form);
      toast.success(`Avaliação de campo salva: ${ges.label}`);
    } catch (err) {
      toast.error(
        `Não foi possível salvar a avaliação de campo: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="rounded-lg border p-4 space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-semibold text-sm">{ges.label}</h3>
        {pequeno && (
          <span className="text-xs text-muted-foreground">Menos de 3 respostas — avaliar em campo</span>
        )}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1 md:col-span-2">
          <Label>Processo, ambiente ou atividade</Label>
          <Textarea
            value={form.processo}
            onChange={(e) => setForm({ ...form, processo: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label>Efetivo total / Expostos</Label>
          <Input
            type="number"
            min={0}
            value={form.expostos ?? ""}
            onChange={(e) =>
              setForm({
                ...form,
                expostos: e.target.value === "" ? null : Number(e.target.value),
              })
            }
          />
        </div>
        <div className="space-y-1">
          <Label>Medidas existentes</Label>
          <Input
            value={form.medidas}
            onChange={(e) => setForm({ ...form, medidas: e.target.value })}
          />
        </div>
        <div className="space-y-1 md:col-span-2">
          <Label>Exposição</Label>
          <Input
            value={form.exposicao}
            onChange={(e) => setForm({ ...form, exposicao: e.target.value })}
          />
        </div>
      </div>

      {form.perigos.map((p, i) => (
        <div key={`${p.perigo}-${i}`} className="rounded-md bg-muted/40 p-3 space-y-2">
          <div className="grid gap-2 md:grid-cols-3">
            <div className="space-y-1 md:col-span-3">
              <Label>Perigo (Guia MTE)</Label>
              <Select
                value={p.perigo}
                onValueChange={(v) =>
                  atualizarPerigo(i, {
                    perigo: v as Perigo,
                    s: severidadeDoPerigo(v as Perigo),
                  })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERIGOS_CAMPO.map((nome) => (
                    <SelectItem key={nome} value={nome}>
                      {nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1 md:col-span-3">
              <Label>Fonte / observação de campo</Label>
              <Textarea
                value={p.fonte}
                onChange={(e) => atualizarPerigo(i, { fonte: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>P</Label>
              <Input
                type="number"
                min={1}
                max={5}
                value={p.p}
                onChange={(e) => atualizarPerigo(i, { p: Number(e.target.value) })}
              />
            </div>
            <div className="space-y-1">
              <Label>S</Label>
              <Input
                type="number"
                min={1}
                max={5}
                value={p.s}
                onChange={(e) => atualizarPerigo(i, { s: Number(e.target.value) })}
              />
            </div>
            <div className="flex items-end">
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setForm((f) => ({ ...f, perigos: f.perigos.filter((_, idx) => idx !== i) }))
                }
              >
                Remover
              </Button>
            </div>
            <div className="space-y-1 md:col-span-3">
              <Label>Medidas existentes deste perigo</Label>
              <Input
                value={p.medidas}
                onChange={(e) => atualizarPerigo(i, { medidas: e.target.value })}
              />
            </div>
            <div className="space-y-1 md:col-span-3">
              <Label>Exposição deste perigo</Label>
              <Input
                value={p.exposicao}
                onChange={(e) => atualizarPerigo(i, { exposicao: e.target.value })}
              />
            </div>
          </div>
        </div>
      ))}

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={adicionar}>
          Adicionar avaliação de campo
        </Button>
        <Button type="button" onClick={salvar} disabled={salvando}>
          {salvando ? "Salvando…" : "Salvar setor"}
        </Button>
      </div>
    </div>
  );
}
