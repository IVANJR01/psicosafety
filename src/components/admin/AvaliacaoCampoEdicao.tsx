import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
  PLACEHOLDER_MEDIDAS_EXISTENTES,
  avaliacaoDoGes,
  avaliacaoVazia,
  chaveRascunhoCampo,
  detalhePerigoVazio,
  mesclarAvaliacaoCampo,
  perigoCampoValido,
  severidadeDoPerigo,
  type AvaliacaoCampoSetor,
  type AvaliacoesCampo,
  type AjustePCampo,
  type AjustesPSetor,
  type PerigoCampo,
} from "@/lib/avaliacao-campo";
import { salvarAvaliacaoCampo } from "@/lib/avaliacao-campo-db";
import { formatarErroSupabase } from "@/lib/supabase-erro";
import type { PerigoInventario } from "@/lib/exports/aep-conteudo";
import {
  AJUDA_EFETIVO_TOTAL,
  AJUDA_EXPOSICAO,
  AJUDA_MEDIDAS_EXISTENTES,
  PLACEHOLDER_EXPOSICAO,
  aplicarModeloMedidasExistentes,
  aplicarModeloMedidasNoSetor,
  campoMedidasVazio,
  medidasExistentesParaGravar,
  modeloDoGes,
} from "@/lib/medidas-aep";

export type EdicaoCampoInventario = {
  empresaId: string;
  campanhaId: string | null;
  avaliacoes: AvaliacoesCampo;
  onSalvo: (proxima: AvaliacoesCampo) => void;
};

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

function limparRascunhoSetor(chave: string, gesChave: string) {
  const atual = lerRascunho(chave);
  delete atual[gesChave];
  if (Object.keys(atual).length === 0) localStorage.removeItem(chave);
  else gravarRascunho(chave, atual);
}

function avaliacaoAtual(
  edicao: EdicaoCampoInventario,
  gesChave: string,
): AvaliacaoCampoSetor {
  const chave = chaveRascunhoCampo(edicao.empresaId, edicao.campanhaId);
  const rascunho = lerRascunho(chave);
  return mesclarAvaliacaoCampo(
    avaliacaoDoGes(edicao.avaliacoes, gesChave),
    avaliacaoDoGes(rascunho, gesChave) ?? rascunho[gesChave],
    gesChave,
  );
}

function guardarSetor(edicao: EdicaoCampoInventario, setor: AvaliacaoCampoSetor) {
  const chave = chaveRascunhoCampo(edicao.empresaId, edicao.campanhaId);
  gravarRascunho(chave, { ...lerRascunho(chave), [setor.gesChave]: setor });
}

function avisarModelo(aplicados: number, recusados: number) {
  if (aplicados && recusados) {
    toast.success(
      `Modelo aplicado em ${aplicados} campo(s) vazio(s). Campos já salvos pelo técnico não foram alterados.`,
    );
  } else if (aplicados) {
    toast.success(`Modelo aplicado em ${aplicados} campo(s) vazio(s). Salve para gravar.`);
  } else if (recusados) {
    toast.message("Campos já preenchidos pelo técnico não foram alterados.");
  } else {
    toast.message("Não há modelo de medidas para os perigos deste setor.");
  }
}

function normalizarMedidasDoSetor(setor: AvaliacaoCampoSetor): AvaliacaoCampoSetor {
  const ajustesP: AjustesPSetor = {};
  for (const [perigo, detalhe] of Object.entries(setor.ajustesP ?? {})) {
    if (!detalhe) continue;
    ajustesP[perigo as Perigo] = {
      ...detalhe,
      medidas: medidasExistentesParaGravar(detalhe.medidas),
    };
  }
  return {
    ...setor,
    ajustesP,
    perigos: setor.perigos.map((p) => ({
      ...p,
      medidas: medidasExistentesParaGravar(p.medidas),
    })),
  };
}

async function persistir(
  edicao: EdicaoCampoInventario,
  setor: AvaliacaoCampoSetor,
): Promise<void> {
  const gravar = normalizarMedidasDoSetor(setor);
  await salvarAvaliacaoCampo(edicao.empresaId, edicao.campanhaId, gravar);
  limparRascunhoSetor(chaveRascunhoCampo(edicao.empresaId, edicao.campanhaId), setor.gesChave);
  edicao.onSalvo({ ...edicao.avaliacoes, [setor.gesChave]: gravar });
}

