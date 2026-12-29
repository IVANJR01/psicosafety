import { createFileRoute, Link } from "@tanstack/react-router";
import { SkeletonPainel } from "@/components/ui/skeleton";
import { ordemPtBr } from "@/lib/utils";
import {
  agruparGruposPequenos,
  ehGrupoAgrupado,
  ROTULO_DEMAIS_FUNCOES,
  ROTULO_DEMAIS_SETORES,
} from "@/lib/agrupamento-sigilo";
import { useEffect, useMemo, useState } from "react";
import {
  Building2,
  FileText,
  AlertTriangle,
  TrendingUp,
  Download,
  FileBarChart2,
  Megaphone,
  ClipboardList,
  Layers,
  ListChecks,
  MessageSquareWarning,
  ArrowRightCircle,
} from "lucide-react";
import { KpiCard } from "@/components/admin/KpiCard";
import { PageHeader } from "@/components/admin/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Cell,
  Area,
  AreaChart,
  PieChart,
  Pie,
} from "recharts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { type Resposta } from "@/lib/storage";
import { type Dimension } from "@/lib/copsoq";
import { DOMINIO_TITULO, enquadrarItem } from "@/lib/aep-catalogo";
import { dominiosDoGrupo } from "@/lib/aep-calculo";
import { indicadoresDeRespostas } from "@/lib/exports/aep-conteudo";
import { AvisoVersaoQuestionario, useRespostasPorVersao } from "@/components/VersaoQuestionario";
import { triagemDaDimensao, criticidadeFromScorePct } from "@/lib/empresa-stats";
import { gesAvaliacaoQualitativa } from "@/lib/exports/aep-data";
import { listarDenuncias } from "@/lib/denuncias";
import { statusVigencia } from "@/lib/campanhas";
import { getCurrentAccountInfo, type AccountUsage } from "@/lib/account";
import { usePainelAdminDados } from "@/lib/use-painel-admin";
import { useEntitlement } from "@/hooks/use-entitlement";
import { temUsoParaMostrar } from "@/lib/entitlement";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/")({
  head: () => ({
    meta: [{ title: "Dashboard | PSICOSAFETY" }, { name: "robots", content: "noindex" }],
  }),
  component: Dashboard,
});

const ALL = "__all__";

