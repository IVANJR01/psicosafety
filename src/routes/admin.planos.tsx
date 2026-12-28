import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CheckCircle2,
  CircleAlert,
  CircleDashed,
  CreditCard,
  Layers,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  Webhook,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/admin/PageHeader";
import { KpiCard } from "@/components/admin/KpiCard";
import { EmptyState } from "@/components/admin/EmptyState";
import { StripeStatusBadge } from "@/components/admin/planos/StripeStatusBadge";
import { EditarPlanoSheet } from "@/components/admin/planos/EditarPlanoSheet";
import { ROTULO_TIPO } from "@/components/admin/planos/rotulos";
import { AlterarPrecoDialog } from "@/components/admin/planos/AlterarPrecoDialog";
import {
  getCentralPlanos,
  testarConfiguracaoStripe,
  verificarPlanosStripe,
} from "@/lib/planos-admin.functions";
import {
  formatarReais,
  centavos,
  type CentralPlanos,
  type ItemTeste,
  type PlanoCentral,
  type StatusStripePlano,
} from "@/lib/stripe/planos-admin";

export const Route = createFileRoute("/admin/planos")({
  head: () => ({
    meta: [{ title: "Planos & Stripe | PSICOSAFETY" }, { name: "robots", content: "noindex" }],
  }),
  component: PlanosPage,
});

type Verificacoes = Record<string, { status: StatusStripePlano; alertas: string[] }>;

