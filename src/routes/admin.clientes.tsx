import { createFileRoute } from "@tanstack/react-router";
import { useDialogo } from "@/components/DialogoProvider";
import { useEffect, useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import {
  CheckCircle2,
  Clock,
  Briefcase,
  Building2,
  Search,
  Users,
  BadgeDollarSign,
  AlertTriangle,
  ShieldOff,
  PlayCircle,
  CreditCard,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  listClientes,
  clientesVistosEm,
  marcarClientesVistos,
  setClienteStatus,
  setClientePlan,
  liberarDemonstracao,
  encerrarDemonstracao,
  demoVigente,
  type ClienteRow,
} from "@/lib/admin-clientes";
import { listPlans } from "@/lib/account";
import { useServerFn } from "@tanstack/react-start";
import { getReceitaClientes } from "@/lib/planos-admin.functions";
import { mrrCentavos, type ReceitaCliente } from "@/lib/receita";
import { toast } from "sonner";
import { PageHeader } from "@/components/admin/PageHeader";

export const Route = createFileRoute("/admin/clientes")({
  head: () => ({
    meta: [
      { title: "Liberações de Clientes | PSICOSAFETY" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ClientesPage,
});

function ClientesPage() {
  const [rows, setRows] = useState<ClienteRow[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [filtro, setFiltro] = useState<"todos" | "pending" | "consultor" | "empresa_direta">(
    "todos",
  );
  const [busca, setBusca] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  // Cadastros depois da última visita ganham o selo "Novo"; abrir a tela zera o aviso.
  const [vistoAntes] = useState(() => clientesVistosEm());
  useEffect(() => {
    marcarClientesVistos();
  }, []);
  // Antes de qualquer uso (filtros e contagens abaixo leem a seleção).
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());

  const lerReceita = useServerFn(getReceitaClientes);
  const [receitas, setReceitas] = useState<ReceitaCliente[]>([]);
  const receitaPorUsuario = useMemo(() => new Map(receitas.map((r) => [r.user_id, r])), [receitas]);

  const reload = async () => {
    lerReceita()
      .then((r) => setReceitas(Array.isArray(r) ? r : []))
      .catch(() => setReceitas([]));
    const [c, p] = await Promise.all([listClientes(), listPlans()]);
    setRows(c.filter((r) => r.account_type !== "admin"));
    setPlans(p);
  };
  useEffect(() => {
    reload();
  }, []);

  const stats = useMemo(() => {
    const pendentes = rows.filter((r) => r.status === "pending" && !r.pago).length;
    // Quem paga de verdade (assinatura em dia no Stripe), não o cadastro aprovado.
    const consultores = rows.filter((r) => r.account_type === "consultor" && r.pago).length;
    const empresas = rows.filter((r) => r.account_type === "empresa_direta" && r.pago).length;
    const emDemonstracao = rows.filter((r) => !r.pago && demoVigente(r)).length;
    // Valor real cobrado no Stripe (modo live), convertido para mês.
    const mrr = mrrCentavos(receitas) / 100;
    return { pendentes, consultores, empresas, emDemonstracao, mrr };
  }, [rows, receitas]);

  const filtered = rows.filter((r) => {
    if (filtro === "pending" && (r.status !== "pending" || r.pago)) return false;
    if (filtro === "consultor" && r.account_type !== "consultor") return false;
    if (filtro === "empresa_direta" && r.account_type !== "empresa_direta") return false;
    if (busca) {
      const q = busca.toLowerCase();
      if (!r.email.toLowerCase().includes(q) && !(r.display_name ?? "").toLowerCase().includes(q))
        return false;
    }
    return true;
  });

  const marcados = rows.filter((r) => selecionados.has(r.user_id));
  const todosVisiveisMarcados =
    filtered.length > 0 && filtered.every((r) => selecionados.has(r.user_id));
  const marcarVisiveis = (marcar: boolean) =>
    setSelecionados((atual) => {
      const novo = new Set(atual);
      for (const r of filtered) {
        if (marcar) novo.add(r.user_id);
        else novo.delete(r.user_id);
      }
      return novo;
    });

  const aprovar = async (r: ClienteRow) => {
    setBusy(r.user_id);
    try {
      await setClienteStatus(r.user_id, "active");
      toast.success(`${r.email} liberado`);
      await reload();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };
  const { confirmar } = useDialogo();
  const suspender = async (r: ClienteRow) => {
    if (
      !(await confirmar({
        titulo: "Suspender acesso?",
        descricao: `O usuário ${r.email} deixa de entrar no sistema até ser reativado.`,
        confirmar: "Suspender",
        destrutivo: true,
      }))
    )
      return;
    setBusy(r.user_id);
    try {
      await setClienteStatus(r.user_id, "pending");
      toast.success("Acesso suspenso");
      await reload();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };
  const [demo, setDemo] = useState<{ alvos: ClienteRow[]; planId: string; dias: string } | null>(
    null,
  );
  const abrirDemo = (alvos: ClienteRow[]) => {
    const r = alvos[0];
    if (!r) return;
    const doTipo = plans.filter((p) => p.tipo === r.account_type);
    setDemo({ alvos, planId: r.plan_id ?? doTipo[0]?.id ?? plans[0]?.id ?? "", dias: "3" });
  };
  const confirmarDemo = async () => {
    if (!demo?.planId) return;
    const { alvos } = demo;
    setBusy("lote");
    let ok = 0;
    const falhas: string[] = [];
    for (const r of alvos) {
      try {
        if (r.status === "pending") await setClienteStatus(r.user_id, "active");
        await liberarDemonstracao(r.user_id, demo.planId, Number(demo.dias));
        ok++;
      } catch (e) {
        falhas.push(`${r.email}: ${(e as Error).message}`);
      }
    }
    if (ok)
      toast.success(
        alvos.length === 1
          ? `Demonstração liberada para ${alvos[0].email} por ${demo.dias} dias`
          : `Demonstração liberada para ${ok} conta(s) por ${demo.dias} dias`,
      );
    if (falhas.length) toast.error(`Não liberou ${falhas.length}: ${falhas[0]}`);
    setDemo(null);
    setSelecionados(new Set());
    await reload();
    setBusy(null);
  };

  // Seleção em lote (estado declarado no topo do componente)
  const alternar = (id: string, marcado: boolean) =>
    setSelecionados((atual) => {
      const novo = new Set(atual);
      if (marcado) novo.add(id);
      else novo.delete(id);
      return novo;
    });
  const emLote = async (
    acao: (r: ClienteRow) => Promise<unknown>,
    alvos: ClienteRow[],
    sucesso: string,
  ) => {
    setBusy("lote");
    let ok = 0;
    const falhas: string[] = [];
    for (const r of alvos) {
      try {
        await acao(r);
        ok++;
      } catch (e) {
        falhas.push(`${r.email}: ${(e as Error).message}`);
      }
    }
    if (ok) toast.success(`${sucesso}: ${ok} conta(s)`);
    if (falhas.length) toast.error(`Falhou em ${falhas.length}: ${falhas[0]}`);
    setSelecionados(new Set());
    await reload();
    setBusy(null);
  };
  const encerrarDemo = async (r: ClienteRow) => {
    if (
      !(await confirmar({
        titulo: "Encerrar demonstração?",
        descricao: `${r.email} volta a ter acesso somente para consulta. Empresas, campanhas e respostas continuam guardadas.`,
        confirmar: "Encerrar",
        destrutivo: true,
      }))
    )
      return;
    setBusy(r.user_id);
    try {
      await encerrarDemonstracao(r.user_id);
      toast.success("Demonstração encerrada");
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const trocarPlano = async (r: ClienteRow, planId: string) => {
    setBusy(r.user_id);
    try {
      await setClientePlan(r.user_id, planId);
      toast.success("Plano atualizado");
      await reload();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Liberações de Clientes"
        description="Aprove novos cadastros, ajuste planos e acompanhe o uso de cada cliente."
      />

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
              Aguardando liberação
            </div>
            <div className="text-2xl font-bold mt-1">{stats.pendentes}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Briefcase className="h-3.5 w-3.5 text-primary" />
              Consultores pagantes
            </div>
            <div className="text-2xl font-bold mt-1">{stats.consultores}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Building2 className="h-3.5 w-3.5 text-primary" />
              Empresas diretas pagantes
            </div>
            <div className="text-2xl font-bold mt-1">{stats.empresas}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <BadgeDollarSign className="h-3.5 w-3.5 text-emerald-600" />
              Receita mensal (MRR)
            </div>
            <div className="text-2xl font-bold mt-1">
              {stats.mrr.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              Valor cobrado no Stripe por mês
              {stats.emDemonstracao > 0 ? ` · ${stats.emDemonstracao} em demonstração` : ""}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filtros */}
      <div className="mt-6 flex items-center gap-3 flex-wrap">
        <Tabs value={filtro} onValueChange={(v) => setFiltro(v as any)}>
          <TabsList>
            <TabsTrigger value="todos">Todos ({rows.length})</TabsTrigger>
            <TabsTrigger value="pending">Pendentes ({stats.pendentes})</TabsTrigger>
            <TabsTrigger value="consultor">Consultores</TabsTrigger>
            <TabsTrigger value="empresa_direta">Empresas diretas</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative flex-1 min-w-[220px] max-w-sm ml-auto">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome ou e-mail"
            className="pl-9"
          />
        </div>
      </div>

      {marcados.length > 0 && (
        <div
          role="region"
          aria-label="Ações em lote"
          className="sticky top-2 z-10 mt-4 flex flex-wrap items-center gap-2 rounded-lg border bg-background p-3 shadow-sm"
        >
          <span className="text-sm font-medium mr-2">
            {marcados.length} selecionada{marcados.length === 1 ? "" : "s"}
          </span>
          <Button
            size="sm"
            disabled={busy === "lote" || plans.length === 0}
            onClick={() => abrirDemo(marcados)}
          >
            <PlayCircle className="h-4 w-4 mr-1" /> Liberar demonstração
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy === "lote" || !marcados.some((r) => r.status === "pending" && !r.pago)}
            onClick={() =>
              emLote(
                (r) => setClienteStatus(r.user_id, "active"),
                marcados.filter((r) => r.status === "pending" && !r.pago),
                "Cadastros liberados",
              )
            }
          >
            <CheckCircle2 className="h-4 w-4 mr-1" /> Liberar cadastro
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy === "lote" || !marcados.some((r) => demoVigente(r))}
            onClick={async () => {
              const alvos = marcados.filter((r) => demoVigente(r));
              if (
                !(await confirmar({
                  titulo: `Encerrar ${alvos.length} demonstração(ões)?`,
                  descricao:
                    "As contas voltam a ter acesso somente para consulta. Empresas, campanhas e respostas continuam guardadas.",
                  confirmar: "Encerrar",
                  destrutivo: true,
                }))
              )
                return;
              await emLote(
                (r) => encerrarDemonstracao(r.user_id),
                alvos,
                "Demonstrações encerradas",
              );
            }}
          >
            Encerrar demonstração
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy === "lote" || !marcados.some((r) => r.status === "active" && !r.pago)}
            onClick={async () => {
              const alvos = marcados.filter((r) => r.status === "active" && !r.pago);
              if (
                !(await confirmar({
                  titulo: `Suspender ${alvos.length} conta(s)?`,
                  descricao:
                    "Elas deixam de entrar no sistema até serem reativadas. Nenhum dado é apagado.",
                  confirmar: "Suspender",
                  destrutivo: true,
                }))
              )
                return;
              await emLote(
                (r) => setClienteStatus(r.user_id, "pending"),
                alvos,
                "Contas suspensas",
              );
            }}
          >
            <ShieldOff className="h-4 w-4 mr-1" /> Suspender
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => setSelecionados(new Set())}
          >
            Limpar seleção
          </Button>
        </div>
      )}

      {/* Tabela */}
      <Card className="mt-4">
        <CardContent className="pt-6 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    aria-label="Selecionar todas as contas visíveis"
                    checked={todosVisiveisMarcados}
                    onCheckedChange={(v) => marcarVisiveis(v === true)}
                  />
                </TableHead>
                <TableHead>Cliente</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Plano</TableHead>
                <TableHead>Uso</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Cadastro</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-10 text-muted-foreground">
                    <Users className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    Nenhum cliente nesse filtro.
                  </TableCell>
                </TableRow>
              )}
              {filtered.map((r) => {
                const tipoPlanos = plans.filter((p) => p.tipo === r.account_type);
                const usoPct = r.max_empresas
                  ? Math.round((r.empresas_usadas / r.max_empresas) * 100)
                  : 0;
                const tipoLabel = r.account_type === "consultor" ? "Consultor" : "Empresa direta";
                const TipoIcon = r.account_type === "consultor" ? Briefcase : Building2;
                return (
                  <TableRow
                    key={r.user_id}
                    data-state={selecionados.has(r.user_id) ? "selected" : undefined}
                  >
                    <TableCell>
                      <Checkbox
                        aria-label={`Selecionar ${r.email}`}
                        checked={selecionados.has(r.user_id)}
                        onCheckedChange={(v) => alternar(r.user_id, v === true)}
                      />
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{r.display_name ?? "—"}</div>
                      <div className="text-xs text-muted-foreground">{r.email}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="gap-1">
                        <TipoIcon className="h-3 w-3" />
                        {tipoLabel}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Select
                        value={r.plan_id ?? ""}
                        onValueChange={(v) => trocarPlano(r, v)}
                        disabled={busy === r.user_id || tipoPlanos.length === 0}
                      >
                        <SelectTrigger className="w-44">
                          <SelectValue placeholder="Sem plano" />
                        </SelectTrigger>
                        <SelectContent>
                          {tipoPlanos.map((p: any) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.nome} — R$ {Number(p.preco_mensal).toFixed(0)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div>
                        {r.empresas_usadas}/{r.max_empresas ?? "—"} empresas
                      </div>
                      <div className="text-muted-foreground">
                        {r.avaliacoes_usadas}/{r.max_avaliacoes ?? "—"} avaliações
                      </div>
                      {usoPct >= 80 && (
                        <Badge variant="destructive" className="mt-1 text-[10px]">
                          Limite {usoPct}%
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      {r.pago ? (
                        <Badge className="gap-1 bg-emerald-600 hover:bg-emerald-700">
                          <CreditCard className="h-3 w-3" />
                          Pago
                          {(() => {
                            const c = receitaPorUsuario.get(r.user_id)?.mensalCentavos;
                            return c != null
                              ? ` ${(c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}/mês`
                              : "";
                          })()}
                          {r.pago_plan_nome ? ` · ${r.pago_plan_nome}` : ""}
                          {r.pago_ate
                            ? ` até ${new Date(r.pago_ate).toLocaleDateString("pt-BR")}`
                            : ""}
                        </Badge>
                      ) : r.status === "active" ? (
                        <Badge className="gap-1 bg-emerald-600 hover:bg-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />
                          Ativo
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="gap-1 text-amber-700 bg-amber-100">
                          <Clock className="h-3 w-3" />
                          Pendente
                        </Badge>
                      )}
                      {demoVigente(r) && (
                        <Badge variant="outline" className="mt-1 gap-1 border-sky-300 text-sky-800">
                          <PlayCircle className="h-3 w-3" />
                          Demonstração até {new Date(r.demo_ate!).toLocaleDateString("pt-BR")}
                          {r.demo_plan_nome ? ` · ${r.demo_plan_nome}` : ""}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(r.created_at).toLocaleDateString("pt-BR")}
                      {r.account_type !== "admin" &&
                        Date.parse(r.created_at) > Date.parse(vistoAntes) && (
                          <Badge className="ml-2 bg-red-500 hover:bg-red-500 text-[10px]">
                            Novo
                          </Badge>
                        )}
                    </TableCell>
                    <TableCell className="text-right space-x-2 whitespace-nowrap">
                      {r.pago ? null : demoVigente(r) ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => encerrarDemo(r)}
                          disabled={busy === r.user_id}
                        >
                          Encerrar demonstração
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => abrirDemo([r])}
                          disabled={busy === r.user_id || plans.length === 0}
                        >
                          <PlayCircle className="h-4 w-4 mr-1" /> Liberar demonstração
                        </Button>
                      )}
                      {r.pago ? null : r.status === "pending" ? (
                        <Button size="sm" onClick={() => aprovar(r)} disabled={busy === r.user_id}>
                          <CheckCircle2 className="h-4 w-4 mr-1" /> Liberar
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => suspender(r)}
                          disabled={busy === r.user_id}
                        >
                          <ShieldOff className="h-4 w-4 mr-1" /> Suspender
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground mt-4">
        Todo cadastro novo já entra com <strong>demonstração de 3 dias</strong>, automática (sem
        emissão de PDF), e aparece com o selo <strong>Novo</strong> (o número vermelho no menu avisa
        quantos chegaram). Quem paga a assinatura é liberado automaticamente (aparece como{" "}
        <strong>Pago</strong>). <strong>Liberar demonstração</strong> dá acesso completo ao plano
        escolhido pelo prazo definido, sem pagamento; ao vencer, a conta volta a ser somente
        consulta e nada é apagado.
      </p>

      <Dialog open={!!demo} onOpenChange={(o) => !o && setDemo(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Liberar demonstração</DialogTitle>
            <DialogDescription>
              {demo && demo.alvos.length > 1
                ? `${demo.alvos.length} contas poderão`
                : `${demo?.alvos[0]?.email} poderá`}{" "}
              cadastrar empresas, abrir campanhas e coletar respostas com os limites do plano
              escolhido. Ao vencer, a conta volta a ser somente consulta.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm">
              Plano
              <Select
                value={demo?.planId ?? ""}
                onValueChange={(v) => demo && setDemo({ ...demo, planId: v })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Escolha o plano" />
                </SelectTrigger>
                <SelectContent>
                  {(
                    plans as {
                      id: string;
                      nome: string;
                      max_empresas: number;
                      max_avaliacoes: number;
                    }[]
                  ).map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.nome} ({p.max_empresas >= 9999 ? "ilimitadas" : p.max_empresas} emp.,{" "}
                      {p.max_avaliacoes} resp.)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="grid gap-1.5 text-sm">
              Prazo
              <Select
                value={demo?.dias ?? "3"}
                onValueChange={(v) => demo && setDemo({ ...demo, dias: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["3", "7", "10", "15"].map((d) => (
                    <SelectItem key={d} value={d}>
                      {d} dias
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDemo(null)}>
              Cancelar
            </Button>
            <Button onClick={confirmarDemo} disabled={!demo?.planId || busy === "lote"}>
              Liberar demonstração
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
