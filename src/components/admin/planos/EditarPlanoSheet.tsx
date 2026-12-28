import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { History, Link2, Loader2, Lock, Tag, Unlink } from "lucide-react";
import { toast } from "sonner";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { StripeStatusBadge } from "./StripeStatusBadge";
import { ROTULO_CAMPO } from "./rotulos";
import {
  desvincularPrecoPlano,
  getAuditoriaPlanos,
  salvarPlano,
  vincularPriceIdPlano,
} from "@/lib/planos-admin.functions";
import {
  diferencas,
  edicaoPlanoSchema,
  formatarReais,
  type AuditoriaPlano,
  type EdicaoPlano,
  type PlanoCentral,
} from "@/lib/stripe/planos-admin";

type Form = {
  nome: string;
  tipo: string;
  preco: string;
  empresas: string;
  avaliacoes: string;
  ativo: boolean;
  destaque: boolean;
  descricao: string;
  recursos: string;
};

const doPlano = (p: PlanoCentral): Form => ({
  nome: p.nome,
  tipo: p.tipo,
  preco: p.preco_mensal.toFixed(2),
  empresas: String(p.max_empresas),
  avaliacoes: String(p.max_avaliacoes),
  ativo: p.ativo,
  destaque: p.destaque,
  descricao: p.descricao ?? "",
  recursos: p.recursos.join("\n"),
});

const numero = (s: string) => (s.trim() === "" ? NaN : Number(s.replace(",", ".")));

function paraEdicao(f: Form, precoTravado: boolean): EdicaoPlano {
  const e: Record<string, unknown> = {
    nome: f.nome,
    tipo: f.tipo === "" ? null : f.tipo,
    max_empresas: numero(f.empresas),
    max_avaliacoes: numero(f.avaliacoes),
    ativo: f.ativo,
    destaque: f.destaque,
    descricao: f.descricao.trim() === "" ? null : f.descricao,
    recursos: f.recursos
      .split("\n")
      .map((r) => r.trim())
      .filter(Boolean),
  };
  if (!precoTravado) e.preco_mensal = numero(f.preco);
  return e as EdicaoPlano;
}

