import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Check, Sparkles, CreditCard, ExternalLink, Zap, Crown, Loader2 } from "lucide-react";
import {
  listAvailablePlans,
  createCheckoutSession,
  createBillingPortal,
  cancelSubscription,
  resumeSubscription,
  changeSubscriptionPlan,
} from "@/lib/billing.functions";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { UsoDoPlano } from "@/components/admin/UsoDoPlano";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/assinar")({
  head: () => ({
    meta: [{ title: "Assinar Plano | PSICOSAFETY" }, { name: "robots", content: "noindex" }],
  }),
  component: AssinarPage,
});

function AssinarPage() {
  const navigate = useNavigate();
  const fetchPlans = useServerFn(listAvailablePlans);
  const checkout = useServerFn(createCheckoutSession);
  const portal = useServerFn(createBillingPortal);
  const cancelFn = useServerFn(cancelSubscription);
  const resumeFn = useServerFn(resumeSubscription);
  const trocarFn = useServerFn(changeSubscriptionPlan);
  const [data, setData] = useState<RespostaPlanos | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [trocaPara, setTrocaPara] = useState<{ id: string; nome: string } | null>(null);

  const [erro, setErro] = useState<string | null>(null);

  const reloadAll = async () => {
    const p = await fetchPlans();
    // Quando o middleware recusa (sessão expirada, servidor sem configuração),
    // a função não lança: devolve o texto do erro. Sem esta checagem a tela
    // lia `data.plans.length` de uma string e caía inteira.
    if (!respostaDePlanos(p)) throw new Error(mensagemDeErro(p));
    setData(p);
    setErro(null);
  };

  const carregar = () =>
    reloadAll().catch((e) => setErro(e instanceof Error ? e.message : String(e)));

  useEffect(() => {
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Após retornar do Stripe (?checkout=success), faz polling até o webhook
  // gravar a assinatura. A situação vem do banco (gravada pelo webhook), nunca
  // do parâmetro da URL. FASE 2: confirmar o pagamento não libera acesso.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("checkout") !== "success") return;
    setConfirming(true);
    let cancelled = false;
    (async () => {
      // Pix pode levar alguns minutos para o banco confirmar: espera até 10 min.
      for (let i = 0; i < 200 && !cancelled; i++) {
        try {
          const fresh = await fetchPlans();
          if (!respostaDePlanos(fresh)) throw new Error(mensagemDeErro(fresh));
          setData(fresh);
          const sit = fresh.cobranca.situacao;
          if (sit === "ativa" || sit === "pagamento_recusado") {
            if (sit === "ativa") {
              toast.success("Pagamento confirmado! Sua conta está liberada.");
              // Recarrega o painel inteiro para todas as telas verem o acesso liberado.
              setTimeout(() => {
                window.location.href = "/admin?liberado=1";
              }, 1500);
              return;
            }
            toast.error("O pagamento foi recusado pelo Stripe.");
            url.searchParams.delete("checkout");
            url.searchParams.delete("session_id");
            window.history.replaceState({}, "", url.pathname + (url.search || ""));
            setConfirming(false);
            return;
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 3000));
      }
      if (!cancelled) {
        setConfirming(false);
        toast.message("Aguardando a confirmação do Stripe. Atualize a página em instantes.");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Se o usuário escolheu um plano na landing antes do login, dispara o checkout automaticamente
  useEffect(() => {
    if (!data || data.plans.length === 0) return;
    let pending: string | null = null;
    try {
      pending = sessionStorage.getItem("pendingPlan");
    } catch {}
    if (!pending) return;
    const norm = (s: string) =>
      s
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
    const target = norm(pending);
    const match = data.plans.find(
      (p) => target.includes(norm(p.nome)) || norm(p.nome).includes(target),
    );
    try {
      sessionStorage.removeItem("pendingPlan");
    } catch {}
    // Só abre checkout automático para quem ainda não tem assinatura.
    if (match && match.disponivel && data.podeAssinar && !data.cobranca.temAssinatura) {
      toast.message(`Abrindo checkout do plano ${match.nome}…`);
      assinar(match.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const assinar = async (planId: string) => {
    setBusy(planId);
    try {
      const { url } = await checkout({ data: { planId } });
      window.location.href = url;
    } catch (e: any) {
      toast.error(e.message);
      setBusy(null);
    }
  };

  const trocar = async (planId: string) => {
    setBusy(planId);
    try {
      const r = await trocarFn({ data: { planId } });
      toast.success(
        r.tipo === "upgrade"
          ? "Upgrade solicitado ao Stripe. A diferença proporcional é cobrada agora."
          : "Downgrade solicitado ao Stripe. O crédito proporcional entra na próxima fatura.",
      );
      // O banco é atualizado pelo webhook; recarrega em seguida.
      setTimeout(() => carregar(), 2500);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };

  const abrirPortal = async () => {
    setBusy("portal");
    try {
      const { url } = await portal();
      window.location.href = url;
    } catch (e: any) {
      toast.error(e.message);
      setBusy(null);
    }
  };

  if (erro && !data)
    return (
      <div className="p-8 max-w-md space-y-3">
        <h1 className="text-lg font-semibold">Não foi possível carregar os planos</h1>
        <p className="text-sm text-muted-foreground">
          Se a sua sessão expirou, entre de novo. Se o problema continuar, fale com o suporte.
        </p>
        <p className="text-xs text-muted-foreground font-mono break-words">{erro}</p>
        <div className="flex gap-2">
          <Button onClick={carregar}>Tentar novamente</Button>
          <Button variant="outline" onClick={() => navigate({ to: "/login" })}>
            Entrar de novo
          </Button>
        </div>
      </div>
    );

  if (!data) return <div className="p-8 text-muted-foreground">Carregando planos…</div>;

  const cob = data.cobranca;
  const ativa = cob.situacao === "ativa";
  const currentPlan = cob.temAssinatura ? data.plans.find((p) => p.id === cob.planId) : null;
  const avisoSituacao: Record<string, string> = {
    pagamento_pendente: "Pagamento pendente: aguardando confirmação do Stripe.",
    pagamento_recusado: "O pagamento foi recusado. Atualize a forma de pagamento.",
    inadimplente: "Há uma fatura em aberto. Atualize a forma de pagamento.",
    vencida: "O período pago terminou e a renovação não foi confirmada.",
    pausada: "Assinatura pausada.",
  };

  return (
    <div className="max-w-5xl mx-auto">
      {cob.modo === "test" && (
        <div className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-2 text-xs text-sky-900">
          Stripe em <strong>modo teste</strong>: nenhuma cobrança real é feita. Use os cartões de
          teste do Stripe.
        </div>
      )}
      {!cob.stripeConfigurado && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          Pagamentos ainda não configurados neste ambiente.
        </div>
      )}
      {cob.temAssinatura && avisoSituacao[cob.situacao] && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          {avisoSituacao[cob.situacao]}
        </div>
      )}
      {confirming && (
        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex items-center gap-3">
          <span className="h-4 w-4 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
          <span>
            Confirmando seu pagamento… No Pix a confirmação do banco pode levar alguns minutos. Não
            feche esta página: assim que confirmar, você entra no painel com a conta liberada.
          </span>
        </div>
      )}

      <UsoDoPlano />

      {currentPlan && (
        <div className="mb-6 rounded-xl border bg-gradient-to-r from-primary/10 to-primary/5 p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-full bg-primary text-primary-foreground">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs uppercase tracking-wider text-muted-foreground">
                Seu plano atual
              </div>
              <div className="font-semibold text-lg leading-tight">{currentPlan.nome}</div>
              <div className="text-sm text-muted-foreground">
                R${" "}
                {Number(currentPlan.preco_mensal).toLocaleString("pt-BR", {
                  minimumFractionDigits: 2,
                })}
                /mês · {currentPlan.max_avaliacoes} avaliações
              </div>
              {cob.cancelamentoAgendado && (
                <div className="mt-1 text-xs text-amber-700">
                  Cancelamento agendado
                  {cob.periodoTerminaEm
                    ? ` para ${new Date(cob.periodoTerminaEm).toLocaleDateString("pt-BR")}`
                    : ""}
                  .
                </div>
              )}
            </div>
          </div>
          {cob.temAssinatura && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={abrirPortal} disabled={busy === "portal"}>
                <CreditCard className="h-4 w-4 mr-2" /> Gerenciar{" "}
                <ExternalLink className="h-3 w-3 ml-2" />
              </Button>
              {cob.cancelamentoAgendado ? (
                <Button
                  variant="outline"
                  disabled={busy === "resume"}
                  onClick={async () => {
                    setBusy("resume");
                    try {
                      await resumeFn();
                      await reloadAll();
                      toast.success("Assinatura retomada.");
                    } catch (e: any) {
                      toast.error(e.message);
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  Retomar assinatura
                </Button>
              ) : (
                <Button
                  variant="destructive"
                  disabled={busy === "cancel"}
                  onClick={() => setConfirmCancel(true)}
                >
                  Cancelar assinatura
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancelar assinatura?"
        description="A assinatura continua até o fim do período já pago e não será renovada. Você pode retomar a qualquer momento antes do vencimento."
        confirmLabel="Sim, cancelar"
        cancelLabel="Manter assinatura"
        destructive
        onConfirm={async () => {
          setBusy("cancel");
          try {
            const r = await cancelFn();
            await reloadAll();
            toast.success(
              r.cancelAt
                ? `Cancelamento agendado para ${new Date(r.cancelAt * 1000).toLocaleDateString("pt-BR")}.`
                : "Cancelamento agendado para o fim do período.",
            );
          } catch (e: any) {
            toast.error(e.message);
          } finally {
            setBusy(null);
          }
        }}
      />

      <ConfirmDialog
        open={!!trocaPara}
        onOpenChange={(o) => !o && setTrocaPara(null)}
        title={`Trocar para ${trocaPara?.nome ?? ""}?`}
        description="A troca altera a sua assinatura atual (não cria outra). No upgrade, a diferença proporcional é cobrada na hora; no downgrade, o crédito proporcional entra na próxima fatura."
        confirmLabel="Confirmar troca"
        cancelLabel="Voltar"
        onConfirm={async () => {
          if (trocaPara) await trocar(trocaPara.id);
          setTrocaPara(null);
        }}
      />

      <div className="text-center mb-10 animate-fade-in">
        <Badge
          variant="outline"
          className="mb-4 gap-1.5 border-primary/30 bg-primary/5 text-primary"
        >
          <Sparkles className="h-3 w-3" /> Planos PSICOSAFETY
        </Badge>
        <h1 className="text-4xl md:text-4xl font-bold tracking-tight">
          {currentPlan ? "Escolha um novo " : "Escolha o "}
          <span className="text-shimmer">plano ideal</span>
        </h1>
        <p className="text-muted-foreground mt-3 max-w-xl mx-auto text-base">
          {cob.temAssinatura
            ? "Você já tem uma assinatura. Troque de plano quando precisar ou gerencie sua assinatura."
            : "Pagamento seguro via Stripe, cancele quando quiser."}
        </p>
        {!currentPlan && cob.temAssinatura && (
          <Button
            variant="outline"
            className="mt-5"
            onClick={abrirPortal}
            disabled={busy === "portal"}
          >
            <CreditCard className="h-4 w-4 mr-2" /> Gerenciar assinatura{" "}
            <ExternalLink className="h-3 w-3 ml-2" />
          </Button>
        )}
      </div>

      {!data.podeAssinar && (
        <div className="mb-6 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <span>
            Conta de <strong>administrador</strong>: isenta de assinatura. O catálogo abaixo é só
            para conferência.
          </span>
          <Button variant="outline" size="sm" onClick={() => navigate({ to: "/admin/planos" })}>
            Abrir a Central de Planos
          </Button>
        </div>
      )}

      <div className="grid md:grid-cols-3 gap-5 md:gap-6 items-stretch">
        {data.plans.length === 0 && (
          <Card className="md:col-span-3">
            <CardContent className="pt-6 text-center text-muted-foreground">
              Nenhum plano comercial ativo no momento. Avise o administrador.
            </CardContent>
          </Card>
        )}
        {data.plans.map((p, idx) => {
          // Destaque definido na Central de Planos; sem nenhum marcado, mantém o
          // comportamento anterior (plano do meio).
          const algumDestaque = data.plans.some((x) => x.destaque);
          const current = cob.temAssinatura && cob.planId === p.id;
          const noPrice = !p.disponivel;
          // Com assinatura: troca de plano na assinatura existente (só se ativa).
          // Sem assinatura: checkout novo.
          const modoTroca = cob.temAssinatura;
          const bloqueadoTroca = modoTroca && !ativa;
          const loading = busy === p.id;
          const popular =
            !current &&
            (algumDestaque
              ? p.destaque
              : data.plans.length >= 2 && idx === Math.floor(data.plans.length / 2));
          const recursos =
            p.recursos.length > 0 ? p.recursos : ["Relatório AEP completo", "Canal de denúncias"];
          const cardClass = popular ? "card-popular" : "card-premium";
          const textOnDark = false;

          return (
            <div
              key={p.id}
              className={`${cardClass} ${current ? "ring-glow" : ""} ${popular ? "md:-translate-y-2" : ""} animate-fade-in`}
              style={{ animationDelay: `${idx * 80}ms` }}
            >
              {popular && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 z-10">
                  <div
                    className="px-3 py-1 rounded-full text-[11px] font-semibold tracking-wider uppercase text-white pulse-ring"
                    style={{ background: "var(--gradient-popular)" }}
                  >
                    <Crown className="h-3 w-3 inline mr-1 -mt-0.5" /> Mais Popular
                  </div>
                </div>
              )}
              <div className="relative p-6 md:p-7 flex flex-col h-full">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div
                      className={`text-xs font-medium uppercase tracking-wider ${textOnDark ? "text-white/60" : "text-muted-foreground"}`}
                    >
                      Plano
                    </div>
                    <div className={`font-bold text-xl mt-0.5 ${textOnDark ? "text-white" : ""}`}>
                      {p.nome}
                    </div>
                  </div>
                  {current && (
                    <Badge className="gap-1 bg-emerald-500/15 text-emerald-700 border border-emerald-500/30 hover:bg-emerald-500/15">
                      <Sparkles className="h-3 w-3" /> Atual
                    </Badge>
                  )}
                </div>

                <div className="mt-5 flex items-baseline gap-1">
                  <span
                    className={`text-sm ${textOnDark ? "text-white/60" : "text-muted-foreground"}`}
                  >
                    R$
                  </span>
                  <span
                    className={`text-4xl font-bold tracking-tight ${textOnDark ? "text-white" : ""}`}
                  >
                    {Number(p.preco_mensal).toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                  <span
                    className={`text-sm ${textOnDark ? "text-white/60" : "text-muted-foreground"}`}
                  >
                    /mês
                  </span>
                </div>
                <div
                  className={`text-xs mt-1 ${textOnDark ? "text-white/50" : "text-muted-foreground"}`}
                >
                  Renovação automática · cancele quando quiser
                </div>
                {p.descricao && (
                  <p
                    className={`text-sm mt-3 ${textOnDark ? "text-white/75" : "text-muted-foreground"}`}
                  >
                    {p.descricao}
                  </p>
                )}

                <ul
                  className={`mt-6 space-y-3 text-sm flex-1 ${textOnDark ? "text-white/85" : ""}`}
                >
                  <li className="flex gap-2.5 items-start">
                    <span
                      className={`grid place-items-center h-5 w-5 rounded-full shrink-0 mt-0.5 ${textOnDark ? "bg-white/15" : "bg-emerald-500/15"}`}
                    >
                      <Check
                        className={`h-3 w-3 ${textOnDark ? "text-white" : "text-emerald-600"}`}
                      />
                    </span>
                    <span>
                      Até <strong>{p.max_avaliacoes}</strong> avaliações
                    </span>
                  </li>
                  {recursos.map((r) => (
                    <li key={r} className="flex gap-2.5 items-start">
                      <span
                        className={`grid place-items-center h-5 w-5 rounded-full shrink-0 mt-0.5 ${textOnDark ? "bg-white/15" : "bg-emerald-500/15"}`}
                      >
                        <Check
                          className={`h-3 w-3 ${textOnDark ? "text-white" : "text-emerald-600"}`}
                        />
                      </span>
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>

                {data.podeAssinar && (
                  <Button
                    className={`w-full mt-7 h-11 font-semibold rounded-xl ${
                      current ? "" : "btn-premium"
                    }`}
                    disabled={loading || noPrice || current || bloqueadoTroca}
                    onClick={() =>
                      modoTroca ? setTrocaPara({ id: p.id, nome: p.nome }) : assinar(p.id)
                    }
                    variant={current && !popular ? "outline" : "default"}
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Aguarde…
                      </>
                    ) : noPrice ? (
                      "Indisponível"
                    ) : current ? (
                      "Plano atual"
                    ) : modoTroca ? (
                      "Trocar para este plano"
                    ) : (
                      <>
                        <Zap className="h-4 w-4 mr-2" /> Assinar agora
                      </>
                    )}
                  </Button>
                )}
                {noPrice && (
                  <p
                    className={`text-[11px] text-center mt-2 ${textOnDark ? "text-amber-200" : "text-amber-600"}`}
                  >
                    Preço ainda não configurado no Stripe.
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-10 text-center text-xs text-muted-foreground flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
        <span className="flex items-center gap-1.5">
          <Check className="h-3.5 w-3.5 text-emerald-600" /> Pagamento seguro Stripe
        </span>
        <span className="flex items-center gap-1.5">
          <Check className="h-3.5 w-3.5 text-emerald-600" /> Cartão de crédito
        </span>
        <span className="flex items-center gap-1.5">
          <Check className="h-3.5 w-3.5 text-emerald-600" /> Cancele a qualquer momento
        </span>
      </div>
    </div>
  );
}

type RespostaPlanos = Awaited<ReturnType<typeof listAvailablePlans>>;

function respostaDePlanos(v: unknown): v is RespostaPlanos {
  return !!v && typeof v === "object" && Array.isArray((v as { plans?: unknown }).plans);
}

function mensagemDeErro(v: unknown): string {
  if (typeof v === "string" && v.trim()) return v.trim().slice(0, 200);
  return "Resposta inesperada do servidor.";
}