function Dashboard() {
  // Chegada logo após o pagamento confirmado (vem da tela de assinatura).
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("liberado") !== "1") return;
    toast.success("Bem-vindo! Sua assinatura está ativa e a conta foi liberada.");
    url.searchParams.delete("liberado");
    window.history.replaceState({}, "", url.pathname + (url.search || ""));
  }, []);
  const {
    dados,
    carregando,
    erro: erroPainel,
    recarregar: recarregarPainel,
  } = usePainelAdminDados();
  const respostas = dados?.respostas ?? [];
  const empresas = dados?.empresas ?? [];
  const campanhas = dados?.campanhas ?? [];
  const resumos = dados?.resumos ?? [];
  const modoAgregado = dados?.modo === "agregado_gerencial";
  const podeVerQualitativoSst = dados?.podeVerQualitativoSst ?? false;

  const [denuncias, setDenuncias] = useState<
    { created_at: string; codigo_empresa?: string | null }[]
  >([]);
  const [account, setAccount] = useState<AccountUsage | null>(null);
  const { ent } = useEntitlement();
  const [empresaSel, setEmpresaSel] = useState<string>(ALL);
  const [setorSel, setSetorSel] = useState<string>(ALL);
  const [funcaoSel, setFuncaoSel] = useState<string>(ALL);

  useEffect(() => {
    (async () => {
      try {
        const [d, info] = await Promise.all([
          listarDenuncias().catch(() => []),
          getCurrentAccountInfo().catch(() => null),
        ]);
        setDenuncias(d as any);
        setAccount(info);
      } catch {
        /* ignore */
      }
    })();
  }, []);

  const resumosSel = useMemo(
    () => (empresaSel === ALL ? resumos : resumos.filter((r) => r.empresa.codigo === empresaSel)),
    [resumos, empresaSel],
  );

  const setoresDisp = useMemo(() => {
    if (modoAgregado) {
      const set = new Set<string>();
      resumosSel.forEach((r) => r.setoresColetivos.forEach((s) => set.add(s.setor)));
      return [...set].sort(ordemPtBr);
    }
    const counts = new Map<string, number>();
    respostas.forEach((r) => {
      if (empresaSel !== ALL && r.codigoEmpresa !== empresaSel) return;
      if (r.setor) counts.set(r.setor, (counts.get(r.setor) ?? 0) + 1);
    });
    return [...counts.entries()].map(([s]) => s).sort(ordemPtBr);
  }, [modoAgregado, resumosSel, respostas, empresaSel, podeVerQualitativoSst]);

  const funcoesDisp = useMemo(() => {
    if (modoAgregado) return [] as string[];
    const counts = new Map<string, number>();
    respostas.forEach((r) => {
      if (empresaSel !== ALL && r.codigoEmpresa !== empresaSel) return;
      if (setorSel !== ALL && r.setor !== setorSel) return;
      if (r.cargo) counts.set(r.cargo, (counts.get(r.cargo) ?? 0) + 1);
    });
    return [...counts.entries()]
      .filter(([, n]) => !gesAvaliacaoQualitativa(n))
      .map(([c]) => c)
      .sort(ordemPtBr);
  }, [modoAgregado, respostas, empresaSel, setorSel]);

  const filtradasTodas = useMemo(() => {
    return respostas.filter((r) => {
      if (empresaSel !== ALL && r.codigoEmpresa !== empresaSel) return false;
      if (setorSel !== ALL && r.setor !== setorSel) return false;
      if (funcaoSel !== ALL && r.cargo !== funcaoSel) return false;
      return true;
    });
  }, [respostas, empresaSel, setorSel, funcaoSel]);

  // Versões diferentes do questionário não entram na mesma média: só a versão
  // exibida é pontuada, com a estrutura dela.
  const pv = useRespostasPorVersao(filtradasTodas);
  const filtradas = pv.respostas;
  const dimensoes = useMemo(() => {
    if (modoAgregado && resumosSel.length > 0) {
      return resumosSel[0].dimensoes as unknown as Dimension[];
    }
    return pv.dimensoes;
  }, [modoAgregado, resumosSel, pv.dimensoes]);

  // Perfil técnico: domínios de RISCO do catálogo da AEP (Saúde, satisfação e
  // canal seguro ficam fora), criticidade pelo mesmo motor do PDF
  // (dominiosDoGrupo) e Ofensivos em sigilo quando há relato.
  const colunasRisco = useMemo(() => {
    const doInstrumento = new Set(
      dimensoes.flatMap((d) =>
        d.questions.map((q) => enquadrarItem(d.id, q)?.dominio).filter(Boolean),
      ),
    );
    return Object.entries(DOMINIO_TITULO)
      .filter(([id]) => doInstrumento.has(id))
      .map(([id, titulo]) => ({ id, titulo }));
  }, [dimensoes]);
  // Percentual de ofensivos por grupo identifica a origem do relato.
  const sigiloOfensivos = true;
  const colunasTabela = modoAgregado
    ? dimensoes.map((d) => ({ id: d.id, titulo: d.title.split(" ")[0] }))
    : colunasRisco;
  const indicadoresDescritivos = useMemo(
    () => (modoAgregado ? [] : indicadoresDeRespostas(filtradas, dimensoes)),
    [modoAgregado, filtradas, dimensoes],
  );

  const dimChart = useMemo(() => {
    if (modoAgregado) {
      return dimensoes.map((d) => {
        const items = resumosSel
          .map((r) => r.aggGeral.find((a) => a.dimId === d.id))
          .filter((a): a is NonNullable<typeof a> => !!a && a.n > 0);
        const totalPesos = items.reduce((s, a) => s + a.n, 0);
        if (!totalPesos) return naoMedido(d);
        const avg = Math.round(items.reduce((s, a) => s + a.score * a.n, 0) / totalPesos);
        const r = triagemDaDimensao(d, avg);
        return {
          name: d.title.split(" ")[0],
          score: avg as number | null,
          label: r.label,
          faixa: r.status,
          fill: r.color,
        };
      });
    }
    const porDominio = dominiosDoGrupo(filtradas, dimensoes);
    return colunasRisco.map(({ id, titulo }) => {
      const nome = titulo.split(" ")[0];
      const d = porDominio.find((x) => x.dominio === id);
      if (!d)
        return {
          name: nome,
          score: null,
          label: "Não medido",
          faixa: "Não medido",
          fill: "#9ca3af",
        };
      const pct = Math.round(d.criticidade);
      const c = criticidadeFromScorePct(pct);
      return {
        name: nome,
        score: pct as number | null,
        label: `Triagem ${c.label}`,
        faixa: `Triagem ${c.label}`,
        fill: c.color,
      };
    });
  }, [modoAgregado, resumosSel, filtradas, dimensoes, colunasRisco]);

  // Domínio não medido (score null) fica fora do "maior percentual" e da média.
  const dimMedidas = dimChart.filter((d): d is typeof d & { score: number } => d.score !== null);
  const piorDim = [...dimMedidas].sort((a, b) => b.score - a.score)[0];
  const mediaGeral = dimMedidas.length
    ? Math.round(dimMedidas.reduce((a, b) => a + b.score, 0) / dimMedidas.length)
    : 0;

  // Breakdown por setor
  const porSetor = useMemo(() => {
    if (modoAgregado) {
      const out: LinhaAgregada[] = [];
      for (const res of resumosSel) {
        const setoresFiltrados =
          setorSel === ALL
            ? res.setoresColetivos
            : res.setoresColetivos.filter((s) => s.setor === setorSel);
        for (const s of setoresFiltrados) {
          const porDim = s.porDim.map((d) =>
            d.dimId === "ofensivos"
              ? { id: d.dimId, score: null, sigilo: true }
              : { id: d.dimId, score: d.score },
          );
          const medidos = porDim
            .map((p) => p.score)
            .filter((v): v is number => typeof v === "number");
          const media = medidos.length
            ? Math.round(medidos.reduce((a, b) => a + b, 0) / medidos.length)
            : 0;
          out.push({
            chave: resumosSel.length > 1 ? `${res.empresa.nome} — ${s.setor}` : s.setor,
            n: s.n,
            media,
            porDim,
          });
        }
      }
      return out.sort((a, b) => b.media - a.media);
    }
    return agregarPor(
      filtradas,
      dimensoes,
      colunasRisco,
      true,
      (r) => r.setor || "(sem setor)",
      ROTULO_DEMAIS_SETORES,
      false,
    );
  }, [modoAgregado, resumosSel, setorSel, filtradas, dimensoes, colunasRisco, sigiloOfensivos]);

  const porFuncao = useMemo(
    () =>
      modoAgregado
        ? []
        : agregarPor(
            filtradas,
            dimensoes,
            colunasRisco,
            sigiloOfensivos,
            (r) => r.cargo || "(sem função)",
            ROTULO_DEMAIS_FUNCOES,
          ),
    [modoAgregado, filtradas, dimensoes, colunasRisco, sigiloOfensivos],
  );

  // Distribuição por dimensão (donut + barras)
  const distrib = useMemo(() => {
    const total = dimChart.reduce((a, b) => a + (b.score ?? 0), 0) || 1;
    return dimChart.map((d) => ({
      ...d,
      pct: d.score === null ? null : Math.round((d.score / total) * 100),
    }));
  }, [dimChart]);

  // Histórico últimos 6 meses
  const historico = useMemo(() => {
    const now = new Date();
    const months: { name: string; key: string }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({
        name: d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", ""),
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      });
    }
    return months.map((m) => ({
      name: m.name,
      // Mesmo recorte de empresa/GES/função dos cards e tabelas.
      respostas: filtradasTodas.filter(
        (r) => ((r as any).criadoEm ?? (r as any).created_at ?? "").slice(0, 7) === m.key,
      ).length,
    }));
  }, [filtradasTodas]);

  const sparkRespostas = historico.map((h) => ({ x: h.name, y: h.respostas }));

  // Cards do topo seguem o mesmo filtro de empresa que gráficos e tabelas.
  const denunciasSel =
    empresaSel === ALL ? denuncias : denuncias.filter((d) => d.codigo_empresa === empresaSel);
  const totalDenuncias = denunciasSel.length;
  const denunciasMes = denunciasSel.filter((d) => {
    const dt = new Date(d.created_at);
    const now = new Date();
    return dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth();
  }).length;

  // Novos KPIs operacionais
  const campanhasAtivas = useMemo(() => {
    const idSel = empresas.find((e) => e.codigo === empresaSel)?.id;
    return campanhas.filter(
      (c) => statusVigencia(c) === "ativa" && (empresaSel === ALL || c.empresa_id === idSel),
    ).length;
  }, [campanhas, empresas, empresaSel]);
  const gesAvaliados = useMemo(() => {
    if (modoAgregado) {
      return resumosSel.reduce((acc, r) => acc + r.setoresAvaliadosCount, 0);
    }
    const set = new Set<string>();
    filtradas.forEach((r) => {
      if (r.setor) set.add(`${r.codigoEmpresa}::${r.setor}`);
    });
    return set.size;
  }, [modoAgregado, resumosSel, filtradas]);
  const pendenciasCriticas = useMemo(() => {
    if (modoAgregado) return 0;
    // Respostas sem função vinculada (bloqueia AEP) — principal pendência crítica do sistema
    return filtradas.filter((r) => !r.cargo || String(r.cargo).trim() === "").length;
  }, [modoAgregado, filtradas]);

  // Próximo passo: o que fazer agora, a partir dos mesmos números da tela.
  const setoresAlto = porSetor.filter(
    (r) =>
      !gesAvaliacaoQualitativa(r.n) &&
      r.porDim.some((p) => !p.sigilo && p.score !== null && p.score >= 80),
  ).length;
  const semRespostas = modoAgregado ? resumosSel.length === 0 : pv.contagem.total === 0;
  const proximoPasso: { texto: string; acao: string; to: string } = semRespostas
    ? campanhasAtivas === 0
      ? {
          texto: "Nenhuma resposta ainda. Crie uma campanha para gerar o link do questionário.",
          acao: "Criar campanha",
          to: "/admin/campanhas",
        }
      : {
          texto:
            "A campanha está aberta, mas ainda não há respostas. Envie o link aos trabalhadores.",
          acao: "Ver campanhas",
          to: "/admin/campanhas",
        }
    : setoresAlto > 0
      ? {
          texto: `${setoresAlto} ${setoresAlto === 1 ? "setor está" : "setores estão"} com resultado alto em algum tema. Defina as medidas de controle.`,
          acao: "Definir medidas",
          to: "/admin/medidas-controle",
        }
      : {
          texto: "Os resultados estão prontos. Gere o relatório AEP para o PGR.",
          acao: "Gerar relatório",
          to: "/admin/relatorio",
        };

  const empresaNome =
    empresaSel === ALL
      ? "Todas as empresas"
      : (empresas.find((e) => e.codigo === empresaSel)?.nome ?? empresaSel);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Visão geral"
        description={`${empresaNome} · riscos psicossociais consolidados a partir das respostas coletadas`}
      />

      <AvisoVersaoQuestionario pv={pv} />

      {dados && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="py-4 flex flex-col sm:flex-row sm:items-center gap-3">
            <ArrowRightCircle className="h-6 w-6 text-primary shrink-0" aria-hidden />
            <div className="flex-1">
              <div className="text-xs font-medium text-primary">Próximo passo</div>
              <p className="text-sm">{proximoPasso.texto}</p>
            </div>
            <Button asChild size="sm" className="shrink-0">
              <Link to={proximoPasso.to}>{proximoPasso.acao}</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {erroPainel && !dados && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="pt-6 space-y-3">
            <p className="text-sm font-medium text-destructive">
              Não foi possível carregar o painel: {erroPainel}
            </p>
            <Button size="sm" variant="outline" onClick={() => void recarregarPainel()}>
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Filtros: os três recortes juntos, numa barra só */}
      <Card>
        <CardContent className="py-4 grid gap-3 sm:grid-cols-3">
          <div>
            <Label htmlFor="filtro-empresa">Empresa</Label>
            <Select
              value={empresaSel}
              onValueChange={(v) => {
                setEmpresaSel(v);
                setSetorSel(ALL);
                setFuncaoSel(ALL);
              }}
            >
              <SelectTrigger id="filtro-empresa">
                <SelectValue placeholder="Todas as empresas" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Todas as empresas</SelectItem>
                {empresas.map((e) => (
                  <SelectItem key={e.codigo} value={e.codigo}>
                    {e.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="filtro-setor">GES / Setores</Label>
            <Select
              value={setorSel}
              onValueChange={(v) => {
                setSetorSel(v);
                setFuncaoSel(ALL);
              }}
            >
              <SelectTrigger id="filtro-setor">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Todos</SelectItem>
                {setoresDisp.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="filtro-funcao">Função</Label>
            <Select value={funcaoSel} onValueChange={setFuncaoSel}>
              <SelectTrigger id="filtro-funcao">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Todas</SelectItem>
                {funcoesDisp.map((f) => (
                  <SelectItem key={f} value={f}>
                    {f}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Indicadores. Antes eram duas fileiras com estilos diferentes, e quatro
          dos cinco minigráficos coloridos eram inventados: a curva de empresas e
          a de denúncias multiplicavam o total atual por um fator fixo, e
          "Relatórios salvos" mostrava value={0} para todo cliente. Ficam só
          números que o sistema realmente mede. */}
      {(() => {
        const isConsultor = account?.accountType === "consultor";
        const temSigiloAgregado = modoAgregado && resumosSel.some((r) => r.temSetorSigilo);
        const totalEmpresas = empresas.length;
        const totalAvaliacoesRaw = account ? account.avaliacoesUsadas : respostas.length;
        const totalAvaliacoes = temSigiloAgregado ? "Sigilo (< 3)" : totalAvaliacoesRaw;
        // Restantes = quota do ciclo no entitlement (não profiles.plan_id).
        const restantes =
          !temSigiloAgregado && ent && temUsoParaMostrar(ent) ? ent.respostasRestantes : null;
        return (
          <div className="grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
            <KpiCard
              carregando={carregando && !dados}
              icon={FileText}
              label="Avaliações realizadas"
              value={totalAvaliacoes}
              hint={
                // Uso do plano é da conta inteira: com empresa filtrada, dizer isso.
                empresaSel !== ALL
                  ? "Total da conta (todas as empresas)"
                  : restantes != null
                    ? `${restantes} restantes no ciclo`
                    : undefined
              }
            />
            {!isConsultor && (
              <KpiCard
                carregando={carregando && !dados}
                icon={Building2}
                label="Empresas"
                value={totalEmpresas}
              />
            )}
            <KpiCard
              carregando={carregando && !dados}
              icon={Megaphone}
              label="Campanhas ativas"
              value={campanhasAtivas}
              hint="Em vigência hoje"
            />
            <KpiCard
              carregando={carregando && !dados}
              icon={Layers}
              label="GES avaliados"
              value={gesAvaliados}
              hint="Setores com respostas"
            />
            {/* O módulo de planos ainda não existe: "—", não um 0 que parece medido. */}
            <KpiCard
              carregando={carregando && !dados}
              icon={ListChecks}
              label="Planos de ação"
              value={<span className="text-muted-foreground">—</span>}
              hint="Módulo em desenvolvimento"
            />
            <KpiCard
              carregando={carregando && !dados}
              icon={MessageSquareWarning}
              tone={totalDenuncias > 0 ? "warning" : "default"}
              label="Denúncias"
              value={totalDenuncias}
              hint={denunciasMes > 0 ? `${denunciasMes} este mês` : "Nenhuma este mês"}
            />
            <KpiCard
              carregando={carregando && !dados}
              icon={AlertTriangle}
              tone={pendenciasCriticas > 0 ? "warning" : "default"}
              label="Respostas sem função"
              value={pendenciasCriticas}
              hint={pendenciasCriticas > 0 ? "Vincule para pontuar" : "Tudo vinculado"}
            />
          </div>
        );
      })()}

      {/* Enquanto carrega, gráficos e tabelas dão lugar ao esqueleto: antes
          apareciam "Sem dados." e zeros que pareciam resultado. */}
      {carregando && !dados ? (
        <SkeletonPainel kpis={0} />
      ) : (
        <>
          {/* Distribuição por dimensão + Histórico */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="overflow-hidden">
              <CardContent className="pt-6">
                <div className="flex items-start justify-between gap-4 mb-4">
                  <div>
                    <h2 className="text-lg font-semibold tracking-tight">
                      Distribuição por domínio de risco
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Peso relativo de cada domínio de risco (mesmo cálculo da AEP)
                    </p>
                  </div>
                </div>
                {(!modoAgregado && filtradas.length === 0) ||
                (modoAgregado && dimChart.every((d) => !d.score)) ? (
                  <p className="text-sm text-muted-foreground py-12 text-center">Sem dados.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <div className="h-56 relative">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={distrib}
                            dataKey="score"
                            nameKey="name"
                            innerRadius={55}
                            outerRadius={85}
                            paddingAngle={2}
                            stroke="none"
                          >
                            {distrib.map((d, i) => (
                              <Cell key={i} fill={d.fill} />
                            ))}
                          </Pie>
                          <Tooltip formatter={(v) => [v == null ? "—" : `${v}%`, "Criticidade"]} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="absolute inset-0 grid place-items-center pointer-events-none">
                        <div className="text-center">
                          <div className="text-3xl font-extrabold tracking-tight">
                            {modoAgregado ? "≥ 3" : filtradas.length}
                          </div>
                          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {modoAgregado ? "grupos coletivos" : "respostas"}
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="space-y-2.5">
                      {distrib.map((d) => (
                        <div key={d.name}>
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ background: d.fill }}
                              />
                              <span className="font-medium">{d.name}</span>
                            </span>
                            <span
                              className={
                                d.pct === null
                                  ? "text-muted-foreground"
                                  : "font-semibold tabular-nums"
                              }
                              title={d.pct === null ? "Não medido: nenhuma resposta" : undefined}
                            >
                              {d.pct === null ? "—" : `${d.pct}%`}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${d.pct ?? 0}%`, background: d.fill }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6">
                <div className="flex items-start justify-between gap-4 mb-4">
                  <div>
                    <h2 className="text-lg font-semibold tracking-tight">
                      Histórico de avaliações
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">Últimos 6 meses</p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ background: "var(--primary)" }}
                    />{" "}
                    Avaliações realizadas
                  </span>
                </div>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={historico}>
                      <defs>
                        <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.95} />
                          <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.4} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="var(--border)"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="name"
                        tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          background: "var(--card)",
                          border: "1px solid var(--border)",
                          borderRadius: 8,
                        }}
                      />
                      <Bar dataKey="respostas" fill="url(#barGrad)" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Risco por dimensão */}
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">Risco médio por domínio</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Criticidade por domínio de risco (mesmo cálculo da AEP) · Saúde, satisfação e
                    canal seguro ficam nos indicadores complementares
                  </p>
                </div>
                {/* Antes: "Crítico: <maior dimensão>" sempre, mesmo com 20%. Agora diz
                só o que é: a dimensão de maior percentual e a faixa dela. */}
                {piorDim?.score ? (
                  <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-secondary text-foreground font-medium">
                    <AlertTriangle className="h-3.5 w-3.5" /> Maior percentual: {piorDim.name} •{" "}
                    {piorDim.score}% ({piorDim.faixa})
                  </span>
                ) : null}
              </div>
              {(!modoAgregado && filtradas.length === 0) ||
              (modoAgregado && dimChart.every((d) => !d.score)) ? (
                <p className="text-sm text-muted-foreground py-12 text-center">
                  Sem respostas para o filtro selecionado.
                </p>
              ) : funcaoSel !== ALL &&
                !modoAgregado &&
                gesAvaliacaoQualitativa(filtradas.length) ? (
                <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded p-4 text-center">
                  O filtro selecionado isola menos de 3 respostas. Resultados quantitativos
                  suprimidos para impedir identificação indireta.
                </p>
              ) : (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dimChart}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="var(--border)"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="name"
                        tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          background: "var(--card)",
                          border: "1px solid var(--border)",
                          borderRadius: 8,
                          color: "var(--foreground)",
                        }}
                        formatter={(v, _n, item) => [
                          v == null
                            ? "—"
                            : `${v}% — ${(item?.payload as { label?: string })?.label ?? ""}`,
                          "Risco",
                        ]}
                      />
                      <Bar dataKey="score" radius={[8, 8, 0, 0]}>
                        {dimChart.map((d, i) => (
                          <Cell key={i} fill={d.fill} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Descritivos fora do risco (mesmo texto da seção 03 do PDF). */}
          {indicadoresDescritivos.length > 0 && (
            <div className="rounded-lg border border-dashed bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">Indicadores complementares</span>{" "}
              (descritivos; não entram no cálculo de risco): {indicadoresDescritivos.join(" · ")}.
            </div>
          )}

          {/* Lado a lado só em telas largas: em 1280–1440 cada tabela ficava com
          metade da largura e as últimas dimensões sumiam numa rolagem interna. */}
          <div className="grid gap-6 2xl:grid-cols-2">
            <BreakdownCard
              titulo="Triagem por GES / Setores"
              dados={porSetor}
              colunas={colunasTabela}
              ocultarNomesSigilo={false}
              protegerAmostraPequena={false}
            />
            <BreakdownCard
              titulo="Triagem por Função"
              dados={porFuncao}
              colunas={colunasTabela}
              ocultarNomesSigilo={true}
            />
          </div>
        </>
      )}
    </div>
  );
}

/** Domínio sem nenhuma resposta: cinza neutro, sem número (não é 0% de risco). */
function naoMedido(d: Dimension) {
  return {
    name: d.title.split(" ")[0],
    score: null as number | null,
    label: "Não medido",
    faixa: "Não medido",
    fill: "#9ca3af",
  };
}

type LinhaAgregada = {
  chave: string;
  n: number;
  media: number;
  /** `null` = domínio sem nenhuma resposta no grupo (não medido, não é 0%). */
  porDim: { id: string; score: number | null; sigilo?: boolean }[];
};

function agregarPor(
  respostas: Resposta[],
  dimensoes: Dimension[],
  colunas: { id: string; titulo: string }[],
  sigiloOfensivos: boolean,
  pickKey: (r: Resposta) => string,
  rotuloAgrupados: string,
  agruparPequenos = true,
): LinhaAgregada[] {
  const buckets = new Map<string, Resposta[]>();
  respostas.forEach((r) => {
    const k = pickKey(r);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k)!.push(r);
  });
  const linhas: LinhaAgregada[] = [];
  // Setores ficam cada um na própria linha. Funções pequenas continuam agrupadas.
  const grupos = agruparPequenos
    ? agruparGruposPequenos(buckets, rotuloAgrupados)
    : [...buckets.entries()].map(([chave, itens]) => ({ chave, itens, agrupados: undefined }));
  grupos.forEach(({ chave, itens: arr }) => {
    // Mesmo motor do PDF (seção 03): criticidade por domínio do catálogo.
    const doms = dominiosDoGrupo(arr, dimensoes);
    const porDim = colunas.map(({ id }) => {
      if (id === "ofensivos" && sigiloOfensivos) return { id, score: null, sigilo: true };
      const d = doms.find((x) => x.dominio === id);
      return { id, score: d ? Math.round(d.criticidade) : null };
    });
    // Média só dos domínios medidos: um domínio sem resposta não é 0% de risco.
    const medidos = porDim.map((p) => p.score).filter((v): v is number => v !== null);
    const media = medidos.length
      ? Math.round(medidos.reduce((a, b) => a + b, 0) / medidos.length)
      : 0;
    linhas.push({ chave, n: arr.length, media, porDim });
  });
  return linhas.sort(
    (a, b) =>
      Number(ehGrupoAgrupado(a.chave)) - Number(ehGrupoAgrupado(b.chave)) || b.media - a.media,
  );
}

function BreakdownCard({
  titulo,
  dados,
  colunas,
  ocultarNomesSigilo,
  protegerAmostraPequena = true,
}: {
  titulo: string;
  dados: LinhaAgregada[];
  colunas: { id: string; titulo: string }[];
  ocultarNomesSigilo: boolean;
  protegerAmostraPequena?: boolean;
}) {
  const coletivos = protegerAmostraPequena
    ? dados.filter((r) => !gesAvaliacaoQualitativa(r.n))
    : dados;
  const sigilosos = protegerAmostraPequena ? dados.filter((r) => gesAvaliacaoQualitativa(r.n)) : [];
  return (
    <Card>
      <CardContent className="pt-6">
        <h2 className="font-semibold mb-4">{titulo}</h2>
        {dados.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">Sem dados.</p>
        ) : (
          <>
            {/* Celular: um cartão por grupo, com o nome completo de cada domínio */}
            <ul className="space-y-3 md:hidden">
              {coletivos.map((row) => (
                <li key={row.chave} className="rounded-lg border p-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-medium text-sm leading-snug">{row.chave}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      N {row.n} · média {row.media}%
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
                    {row.porDim.map((p, i) => {
                      const nome = colunas[i]?.titulo ?? p.id;
                      if (p.sigilo || p.score === null) {
                        return (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="truncate text-muted-foreground">{nome}</span>
                            <span className="text-muted-foreground">
                              {p.sigilo ? "sigilo" : "—"}
                            </span>
                          </div>
                        );
                      }
                      const t = criticidadeFromScorePct(p.score);
                      return (
                        <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate">{nome}</span>
                          <span
                            className="inline-flex px-1.5 py-0.5 rounded font-medium tabular-nums"
                            style={{ background: t.color, color: t.texto }}
                          >
                            {p.score}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </li>
              ))}
              {sigilosos.length > 0 && (
                <li className="rounded-lg border bg-muted/20 p-3 text-xs text-muted-foreground italic">
                  {ocultarNomesSigilo
                    ? "Existem grupos com menos de 3 respostas protegidos por sigilo."
                    : `${sigilosos.map((r) => r.chave).join(", ")}: menos de 3 respostas, resultados omitidos por sigilo.`}
                </li>
              )}
            </ul>
            <div className="hidden md:block">
              <Table scrollLabel={titulo}>
                <TableHeader>
                  <TableRow>
                    <TableHead>Grupo</TableHead>
                    <TableHead className="text-center">N</TableHead>
                    <TableHead className="text-center">Média</TableHead>
                    {colunas.map((c) => (
                      <TableHead key={c.id} className="text-center text-xs" title={c.titulo}>
                        {c.titulo.split(" ")[0]}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {coletivos.map((row) => (
                    <TableRow key={row.chave}>
                      <TableCell className="font-medium text-sm">{row.chave}</TableCell>
                      <TableCell className="text-center text-sm">{row.n}</TableCell>
                      <TableCell className="text-center text-xs font-medium tabular-nums">
                        {row.media}%
                      </TableCell>
                      {row.porDim.map((p) => {
                        if (p.sigilo) {
                          return (
                            <TableCell
                              key={p.id}
                              className="text-center text-xs text-muted-foreground"
                              title="Houve relato de comportamento ofensivo: percentual por grupo omitido por sigilo"
                            >
                              sigilo
                            </TableCell>
                          );
                        }
                        if (p.score === null) {
                          return (
                            <TableCell
                              key={p.id}
                              className="text-center text-xs text-muted-foreground"
                              title="Não medido: nenhuma resposta neste domínio"
                            >
                              —
                            </TableCell>
                          );
                        }
                        const t = criticidadeFromScorePct(p.score);
                        return (
                          <TableCell key={p.id} className="text-center">
                            <span
                              className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium"
                              style={{ background: t.color, color: t.texto }}
                              title={`${p.score}% — Triagem ${t.label} (P×S pendente em campo)`}
                            >
                              {p.score}
                            </span>
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                  {!ocultarNomesSigilo &&
                    sigilosos.map((row) => (
                      <TableRow key={row.chave} className="bg-muted/20">
                        <TableCell className="font-medium text-sm">{row.chave}</TableCell>
                        <TableCell className="text-center text-xs text-muted-foreground">
                          &lt; 3
                        </TableCell>
                        <TableCell
                          colSpan={1 + colunas.length}
                          className="text-xs text-muted-foreground italic"
                        >
                          Amostra protegida por sigilo (&lt; 3 respostas) — resultados quantitativos
                          omitidos; avaliar qualitativamente em campo.
                        </TableCell>
                      </TableRow>
                    ))}
                  {ocultarNomesSigilo && sigilosos.length > 0 && (
                    <TableRow className="bg-muted/20">
                      <TableCell className="font-medium text-sm">
                        Grupos omitidos por sigilo
                      </TableCell>
                      <TableCell className="text-center text-xs text-muted-foreground">
                        &lt; 3
                      </TableCell>
                      <TableCell
                        colSpan={1 + colunas.length}
                        className="text-xs text-muted-foreground italic"
                      >
                        Existem grupos com menos de 3 respostas protegidos nesta visão gerencial;
                        encaminhamento técnico SST para avaliação qualitativa em campo.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