export function EditarPlanoSheet({
  plano,
  modo,
  stripeConfigurado,
  open,
  onOpenChange,
  onSalvo,
  onAlterarPreco,
}: {
  plano: PlanoCentral | null;
  modo: string;
  stripeConfigurado: boolean;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSalvo: () => void;
  onAlterarPreco: (p: PlanoCentral) => void;
}) {
  const salvar = useServerFn(salvarPlano);
  const vincular = useServerFn(vincularPriceIdPlano);
  const desvincular = useServerFn(desvincularPrecoPlano);
  const auditoriaFn = useServerFn(getAuditoriaPlanos);

  const [form, setForm] = useState<Form | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [priceId, setPriceId] = useState("");
  const [usarValorStripe, setUsarValorStripe] = useState(false);
  const [vinculando, setVinculando] = useState(false);
  const [confirmarDesvincular, setConfirmarDesvincular] = useState(false);
  const [historico, setHistorico] = useState<AuditoriaPlano[] | null>(null);
  const [erroHistorico, setErroHistorico] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !plano) return;
    setForm(doPlano(plano));
    setErro(null);
    setPriceId("");
    setUsarValorStripe(false);
    setHistorico(null);
    setErroHistorico(null);
    auditoriaFn({ data: { planId: plano.id } })
      .then((r) => {
        if (Array.isArray(r)) setHistorico(r);
        else setErroHistorico("Histórico indisponível.");
      })
      .catch((e) => setErroHistorico(e instanceof Error ? e.message : String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, plano?.id]);

  const precoTravado = !!plano?.preco;
  const tipoTravado = !!plano && plano.uso.perfis + plano.uso.assinaturas > 0;

  const { alteracoes, problemas } = useMemo(() => {
    if (!form || !plano) return { alteracoes: [], problemas: [] as string[] };
    const edicao = paraEdicao(form, precoTravado);
    const v = edicaoPlanoSchema.safeParse(edicao);
    const problemasLocais = v.success ? [] : v.error.issues.map((i) => i.message);
    if (Number.isNaN(edicao.max_empresas)) problemasLocais.push("Informe o limite de empresas.");
    if (Number.isNaN(edicao.max_avaliacoes))
      problemasLocais.push("Informe o limite de avaliações.");
    return {
      alteracoes: v.success ? diferencas(plano, v.data) : [],
      problemas: [...new Set(problemasLocais)],
    };
  }, [form, plano, precoTravado]);

  if (!plano || !form) return null;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });

  const enviar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      const patch = Object.fromEntries(alteracoes.map((a) => [a.campo, a.depois]));
      const r = await salvar({ data: { planId: plano.id, dados: patch } });
      if (!r || typeof r !== "object") throw new Error(String(r || "Resposta inesperada."));
      toast.success(
        `Plano salvo: ${r.alteracoes.map((c: string) => ROTULO_CAMPO[c] ?? c).join(", ")}.`,
      );
      onOpenChange(false);
      onSalvo();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setSalvando(false);
    }
  };

  const enviarVinculo = async () => {
    setVinculando(true);
    setErro(null);
    try {
      const r = await vincular({
        data: { planId: plano.id, priceId, usarValorDoStripe: usarValorStripe },
      });
      if (!r || typeof r !== "object") throw new Error(String(r || "Resposta inesperada."));
      toast.success(
        `Price ${r.priceId} vinculado (${formatarReais(r.valorCentavos)}/mês)${r.precoExibidoAtualizado ? "; preço exibido atualizado para o valor do Stripe" : ""}.`,
      );
      onOpenChange(false);
      onSalvo();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setVinculando(false);
    }
  };

  const ocupado = salvando || vinculando;

  return (
    <Sheet open={open} onOpenChange={(v) => !ocupado && onOpenChange(v)}>
      <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Editar plano</SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-2">
            {plano.nome} <StripeStatusBadge status={plano.statusStripe} />
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-7 text-sm">
          {/* Dados ---------------------------------------------------------- */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Dados do plano
            </h3>
            <div className="space-y-1.5">
              <Label htmlFor="pl-nome">Nome</Label>
              <Input
                id="pl-nome"
                value={form.nome}
                maxLength={80}
                onChange={(e) => set("nome", e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Tipo</Label>
                <Select
                  value={form.tipo === "" ? "catalogo" : form.tipo}
                  onValueChange={(v) => set("tipo", v === "catalogo" ? "" : v)}
                  disabled={tipoTravado}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="catalogo">Catálogo (qualquer conta)</SelectItem>
                    <SelectItem value="consultor">Consultor</SelectItem>
                    <SelectItem value="empresa_direta">Empresa direta</SelectItem>
                  </SelectContent>
                </Select>
                {tipoTravado && (
                  <p className="text-[11px] text-muted-foreground">
                    Travado: {plano.uso.perfis} conta(s) e {plano.uso.assinaturas} assinatura(s)
                    usam este plano.
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Periodicidade</Label>
                <div className="flex h-10 items-center gap-2 rounded-md border bg-muted/40 px-3 text-muted-foreground">
                  <Lock className="h-3.5 w-3.5" /> Mensal
                </div>
                <p className="text-[11px] text-muted-foreground">
                  O sistema só cobra planos mensais (preco_mensal).
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-3 rounded-lg border p-3">
              <label className="flex items-center justify-between gap-3">
                <span>
                  <span className="font-medium">Ativo</span>
                  <span className="block text-xs text-muted-foreground">
                    Inativo some da tela de assinatura; assinaturas existentes continuam.
                  </span>
                </span>
                <Switch checked={form.ativo} onCheckedChange={(v) => set("ativo", v)} />
              </label>
              <label className="flex items-center justify-between gap-3">
                <span>
                  <span className="font-medium">Destaque "Mais popular"</span>
                  <span className="block text-xs text-muted-foreground">
                    Um só em todo o catálogo; marcar este desmarca o anterior.
                  </span>
                </span>
                <Switch checked={form.destaque} onCheckedChange={(v) => set("destaque", v)} />
              </label>
            </div>
          </section>

          {/* Preço ---------------------------------------------------------- */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Preço
            </h3>
            {precoTravado ? (
              <div className="rounded-lg border p-3 space-y-2">
                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <div className="text-lg font-semibold">
                      {formatarReais(plano.preco!.valor_centavos)}
                      <span className="text-sm font-normal text-muted-foreground">/mês</span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Valor cobrado pelo Stripe — o preço exibido acompanha este valor.
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!stripeConfigurado || ocupado}
                    onClick={() => onAlterarPreco(plano)}
                  >
                    <Tag className="h-3.5 w-3.5 mr-1.5" /> Alterar preço no Stripe
                  </Button>
                </div>
                {!stripeConfigurado && (
                  <p className="text-[11px] text-amber-700">
                    Para alterar, o servidor precisa da chave de teste do Stripe.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="pl-preco">Preço mensal (R$)</Label>
                <Input
                  id="pl-preco"
                  inputMode="decimal"
                  value={form.preco}
                  onChange={(e) => set("preco", e.target.value)}
                />
                <p className="text-[11px] text-muted-foreground">
                  Sem Price no Stripe, este valor é só exibição e o plano não pode ser assinado.
                  Para cobrar, crie o preço no Stripe ou vincule um Price abaixo.
                </p>
              </div>
            )}
          </section>

          {/* Limites -------------------------------------------------------- */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Limites
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pl-emp">Empresas</Label>
                <Input
                  id="pl-emp"
                  type="number"
                  min={1}
                  step={1}
                  value={form.empresas}
                  onChange={(e) => set("empresas", e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pl-aval">Avaliações</Label>
                <Input
                  id="pl-aval"
                  type="number"
                  min={1}
                  step={1}
                  value={form.avaliacoes}
                  onChange={(e) => set("avaliacoes", e.target.value)}
                />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Gravados em plans.max_empresas e plans.max_avaliacoes. A aplicação obrigatória destes
              limites pelo servidor (bloquear acima do limite) é da Fase 3.
            </p>
          </section>

          {/* Vitrine -------------------------------------------------------- */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Vitrine (tela de assinatura)
            </h3>
            <div className="space-y-1.5">
              <Label htmlFor="pl-desc">Descrição</Label>
              <Textarea
                id="pl-desc"
                rows={2}
                maxLength={500}
                value={form.descricao}
                onChange={(e) => set("descricao", e.target.value)}
                placeholder="Opcional"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pl-rec">Recursos do plano (um por linha, até 12)</Label>
              <Textarea
                id="pl-rec"
                rows={4}
                value={form.recursos}
                onChange={(e) => set("recursos", e.target.value)}
                placeholder={"Relatório AEP completo\nCanal de denúncias"}
              />
              <p className="text-[11px] text-muted-foreground">
                Vazio: a tela mostra os recursos padrão. O limite de avaliações aparece sempre.
              </p>
            </div>
          </section>

          {/* Stripe --------------------------------------------------------- */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Stripe ({modo === "test" ? "modo teste" : "modo live"})
            </h3>
            <div className="rounded-lg border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <StripeStatusBadge status={plano.statusStripe} />
                {plano.preco && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    disabled={ocupado}
                    onClick={() => setConfirmarDesvincular(true)}
                  >
                    <Unlink className="h-3.5 w-3.5 mr-1.5" /> Desvincular
                  </Button>
                )}
              </div>
              <dl className="grid grid-cols-[110px_1fr] gap-y-1 text-xs">
                <dt className="text-muted-foreground">Price ID</dt>
                <dd className="font-mono break-all">{plano.preco?.stripe_price_id ?? "—"}</dd>
                <dt className="text-muted-foreground">Product ID</dt>
                <dd className="font-mono break-all">{plano.preco?.stripe_product_id ?? "—"}</dd>
                <dt className="text-muted-foreground">Valor no Stripe</dt>
                <dd>{plano.preco ? `${formatarReais(plano.preco.valor_centavos)}/mês` : "—"}</dd>
              </dl>
              {plano.alertas.map((a) => (
                <p key={a} className="text-xs text-amber-800">
                  ⚠️ {a}
                </p>
              ))}
              <p className="text-[11px] text-muted-foreground">
                O Product ID vem do próprio Price no Stripe e não é digitado.
              </p>
            </div>

            {!plano.preco && (
              <Button
                variant="outline"
                className="w-full"
                disabled={!stripeConfigurado || ocupado}
                onClick={() => onAlterarPreco(plano)}
              >
                <Tag className="h-4 w-4 mr-2" /> Criar preço no Stripe
              </Button>
            )}

            <div className="rounded-lg border border-dashed p-3 space-y-2">
              <Label htmlFor="pl-price">Vincular um Price já existente no Stripe</Label>
              <div className="flex gap-2">
                <Input
                  id="pl-price"
                  placeholder="price_..."
                  className="font-mono text-xs"
                  value={priceId}
                  onChange={(e) => setPriceId(e.target.value)}
                  disabled={!stripeConfigurado || ocupado}
                />
                <Button
                  onClick={enviarVinculo}
                  disabled={!stripeConfigurado || ocupado || !priceId.trim()}
                >
                  {vinculando ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Link2 className="h-4 w-4" />
                  )}
                  <span className="ml-1.5">Vincular</span>
                </Button>
              </div>
              <label className="flex items-start gap-2 text-xs">
                <Checkbox
                  checked={usarValorStripe}
                  onCheckedChange={(v) => setUsarValorStripe(v === true)}
                  disabled={!stripeConfigurado || ocupado}
                />
                <span>
                  Se o valor do Price for diferente, usar o valor do Stripe como preço exibido.
                </span>
              </label>
              <p className="text-[11px] text-muted-foreground">
                O servidor consulta o Price no Stripe antes de gravar: precisa existir, estar ativo,
                ser mensal, em BRL e do mesmo modo (teste). O Price anterior fica no histórico.
              </p>
              {!stripeConfigurado && (
                <p className="text-[11px] text-amber-700">
                  Indisponível: o servidor ainda não tem a chave de teste do Stripe.
                </p>
              )}
            </div>
          </section>

          {/* Histórico ------------------------------------------------------ */}
          <section className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <History className="h-3.5 w-3.5" /> Histórico deste plano
            </h3>
            {erroHistorico ? (
              <p className="text-xs text-muted-foreground">{erroHistorico}</p>
            ) : historico === null ? (
              <p className="text-xs text-muted-foreground">Carregando…</p>
            ) : historico.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nenhuma alteração registrada.</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {historico.slice(0, 15).map((h) => (
                  <li key={h.id} className="rounded border bg-muted/30 px-2 py-1.5">
                    <div className="flex justify-between gap-2 text-muted-foreground">
                      <span>{h.usuario_email ?? "sistema"}</span>
                      <span>{new Date(h.criado_em).toLocaleString("pt-BR")}</span>
                    </div>
                    <div>
                      <strong>{ROTULO_CAMPO[h.campo] ?? h.campo}</strong>:{" "}
                      <span className="line-through text-muted-foreground">
                        {h.valor_anterior ?? "—"}
                      </span>{" "}
                      → {h.valor_novo ?? "—"}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <SheetFooter className="mt-8 flex-col gap-3 sm:flex-col border-t pt-4">
          {problemas.length > 0 && (
            <ul className="text-xs text-destructive list-disc pl-5">
              {problemas.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {alteracoes.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Será alterado: {alteracoes.map((a) => ROTULO_CAMPO[a.campo] ?? a.campo).join(", ")}.
            </p>
          )}
          {erro && (
            <p className="rounded-md border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">
              {erro}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={ocupado}>
              Cancelar
            </Button>
            <Button
              onClick={enviar}
              disabled={ocupado || problemas.length > 0 || alteracoes.length === 0}
            >
              {salvando && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Salvar alterações
            </Button>
          </div>
        </SheetFooter>

        <ConfirmDialog
          open={confirmarDesvincular}
          onOpenChange={setConfirmarDesvincular}
          title="Desvincular o Price deste plano?"
          description="O plano deixa de poder ser assinado até receber outro Price. O Price não é apagado no Stripe, fica no histórico, e as assinaturas existentes continuam cobrando normalmente."
          confirmLabel="Desvincular"
          cancelLabel="Manter"
          destructive
          onConfirm={async () => {
            try {
              const r = await desvincular({ data: { planId: plano.id } });
              if (!r || typeof r !== "object") throw new Error(String(r || "Resposta inesperada."));
              toast.success("Price desvinculado. O plano está sem Stripe configurado.");
              onOpenChange(false);
              onSalvo();
            } catch (e) {
              toast.error(e instanceof Error ? e.message : String(e));
            }
          }}
        />
      </SheetContent>
    </Sheet>
  );
}