function PlanosPage() {
  const carregar = useServerFn(getCentralPlanos);
  const verificar = useServerFn(verificarPlanosStripe);

  const [central, setCentral] = useState<CentralPlanos | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [verificacoes, setVerificacoes] = useState<Verificacoes>({});
  const [verificando, setVerificando] = useState(false);

  const [busca, setBusca] = useState("");
  const [filtroTipo, setFiltroTipo] = useState("todos");
  const [filtroAtivo, setFiltroAtivo] = useState("todos");
  const [filtroStripe, setFiltroStripe] = useState("todos");

  const [editando, setEditando] = useState<PlanoCentral | null>(null);
  const [alterandoPreco, setAlterandoPreco] = useState<PlanoCentral | null>(null);

  const recarregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const r = await carregar();
      if (!r || typeof r !== "object") throw new Error(String(r || "Resposta inesperada."));
      setCentral(r);
      setVerificacoes({});
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setCarregando(false);
    }
  }, [carregar]);

  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  // Status final = o calculado no servidor, sobreposto pela verificação no Stripe (se feita).
  const planos = useMemo(
    () =>
      (central?.planos ?? []).map((p) => {
        const v = verificacoes[p.id];
        return v ? { ...p, statusStripe: v.status, alertas: v.alertas } : p;
      }),
    [central, verificacoes],
  );

  const filtrados = planos.filter(
    (p) =>
      (filtroTipo === "todos" || p.tipo === filtroTipo) &&
      (filtroAtivo === "todos" || (filtroAtivo === "ativos" ? p.ativo : !p.ativo)) &&
      (filtroStripe === "todos" || p.statusStripe === filtroStripe) &&
      (!busca.trim() || p.nome.toLowerCase().includes(busca.trim().toLowerCase())),
  );

  const comAlerta = planos.filter(
    (p) => p.statusStripe === "atencao" || p.statusStripe === "invalido",
  );
  const semStripe = planos.filter((p) => p.statusStripe === "nao_configurado");

  const rodarVerificacao = async () => {
    setVerificando(true);
    try {
      const r = await verificar();
      if (!r || typeof r !== "object") throw new Error(String(r || "Resposta inesperada."));
      setVerificacoes(r);
      const problemas = Object.values(r).filter((v) => v.status !== "configurado").length;
      if (Object.keys(r).length === 0)
        toast.info("Nenhum plano com Price vinculado para verificar.");
      else if (problemas) toast.warning(`${problemas} plano(s) com problema no Stripe.`);
      else toast.success("Todos os Prices vinculados conferem com o Stripe.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setVerificando(false);
    }
  };

  const abrirPreco = (p: PlanoCentral) => {
    setEditando(null);
    setAlterandoPreco(p);
  };

  const modo = central?.modoExibicao ?? "test";
  const carregandoInicial = carregando && !central;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Planos & Stripe"
        description="Administre os planos do PsicoSafety: preço, limites, status, destaque e o Price do Stripe que efetivamente cobra cada plano."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={recarregar} disabled={carregando}>
              <RefreshCw className={`h-4 w-4 mr-2 ${carregando ? "animate-spin" : ""}`} />
              Atualizar
            </Button>
            <Button
              variant="outline"
              onClick={rodarVerificacao}
              disabled={!central?.stripeConfigurado || verificando}
              title={
                central?.stripeConfigurado
                  ? "Consulta cada Price vinculado no Stripe"
                  : "Requer a chave de teste do Stripe no servidor"
              }
            >
              {verificando ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4 mr-2" />
              )}
              Verificar no Stripe
            </Button>
          </div>
        }
      />

      {erro && (
        <Card className="border-destructive/40">
          <CardContent className="p-4 flex items-start gap-3 text-sm">
            <XCircle className="h-5 w-5 text-destructive shrink-0" />
            <div className="flex-1">
              <div className="font-medium">Não foi possível carregar os planos.</div>
              <div className="text-muted-foreground">{erro}</div>
            </div>
            <Button size="sm" variant="outline" onClick={recarregar}>
              Tentar de novo
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          label="Planos"
          value={central?.resumo.total ?? "—"}
          icon={Layers}
          hint={central ? `${central.resumo.inativos} inativo(s)` : undefined}
          carregando={carregandoInicial}
        />
        <KpiCard
          label="Ativos"
          value={central?.resumo.ativos ?? "—"}
          icon={CheckCircle2}
          tone="success"
          hint="Visíveis na tela de assinatura"
          carregando={carregandoInicial}
        />
        <KpiCard
          label="Sem Stripe"
          value={central ? semStripe.length : "—"}
          icon={CircleDashed}
          tone={semStripe.length ? "warning" : "default"}
          hint="Não podem ser assinados"
          carregando={carregandoInicial}
        />
        <KpiCard
          label="Com alerta"
          value={central ? comAlerta.length : "—"}
          icon={CircleAlert}
          tone={comAlerta.length ? "destructive" : "default"}
          hint="Divergência ou Price inválido"
          carregando={carregandoInicial}
        />
      </div>

      {central && (
        <div className="space-y-2">
          {!central.stripeConfigurado ? (
            <Alerta tom="aviso" titulo="⚠️ Stripe não configurado">
              O servidor deste ambiente não tem a chave de teste do Stripe (STRIPE_SECRET_KEY).
              Planos, limites e textos podem ser editados; vincular ou criar Prices fica
              indisponível até a chave ser configurada.
            </Alerta>
          ) : comAlerta.length === 0 && semStripe.length === 0 ? (
            <Alerta tom="ok" titulo="✓ Stripe configurado">
              Modo {central.modo === "test" ? "TESTE" : "LIVE"}. Todos os planos têm Price vinculado
              e o preço exibido corresponde ao valor cobrado.
            </Alerta>
          ) : null}
          {comAlerta.length > 0 && (
            <Alerta tom="aviso" titulo="⚠️ Configuração requer atenção">
              <ul className="list-disc pl-5 space-y-0.5">
                {comAlerta.map((p) => (
                  <li key={p.id}>
                    <strong>{p.nome}</strong>: {p.alertas.join(" ")}
                  </li>
                ))}
              </ul>
            </Alerta>
          )}
          {central.stripeConfigurado && semStripe.length > 0 && (
            <Alerta tom="aviso" titulo="⚠️ Planos sem Stripe">
              {semStripe.map((p) => p.nome).join(", ")} — sem Price vinculado no modo{" "}
              {modo === "test" ? "teste" : "live"}; não aparecem como assináveis.
            </Alerta>
          )}
        </div>
      )}

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <CardTitle className="text-base flex items-center gap-2">
              <CreditCard className="h-4 w-4" /> Planos
            </CardTitle>
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  className="pl-8 w-48"
                  placeholder="Buscar plano"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  aria-label="Buscar plano"
                />
              </div>
              <Filtro
                valor={filtroTipo}
                onChange={setFiltroTipo}
                rotulo="Tipo"
                opcoes={[
                  ["todos", "Todos os tipos"],
                  ["", "Catálogo (qualquer conta)"],
                  ["consultor", "Consultor"],
                  ["empresa_direta", "Empresa direta"],
                ]}
              />
              <Filtro
                valor={filtroAtivo}
                onChange={setFiltroAtivo}
                rotulo="Status"
                opcoes={[
                  ["todos", "Ativos e inativos"],
                  ["ativos", "Só ativos"],
                  ["inativos", "Só inativos"],
                ]}
              />
              <Filtro
                valor={filtroStripe}
                onChange={setFiltroStripe}
                rotulo="Stripe"
                opcoes={[
                  ["todos", "Qualquer Stripe"],
                  ["configurado", "Configurado"],
                  ["nao_configurado", "Não configurado"],
                  ["atencao", "Requer atenção"],
                  ["invalido", "Inválido"],
                ]}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {carregandoInicial ? (
            <div className="p-4 space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filtrados.length === 0 ? (
            <EmptyState
              className="m-4"
              title={planos.length ? "Nenhum plano com esses filtros" : "Nenhum plano cadastrado"}
              description={planos.length ? "Ajuste a busca ou os filtros." : undefined}
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Plano</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead className="text-right">Preço</TableHead>
                    <TableHead className="text-right">Empresas</TableHead>
                    <TableHead className="text-right">Avaliações</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Stripe ({modo === "test" ? "teste" : "live"})</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtrados.map((p) => (
                    <TableRow key={p.id} className={p.ativo ? "" : "opacity-70"}>
                      <TableCell>
                        <div className="font-medium flex items-center gap-1.5">
                          {p.nome}
                          {p.destaque && (
                            <span
                              className="inline-flex items-center gap-0.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary"
                              title='Destaque "Mais popular"'
                            >
                              <Star className="h-2.5 w-2.5" /> Popular
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {p.uso.perfis} conta(s) · {p.uso.assinaturas} assinatura(s)
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">{ROTULO_TIPO[p.tipo] ?? p.tipo}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div className="font-medium">
                          {formatarReais(centavos(p.preco_mensal))}
                          <span className="text-xs font-normal text-muted-foreground">/mês</span>
                        </div>
                        {p.preco && p.preco.valor_centavos !== centavos(p.preco_mensal) && (
                          <div className="text-[11px] text-amber-700">
                            Stripe: {formatarReais(p.preco.valor_centavos)}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {p.max_empresas.toLocaleString("pt-BR")}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {p.max_avaliacoes.toLocaleString("pt-BR")}
                      </TableCell>
                      <TableCell>
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${p.ativo ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/30" : "bg-muted text-muted-foreground"}`}
                        >
                          {p.ativo ? "Ativo" : "Inativo"}
                        </span>
                      </TableCell>
                      <TableCell>
                        <StripeStatusBadge status={p.statusStripe} />
                        <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                          Price ID: {p.preco ? p.preco.stripe_price_id : "—"}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" onClick={() => setEditando(p)}>
                          <Pencil className="h-3.5 w-3.5 mr-1.5" /> Editar
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {central && <WebhookCard central={central} />}

      <EditarPlanoSheet
        plano={editando}
        modo={modo}
        stripeConfigurado={!!central?.stripeConfigurado}
        open={!!editando}
        onOpenChange={(v) => !v && setEditando(null)}
        onSalvo={recarregar}
        onAlterarPreco={abrirPreco}
      />
      <AlterarPrecoDialog
        plano={alterandoPreco}
        modo={modo}
        open={!!alterandoPreco}
        onOpenChange={(v) => !v && setAlterandoPreco(null)}
        onConcluido={recarregar}
      />
    </div>
  );
}

function Filtro({
  valor,
  onChange,
  rotulo,
  opcoes,
}: {
  valor: string;
  onChange: (v: string) => void;
  rotulo: string;
  opcoes: [string, string][];
}) {
  return (
    <Select value={valor} onValueChange={onChange}>
      <SelectTrigger className="w-44" aria-label={rotulo}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {opcoes.map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {l}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Alerta({
  tom,
  titulo,
  children,
}: {
  tom: "ok" | "aviso";
  titulo: string;
  children: React.ReactNode;
}) {
  const classes =
    tom === "ok"
      ? "border-emerald-300 bg-emerald-50 text-emerald-950"
      : "border-amber-300 bg-amber-50 text-amber-950";
  return (
    <div className={`rounded-xl border p-3 text-sm ${classes}`} role="status">
      <div className="font-semibold">{titulo}</div>
      <div className="mt-0.5">{children}</div>
    </div>
  );
}

const ICONE_TESTE: Record<ItemTeste["status"], React.ReactNode> = {
  ok: <CheckCircle2 className="h-4 w-4 text-emerald-600" />,
  alerta: <AlertTriangle className="h-4 w-4 text-amber-600" />,
  erro: <XCircle className="h-4 w-4 text-destructive" />,
  indisponivel: <CircleDashed className="h-4 w-4 text-muted-foreground" />,
};

function WebhookCard({ central }: { central: CentralPlanos }) {
  const testar = useServerFn(testarConfiguracaoStripe);
  const [testando, setTestando] = useState(false);
  const [resultado, setResultado] = useState<ItemTeste[] | null>(null);
  const w = central.webhook;
  const pronto = central.stripeConfigurado && w.segredoConfigurado;

  const rodar = async () => {
    setTestando(true);
    try {
      const r = await testar();
      if (!Array.isArray(r)) throw new Error(String(r || "Resposta inesperada."));
      setResultado(r);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setTestando(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Webhook className="h-4 w-4" /> Webhook do Stripe
          </CardTitle>
          <Button size="sm" variant="outline" onClick={rodar} disabled={testando}>
            {testando ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 mr-1.5" />
            )}
            Testar configuração
          </Button>
        </div>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2 text-sm">
        <dl className="grid grid-cols-[120px_1fr] gap-y-2">
          <dt className="text-muted-foreground">Status</dt>
          <dd>
            <StripeStatusBadge status={pronto ? "configurado" : "nao_configurado"} />
          </dd>
          <dt className="text-muted-foreground">Endpoint</dt>
          <dd className="font-mono text-xs break-all">{w.endpoint}</dd>
          <dt className="text-muted-foreground">Signing secret</dt>
          <dd className="font-mono text-xs">
            {w.segredoConfigurado ? "••••••••••••" : "Não configurado"}
          </dd>
          <dt className="text-muted-foreground">Último evento</dt>
          <dd className="text-xs">
            {w.ultimoEvento
              ? `${w.ultimoEvento.tipo} · ${new Date(w.ultimoEvento.recebido_em).toLocaleString("pt-BR")} · ${w.ultimoEvento.status}`
              : "Nenhum recebido"}
          </dd>
        </dl>
        <div>
          <div className="text-xs font-medium text-muted-foreground mb-1.5">
            Eventos tratados ({w.eventos.length})
          </div>
          <ul className="grid gap-1 sm:grid-cols-2 font-mono text-[11px]">
            {w.eventos.map((e) => (
              <li key={e} className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3 w-3 text-emerald-600 shrink-0" /> {e}
              </li>
            ))}
          </ul>
        </div>
        {resultado && (
          <div className="md:col-span-2 rounded-lg border divide-y">
            {resultado.map((i) => (
              <div key={i.id} className="flex items-start gap-2.5 p-2.5">
                {ICONE_TESTE[i.status]}
                <div>
                  <div className="font-medium">{i.rotulo}</div>
                  <div className="text-xs text-muted-foreground">{i.detalhe}</div>
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="md:col-span-2 text-[11px] text-muted-foreground">
          O teste é somente leitura: confere a chave, faz um autoteste local da assinatura do
          webhook e consulta os endpoints cadastrados no Stripe. Nenhum segredo é exibido e nada é
          criado.
        </p>
      </CardContent>
    </Card>
  );
}
