import { useEffect, useMemo, useRef, useState } from "react";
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
import { P_ROTULO, nivelDoRisco } from "@/lib/aep-calculo";
import {
  MIN_JUSTIFICATIVA,
  PERIGOS_CAMPO,
  chaveRascunhoCampo,
  mesclarAvaliacaoCampo,
  perigoCampoValido,
  severidadeDoPerigo,
  type AvaliacaoCampoSetor,
  type AvaliacoesCampo,
  type AjustesPSetor,
  type PerigoCampo,
} from "@/lib/avaliacao-campo";
import { salvarAvaliacaoCampo } from "@/lib/avaliacao-campo-db";
import type { GesInventario } from "@/lib/exports/aep-data";

function lerRascunho(chave: string): AvaliacoesCampo {
  try {
    const bruto = localStorage.getItem(chave);
    if (!bruto) return {};
    const lido = JSON.parse(bruto) as AvaliacoesCampo;
    return lido && typeof lido === "object" ? lido : {};
  } catch {
    return {};
  }
}

function gravarRascunho(chave: string, rascunho: AvaliacoesCampo) {
  localStorage.setItem(chave, JSON.stringify(rascunho));
}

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
  const chave = chaveRascunhoCampo(empresaId, campanhaId);
  const [rascunho, setRascunho] = useState<AvaliacoesCampo>({});
  useEffect(() => setRascunho(lerRascunho(chave)), [chave]);

  const guardarRascunho = (setor: AvaliacaoCampoSetor) => {
    setRascunho((atual) => {
      const proximo = { ...atual, [setor.gesChave]: setor };
      gravarRascunho(chave, proximo);
      return proximo;
    });
  };

  const limparRascunho = (gesChave: string) => {
    setRascunho((atual) => {
      const proximo = { ...atual };
      delete proximo[gesChave];
      if (Object.keys(proximo).length === 0) localStorage.removeItem(chave);
      else gravarRascunho(chave, proximo);
      return proximo;
    });
  };

  return (
    <Card>
      <CardContent className="pt-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Avaliação de campo por setor</h2>
          <p className="text-sm text-muted-foreground">
            Preencha processo, expostos, medidas e exposição, e confirme ou ajuste o P de cada
            perigo. O rascunho fica neste navegador até você salvar. O PDF e as telas usam o que
            estiver salvo.
          </p>
        </div>
        {ges.map((g) => (
          <FormularioSetor
            key={`${empresaId}:${campanhaId ?? "todas"}:${g.label}`}
            empresaId={empresaId}
            campanhaId={campanhaId}
            ges={g}
            inicial={mesclarAvaliacaoCampo(avaliacoes[g.label], rascunho[g.label], g.label)}
            temRascunho={Boolean(rascunho[g.label])}
            onRascunho={guardarRascunho}
            onSalvo={(salva) => {
              limparRascunho(g.label);
              onSalvo({ ...avaliacoes, [g.label]: salva });
            }}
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
  temRascunho,
  onRascunho,
  onSalvo,
}: {
  empresaId: string;
  campanhaId: string | null;
  ges: GesInventario;
  inicial: AvaliacaoCampoSetor;
  temRascunho: boolean;
  onRascunho: (setor: AvaliacaoCampoSetor) => void;
  onSalvo: (salva: AvaliacaoCampoSetor) => void;
}) {
  const [form, setForm] = useState(inicial);
  const [salvando, setSalvando] = useState(false);
  const [status, setStatus] = useState<"salvo" | "erro" | null>(null);
  const [erro, setErro] = useState("");
  const [destaque, setDestaque] = useState<string | null>(null);
  const inicialSerial = useRef(JSON.stringify(inicial));
  useEffect(() => {
    const serial = JSON.stringify(inicial);
    if (serial === inicialSerial.current) return;
    inicialSerial.current = serial;
    setForm(inicial);
  }, [inicial]);

  const perigosQuestionario = ges.perigos ?? [];
  const ajustes = form.ajustesP ?? {};

  const atualizar = (patch: Partial<AvaliacaoCampoSetor>) => {
    setForm((atual) => {
      const proximo = { ...atual, ...patch, gesChave: ges.label };
      onRascunho(proximo);
      return proximo;
    });
    setStatus(null);
  };

  const atualizarPerigo = (i: number, patch: Partial<PerigoCampo>) =>
    atualizar({
      perigos: form.perigos.map((p, idx) => (idx === i ? { ...p, ...patch } : p)),
    });

  const definirP = (perigo: Perigo, pQuestionario: number, pCampo: number) => {
    const proximo: AjustesPSetor = { ...ajustes };
    if (pCampo === pQuestionario) delete proximo[perigo];
    else proximo[perigo] = { p: pCampo, justificativa: proximo[perigo]?.justificativa ?? "" };
    atualizar({ ajustesP: proximo });
  };

  const definirJustificativa = (perigo: Perigo, justificativa: string) => {
    const atual = ajustes[perigo];
    if (!atual) return;
    atualizar({ ajustesP: { ...ajustes, [perigo]: { ...atual, justificativa } } });
  };

  const adicionar = () => {
    const perigo = PERIGOS_CAMPO[0];
    atualizar({
      perigos: [
        ...form.perigos,
        {
          perigo,
          fonte: "",
          p: 3,
          s: severidadeDoPerigo(perigo),
          medidas: "",
          exposicao: "",
        },
      ],
    });
  };

  const primeiroInvalido = useMemo(() => {
    for (const linha of perigosQuestionario) {
      const ajuste = ajustes[linha.perigo];
      if (!ajuste || ajuste.p === linha.pQuestionario) continue;
      if (ajuste.justificativa.trim().length < MIN_JUSTIFICATIVA) {
        return `just-${ges.label}-${linha.perigo}`;
      }
    }
    const perigoRuim = form.perigos.findIndex((p) => !perigoCampoValido(p));
    if (perigoRuim >= 0) return `fonte-${ges.label}-${perigoRuim}`;
    return null;
  }, [ajustes, form.perigos, ges.label, perigosQuestionario]);

  const salvar = async () => {
    if (primeiroInvalido) {
      setDestaque(primeiroInvalido);
      setStatus("erro");
      setErro(
        primeiroInvalido.startsWith("just-")
          ? `Escreva ao menos ${MIN_JUSTIFICATIVA} caracteres.`
          : "Cada perigo de campo precisa de fonte, P e S entre 1 e 5.",
      );
      requestAnimationFrame(() => {
        const alvo = document.getElementById(primeiroInvalido);
        alvo?.scrollIntoView({ behavior: "smooth", block: "center" });
        alvo?.focus();
      });
      return;
    }
    const ajustesLimpos: AjustesPSetor = {};
    for (const linha of perigosQuestionario) {
      const ajuste = ajustes[linha.perigo];
      if (ajuste && ajuste.p !== linha.pQuestionario) {
        ajustesLimpos[linha.perigo] = { p: ajuste.p, justificativa: ajuste.justificativa.trim() };
      }
    }
    const paraSalvar = { ...form, gesChave: ges.label, ajustesP: ajustesLimpos };
    setSalvando(true);
    setDestaque(null);
    try {
      await salvarAvaliacaoCampo(empresaId, campanhaId, paraSalvar);
      onSalvo(paraSalvar);
      setStatus("salvo");
      setErro("");
      toast.success(`Avaliação salva: ${ges.label}`);
    } catch (err) {
      const mensagem = err instanceof Error ? err.message : String(err);
      setStatus("erro");
      setErro(`Não foi possível salvar a avaliação: ${mensagem}`);
      toast.error(`Não foi possível salvar a avaliação: ${mensagem}`);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="rounded-lg border p-4 space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-semibold text-sm">{ges.label}</h3>
        {temRascunho && status !== "salvo" ? (
          <span className="text-xs text-muted-foreground">Rascunho neste navegador</span>
        ) : null}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1 md:col-span-2">
          <Label>Processo, ambiente ou atividade</Label>
          <Textarea
            value={form.processo}
            onChange={(e) => atualizar({ processo: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label>Efetivo total / Expostos</Label>
          <Input
            type="number"
            min={0}
            value={form.expostos ?? ""}
            onChange={(e) =>
              atualizar({
                expostos: e.target.value === "" ? null : Number(e.target.value),
              })
            }
          />
        </div>
        <div className="space-y-1">
          <Label>Medidas existentes</Label>
          <Input value={form.medidas} onChange={(e) => atualizar({ medidas: e.target.value })} />
        </div>
        <div className="space-y-1 md:col-span-2">
          <Label>Exposição</Label>
          <Input
            value={form.exposicao}
            onChange={(e) => atualizar({ exposicao: e.target.value })}
          />
        </div>
      </div>

      {perigosQuestionario.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-medium">P em campo</h4>
          <p className="text-xs text-muted-foreground">
            O P do questionário é provisório. Se a visita indicar outro valor, justifique o ajuste.
          </p>
          {perigosQuestionario.map((linha) => {
            const pCampo = ajustes[linha.perigo]?.p ?? linha.pQuestionario;
            const mudou = pCampo !== linha.pQuestionario;
            const justificativa = ajustes[linha.perigo]?.justificativa ?? "";
            const idJust = `just-${ges.label}-${linha.perigo}`;
            const curta = mudou && justificativa.trim().length < MIN_JUSTIFICATIVA;
            const r = pCampo * linha.s;
            return (
              <div key={linha.perigo} className="rounded-md border p-3 space-y-2">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div className="text-sm font-medium">{linha.perigo}</div>
                  <div className="text-xs text-muted-foreground">
                    Questionário: P{linha.pQuestionario} · campo: {pCampo} × {linha.s} = {r} ·{" "}
                    {nivelDoRisco(r)}
                  </div>
                </div>
                <div className="max-w-xs space-y-1">
                  <Label>P em campo</Label>
                  <Select
                    value={String(pCampo)}
                    onValueChange={(v) => definirP(linha.perigo, linha.pQuestionario, Number(v))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[1, 2, 3, 4, 5].map((v) => (
                        <SelectItem key={v} value={String(v)}>
                          P{v} — {P_ROTULO[v]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {mudou && (
                  <div className="space-y-1">
                    <Label htmlFor={idJust}>Justificativa do ajuste (obrigatória)</Label>
                    <Textarea
                      id={idJust}
                      rows={2}
                      aria-invalid={curta}
                      className={
                        curta ? "border-destructive ring-2 ring-destructive/40" : undefined
                      }
                      placeholder="O que a visita a campo mostrou (atividade, controles existentes, pessoas ouvidas)"
                      value={justificativa}
                      onChange={(e) => definirJustificativa(linha.perigo, e.target.value)}
                    />
                    {curta && (
                      <p className="text-xs text-destructive">
                        Escreva ao menos {MIN_JUSTIFICATIVA} caracteres.
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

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
                id={`fonte-${ges.label}-${i}`}
                value={p.fonte}
                aria-invalid={destaque === `fonte-${ges.label}-${i}`}
                className={
                  destaque === `fonte-${ges.label}-${i}`
                    ? "border-destructive ring-2 ring-destructive/40"
                    : undefined
                }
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
                  atualizar({ perigos: form.perigos.filter((_, idx) => idx !== i) })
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

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={adicionar}>
          Adicionar avaliação de campo
        </Button>
        <Button type="button" onClick={salvar} disabled={salvando}>
          {salvando ? "Salvando…" : "Salvar avaliação"}
        </Button>
        {status === "salvo" && <span className="text-sm text-emerald-700">Avaliação salva.</span>}
        {status === "erro" && <span className="text-sm text-destructive">{erro}</span>}
      </div>
    </div>
  );
}