export function DialogoEditarSetor({
  open,
  gesChave,
  edicao,
  onClose,
  perigosInventario = [],
  aplicarModeloAoAbrir = false,
}: {
  open: boolean;
  gesChave: string;
  edicao: EdicaoCampoInventario;
  onClose: () => void;
  perigosInventario?: string[];
  aplicarModeloAoAbrir?: boolean;
}) {
  const [form, setForm] = useState<AvaliacaoCampoSetor>(avaliacaoVazia(gesChave));
  const [salvando, setSalvando] = useState(false);
  const [status, setStatus] = useState<"salvo" | "erro" | null>(null);
  const [erro, setErro] = useState("");
  const [destaque, setDestaque] = useState<string | null>(null);

  const aplicarModelo = (base: AvaliacaoCampoSetor, avisar: boolean) => {
    const r = aplicarModeloMedidasNoSetor({
      gesChave,
      perigos: perigosInventario.length
        ? perigosInventario
        : base.perigos.map((p) => p.perigo),
      extras: base.perigos,
      ajustesP: base.ajustesP ?? {},
      processo: base.processo,
      exposicaoSetor: base.exposicao,
      salvo: avaliacaoDoGes(edicao.avaliacoes, gesChave),
    });
    const proximo: AvaliacaoCampoSetor = {
      ...base,
      gesChave,
      processo: r.processo,
      exposicao: r.exposicaoSetor,
      ajustesP: r.ajustesP as AjustesPSetor,
      perigos: r.extras,
    };
    if (avisar) avisarModelo(r.aplicados, r.recusados);
    return { proximo, aplicados: r.aplicados };
  };

  useEffect(() => {
    if (!open) return;
    const atual = avaliacaoAtual(edicao, gesChave);
    if (aplicarModeloAoAbrir) {
      const { proximo } = aplicarModelo(atual, true);
      guardarSetor(edicao, proximo);
      setForm(proximo);
    } else {
      setForm(atual);
    }
    setStatus(null);
    setErro("");
    setDestaque(null);
  }, [open, gesChave, edicao.empresaId, edicao.campanhaId, aplicarModeloAoAbrir]);

  const atualizar = (patch: Partial<AvaliacaoCampoSetor>) => {
    setForm((atual) => {
      const proximo = { ...atual, ...patch, gesChave };
      guardarSetor(edicao, proximo);
      return proximo;
    });
    setStatus(null);
  };

  const atualizarPerigo = (i: number, patch: Partial<PerigoCampo>) =>
    atualizar({
      perigos: form.perigos.map((p, idx) => (idx === i ? { ...p, ...patch } : p)),
    });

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

  const salvar = async () => {
    const ruim = form.perigos.findIndex((p) => !perigoCampoValido(p));
    if (ruim >= 0) {
      const id = `fonte-extra-${ruim}`;
      setDestaque(id);
      setStatus("erro");
      setErro("Cada perigo de campo precisa de fonte, P e S entre 1 e 5.");
      requestAnimationFrame(() => {
        const alvo = document.getElementById(id);
        alvo?.scrollIntoView({ behavior: "smooth", block: "center" });
        alvo?.focus();
      });
      return;
    }
    setSalvando(true);
    try {
      await persistir(edicao, { ...form, gesChave });
      setStatus("salvo");
      setErro("");
      toast.success(`Avaliação salva: ${gesChave}`);
      onClose();
    } catch (err) {
      const mensagem = formatarErroSupabase(err);
      setStatus("erro");
      setErro(`Não foi possível salvar a avaliação: ${mensagem}`);
      toast.error(`Não foi possível salvar a avaliação: ${mensagem}`);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Editar setor</DialogTitle>
          <DialogDescription>{gesChave}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Processo, ambiente ou atividade</Label>
            <Textarea
              value={form.processo}
              onChange={(e) => atualizar({ processo: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              Sai no PDF no cabeçalho do setor, junto com o efetivo.
            </p>
          </div>
          <div className="space-y-1">
            <Label>Efetivo total</Label>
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
            <p className="text-xs text-muted-foreground">{AJUDA_EFETIVO_TOTAL}</p>
          </div>
          {form.perigos.map((p, i) => (
            <div key={`${p.perigo}-${i}`} className="rounded-md border p-3 space-y-2">
              <div className="space-y-1">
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
              <div className="space-y-1">
                <Label>Fonte / observação de campo</Label>
                <Textarea
                  id={`fonte-extra-${i}`}
                  value={p.fonte}
                  aria-invalid={destaque === `fonte-extra-${i}`}
                  className={
                    destaque === `fonte-extra-${i}`
                      ? "border-destructive ring-2 ring-destructive/40"
                      : undefined
                  }
                  onChange={(e) => atualizarPerigo(i, { fonte: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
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
              </div>
              <div className="space-y-1">
                <Label>Medidas existentes</Label>
                <Textarea
                  placeholder={PLACEHOLDER_MEDIDAS_EXISTENTES}
                  value={p.medidas}
                  onChange={(e) => atualizarPerigo(i, { medidas: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">{AJUDA_MEDIDAS_EXISTENTES}</p>
              </div>
              <div className="space-y-1">
                <Label>Exposição</Label>
                <Input
                  placeholder={PLACEHOLDER_EXPOSICAO}
                  value={p.exposicao}
                  onChange={(e) => atualizarPerigo(i, { exposicao: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">{AJUDA_EXPOSICAO}</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  atualizar({ perigos: form.perigos.filter((_, idx) => idx !== i) })
                }
              >
                Remover
              </Button>
            </div>
          ))}
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-col">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={adicionar}>
              + Adicionar perigo de campo
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const { proximo } = aplicarModelo(form, true);
                atualizar({ ajustesP: proximo.ajustesP, perigos: proximo.perigos });
              }}
            >
              Aplicar modelo do setor
            </Button>
            <Button type="button" onClick={salvar} disabled={salvando}>
              {salvando ? "Salvando…" : "Salvar avaliação"}
            </Button>
            {status === "salvo" && <span className="text-sm text-emerald-700">Avaliação salva.</span>}
            {status === "erro" && <span className="text-sm text-destructive">{erro}</span>}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DialogoEditarPerigo({
  open,
  gesChave,
  perigo,
  edicao,
  onClose,
}: {
  open: boolean;
  gesChave: string;
  perigo: PerigoInventario | null;
  edicao: EdicaoCampoInventario;
  onClose: () => void;
}) {
  const [form, setForm] = useState<AvaliacaoCampoSetor>(avaliacaoVazia(gesChave));
  const [detalhe, setDetalhe] = useState<AjustePCampo>(detalhePerigoVazio());
  const [extra, setExtra] = useState<PerigoCampo | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [status, setStatus] = useState<"salvo" | "erro" | null>(null);
  const [erro, setErro] = useState("");
  const [destaque, setDestaque] = useState(false);

  const pQuestionario = perigo?.pQuestionario ?? perigo?.p ?? 3;
  const s = perigo?.s ?? 4;

  useEffect(() => {
    if (!open || !perigo) return;
    const atual = avaliacaoAtual(edicao, gesChave);
    setForm(atual);
    if (perigo.origemCampo) {
      const encontrado =
        atual.perigos.find((p) => p.perigo === perigo.perigo) ?? null;
      setExtra(encontrado);
      setDetalhe(detalhePerigoVazio());
    } else {
      setExtra(null);
      const salvo = atual.ajustesP?.[perigo.perigo as Perigo];
      setDetalhe({
        p: salvo?.p,
        justificativa: salvo?.justificativa ?? "",
        medidas: salvo?.medidas ?? "",
        exposicao: salvo?.exposicao ?? "",
      });
    }
    setStatus(null);
    setErro("");
    setDestaque(false);
  }, [open, gesChave, perigo, edicao.empresaId, edicao.campanhaId]);

  const rascunhar = (proximoSetor: AvaliacaoCampoSetor) => {
    setForm(proximoSetor);
    guardarSetor(edicao, proximoSetor);
    setStatus(null);
  };

  const atualizarDetalhe = (patch: Partial<AjustePCampo>) => {
    if (!perigo) return;
    const proximo = { ...detalhe, ...patch };
    setDetalhe(proximo);
    rascunhar({
      ...form,
      gesChave,
      ajustesP: { ...form.ajustesP, [perigo.perigo]: proximo },
    });
  };

  const atualizarExtra = (patch: Partial<PerigoCampo>) => {
    if (!extra) return;
    const proximo = { ...extra, ...patch };
    setExtra(proximo);
    rascunhar({
      ...form,
      gesChave,
      perigos: form.perigos.map((p) => (p.perigo === extra.perigo ? proximo : p)),
    });
  };

  const salvar = async () => {
    if (!perigo) return;
    if (perigo.origemCampo) {
      if (!extra || !perigoCampoValido(extra)) {
        setDestaque(true);
        setStatus("erro");
        setErro("Cada perigo de campo precisa de fonte, P e S entre 1 e 5.");
        requestAnimationFrame(() => document.getElementById("fonte-perigo")?.focus());
        return;
      }
    } else {
      const pCampo = detalhe.p ?? pQuestionario;
      const mudou = pCampo !== pQuestionario;
      if (mudou && detalhe.justificativa.trim().length < MIN_JUSTIFICATIVA) {
        setDestaque(true);
        setStatus("erro");
        setErro(`Escreva ao menos ${MIN_JUSTIFICATIVA} caracteres.`);
        requestAnimationFrame(() => {
          const alvo = document.getElementById("just-perigo");
          alvo?.scrollIntoView({ behavior: "smooth", block: "center" });
          alvo?.focus();
        });
        return;
      }
    }
    const ajustesP = { ...form.ajustesP };
    if (!perigo.origemCampo) {
      const pCampo = detalhe.p ?? pQuestionario;
      const mudou = pCampo !== pQuestionario;
      const gravar: AjustePCampo = {
        justificativa: mudou ? detalhe.justificativa.trim() : "",
        medidas: (detalhe.medidas ?? "").trim(),
        exposicao: (detalhe.exposicao ?? "").trim(),
      };
      if (mudou) gravar.p = pCampo;
      if (gravar.p || gravar.justificativa || gravar.medidas || gravar.exposicao) {
        ajustesP[perigo.perigo as Perigo] = gravar;
      } else {
        delete ajustesP[perigo.perigo as Perigo];
      }
    }
    setSalvando(true);
    try {
      await persistir(edicao, { ...form, gesChave, ajustesP });
      setStatus("salvo");
      setErro("");
      toast.success(`Avaliação salva: ${perigo.perigo}`);
      onClose();
    } catch (err) {
      const mensagem = formatarErroSupabase(err);
      setStatus("erro");
      setErro(`Não foi possível salvar a avaliação: ${mensagem}`);
      toast.error(`Não foi possível salvar a avaliação: ${mensagem}`);
    } finally {
      setSalvando(false);
    }
  };

  if (!perigo) return null;
  const pCampo = extra?.p ?? detalhe.p ?? pQuestionario;
  const mudou = !perigo.origemCampo && pCampo !== pQuestionario;
  const r = pCampo * s;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Editar perigo</DialogTitle>
          <DialogDescription>
            {gesChave} · {perigo.perigo}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {perigo.origemCampo && extra && (
            <div className="space-y-1">
              <Label htmlFor="fonte-perigo">Fonte / observação de campo</Label>
              <Textarea
                id="fonte-perigo"
                value={extra.fonte}
                aria-invalid={destaque}
                className={destaque ? "border-destructive ring-2 ring-destructive/40" : undefined}
                onChange={(e) => atualizarExtra({ fonte: e.target.value })}
              />
            </div>
          )}
          <div className="space-y-1">
            <Label>Medidas existentes</Label>
            <Textarea
              placeholder={PLACEHOLDER_MEDIDAS_EXISTENTES}
              value={extra ? extra.medidas : (detalhe.medidas ?? "")}
              onChange={(e) =>
                extra
                  ? atualizarExtra({ medidas: e.target.value })
                  : atualizarDetalhe({ medidas: e.target.value })
              }
            />
            <p className="text-xs text-muted-foreground">{AJUDA_MEDIDAS_EXISTENTES}</p>
          </div>
          <div className="space-y-1">
            <Label>Exposição</Label>
            <Input
              placeholder={PLACEHOLDER_EXPOSICAO}
              value={extra ? extra.exposicao : (detalhe.exposicao ?? "")}
              onChange={(e) =>
                extra
                  ? atualizarExtra({ exposicao: e.target.value })
                  : atualizarDetalhe({ exposicao: e.target.value })
              }
            />
            <p className="text-xs text-muted-foreground">{AJUDA_EXPOSICAO}</p>
          </div>
          <div className="max-w-xs space-y-1">
            <Label>P em campo</Label>
            <Select
              value={String(pCampo)}
              onValueChange={(v) => {
                const n = Number(v);
                if (extra) atualizarExtra({ p: n });
                else atualizarDetalhe({ p: n === pQuestionario ? undefined : n });
              }}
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
            <p className="text-xs text-muted-foreground">
              Questionário: P{pQuestionario} · campo: {pCampo} × {s} = {r} · {nivelDoRisco(r)}
            </p>
          </div>
          {extra && (
            <div className="max-w-xs space-y-1">
              <Label>S</Label>
              <Input
                type="number"
                min={1}
                max={5}
                value={extra.s}
                onChange={(e) => atualizarExtra({ s: Number(e.target.value) })}
              />
            </div>
          )}
          {mudou && (
            <div className="space-y-1">
              <Label htmlFor="just-perigo">Justificativa do ajuste (obrigatória)</Label>
              <Textarea
                id="just-perigo"
                rows={3}
                aria-invalid={destaque}
                className={
                  destaque
                    ? "border-destructive ring-2 ring-destructive/40"
                    : undefined
                }
                placeholder="O que a visita a campo mostrou (atividade, controles existentes, pessoas ouvidas)"
                value={detalhe.justificativa}
                onChange={(e) => atualizarDetalhe({ justificativa: e.target.value })}
              />
              {detalhe.justificativa.trim().length < MIN_JUSTIFICATIVA && (
                <p className="text-xs text-destructive">
                  Escreva ao menos {MIN_JUSTIFICATIVA} caracteres.
                </p>
              )}
            </div>
          )}
        </div>
        <DialogFooter className="flex-col items-stretch gap-2 sm:flex-col">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const nome = extra?.perigo ?? perigo.perigo;
                const atual = extra ? extra.medidas : (detalhe.medidas ?? "");
                const salva = avaliacaoDoGes(edicao.avaliacoes, gesChave);
                const salvo = extra
                  ? salva?.perigos.find((p) => p.perigo === extra.perigo)?.medidas
                  : salva?.ajustesP?.[nome as Perigo]?.medidas;
                const r = aplicarModeloMedidasExistentes({
                  perigo: nome,
                  atual,
                  salvo,
                  gesChave,
                });
                const expAtual = extra ? extra.exposicao : (detalhe.exposicao ?? "");
                const expSalvo = extra
                  ? salva?.perigos.find((p) => p.perigo === extra.perigo)?.exposicao
                  : salva?.ajustesP?.[nome as Perigo]?.exposicao;
                const expModelo = modeloDoGes(gesChave).exposicao;
                const aplicaExp =
                  campoMedidasVazio(expAtual) && campoMedidasVazio(expSalvo);
                if (r.aplicou || aplicaExp) {
                  extra
                    ? atualizarExtra({
                        ...(r.aplicou ? { medidas: r.texto } : {}),
                        ...(aplicaExp ? { exposicao: expModelo } : {}),
                      })
                    : atualizarDetalhe({
                        ...(r.aplicou ? { medidas: r.texto } : {}),
                        ...(aplicaExp ? { exposicao: expModelo } : {}),
                      });
                }
                avisarModelo(
                  (r.aplicou ? 1 : 0) + (aplicaExp ? 1 : 0),
                  r.recusou ? 1 : 0,
                );
              }}
            >
              Aplicar modelo do setor
            </Button>
            <Button type="button" onClick={salvar} disabled={salvando}>
              {salvando ? "Salvando…" : "Salvar avaliação"}
            </Button>
            {status === "salvo" && <span className="text-sm text-emerald-700">Avaliação salva.</span>}
            {status === "erro" && <span className="text-sm text-destructive">{erro}</span>}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
