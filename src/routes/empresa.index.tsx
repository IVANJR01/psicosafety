import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FileDown, Users, FileText, AlertTriangle, CalendarClock } from "lucide-react";
import {
  criticidadeFromScorePct,
  FAIXAS_CRITICIDADE,
  NOTA_TRIAGEM_PRELIMINAR,
} from "@/lib/empresa-stats";
import { gerarPgrPdfGerencial } from "@/lib/pgr-pdf";
import { useResumoGerencialEmpresa } from "@/lib/use-resumo-empresa";
import { AvisoResumoEmpresa } from "@/components/AvisoResumoEmpresa";
import { toast } from "sonner";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";

export const Route = createFileRoute("/empresa/")({
  head: () => ({
    meta: [{ title: "Dashboard | Portal da Empresa" }, { name: "robots", content: "noindex" }],
  }),
  component: Dashboard,
});

function Dashboard() {
  const [versaoEscolhida, setVersaoEscolhida] = useState<string | null>(null);
  const { resumo, carregando, erro } = useResumoGerencialEmpresa(versaoEscolhida);

  const aggGeral = resumo?.aggGeral ?? [];
  const setoresColetivos = resumo?.setoresColetivos ?? [];

  const distrib = useMemo(
    () =>
      FAIXAS_CRITICIDADE.map((f) => ({
        name: `${f.label} (${f.faixa})`,
        value: aggGeral.filter((a) => a.n > 0 && a.criticidade.label === f.label).length,
        color: f.color,
      })),
    [aggGeral],
  );

  const criticos = aggGeral.filter(
    (a) => a.n > 0 && a.sevReferencia !== null && a.score >= 50,
  ).length;
  const ultima = resumo?.ultimaResposta ? new Date(resumo.ultimaResposta) : null;

  const dimChartData = aggGeral.map((a) => ({
    name: a.dimTitle.length > 18 ? a.dimTitle.slice(0, 17) + "…" : a.dimTitle,
    fullName: a.dimTitle,
    score: a.n > 0 ? a.score : null,
    color: a.criticidade.color,
  }));

  const semDados = !resumo || (resumo.totalRespondentes === 0 && !resumo.temHistoricasSemVersao);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Visão geral dos riscos psicossociais — {resumo?.empresa.nome ?? "Empresa"}
          </p>
        </div>
        <Button
          onClick={() =>
            resumo &&
            gerarPgrPdfGerencial(resumo).catch((e) =>
              toast.error(
                `Não foi possível gerar o PDF: ${e instanceof Error ? e.message : String(e)}`,
              ),
            )
          }
          disabled={!resumo || !resumo.versaoId || aggGeral.length === 0}
        >
          <FileDown className="h-4 w-4 mr-2" /> Baixar PGR (PDF)
        </Button>
      </div>

      <AvisoResumoEmpresa
        resumo={resumo}
        carregando={carregando}
        erro={erro}
        onSelecionarVersao={setVersaoEscolhida}
      />

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <KPI
          icon={<Users className="h-5 w-5" />}
          label="Respondentes"
          value={
            !resumo
              ? "—"
              : resumo.ocultarTotalRespondentes || resumo.totalRespondentes === null
                ? "Sigilo (< 3)"
                : resumo.totalRespondentes
          }
        />
        <KPI
          icon={<FileText className="h-5 w-5" />}
          label="Setores avaliados"
          value={resumo ? resumo.setoresAvaliadosCount : "—"}
        />
        <KPI
          icon={<AlertTriangle className="h-5 w-5" />}
          label="Domínios em atenção (≥ 50%)"
          // Sem o resumo (carregando ou erro) não há o que contar: "—", não 0.
          value={resumo ? criticos : "—"}
          accent={resumo && criticos > 0 ? "text-warning-foreground" : undefined}
        />
        <KPI
          icon={<CalendarClock className="h-5 w-5" />}
          label="Última resposta"
          value={ultima ? ultima.toLocaleDateString("pt-BR") : "—"}
        />
      </div>

      {/* Com erro, o aviso acima já explica; dizer "ainda não há respostas"
          contradiria o erro (as respostas podem existir). */}
      {semDados && !carregando && !erro ? (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-sm text-muted-foreground">
              Ainda não há respostas. Compartilhe o link do questionário com seus colaboradores:
            </p>
            <code className="mt-3 inline-block px-3 py-1.5 rounded-md bg-secondary font-mono text-sm">
              {typeof window !== "undefined"
                ? `${window.location.origin}/q/${resumo?.empresa.codigo ?? ""}`
                : `/q/${resumo?.empresa.codigo ?? ""}`}
            </code>
          </CardContent>
        </Card>
      ) : (
        resumo && (
          <>
            <div className="grid gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardContent className="pt-6">
                  <h2 className="font-semibold">Criticidade por domínio (0–100%)</h2>
                  <p className="text-xs text-muted-foreground mb-4">{NOTA_TRIAGEM_PRELIMINAR}</p>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={dimChartData}
                        margin={{ top: 5, right: 10, left: -10, bottom: 60 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis
                          dataKey="name"
                          angle={-25}
                          textAnchor="end"
                          interval={0}
                          fontSize={11}
                        />
                        <YAxis domain={[0, 100]} fontSize={11} />
                        <Tooltip
                          formatter={(v) => [v == null ? "Sem dados" : `${v}%`, "Criticidade"]}
                          labelFormatter={(_, p) => (p?.[0]?.payload as any)?.fullName ?? ""}
                        />
                        <Bar dataKey="score" radius={[4, 4, 0, 0]}>
                          {dimChartData.map((d, i) => (
                            <Cell key={i} fill={d.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-6">
                  <h2 className="font-semibold mb-4">
                    Domínios por faixa de triagem (criticidade)
                  </h2>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={distrib}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          outerRadius={70}
                          label={(p: { value?: number }) => (p.value ? String(p.value) : "")}
                          labelLine={false}
                          legendType="circle"
                        >
                          {distrib.map((d, i) => (
                            <Cell key={i} fill={d.color} />
                          ))}
                        </Pie>
                        <Tooltip />
                        <Legend itemSorter={null} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-semibold">Heatmap — Setor × Dimensão</h2>
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/empresa/classificacao">Ver triagem e parâmetros completos</Link>
                  </Button>
                </div>
                <div
                  className="overflow-x-auto"
                  tabIndex={0}
                  role="region"
                  aria-label="Heatmap por setor e dimensão"
                >
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b">
                        <th className="text-left p-2 font-semibold">Setor</th>
                        <th className="p-2">n</th>
                        {aggGeral.map((a) => (
                          <th key={a.dimId} className="p-2 font-medium" style={{ minWidth: 70 }}>
                            {a.dimTitle.split(" ")[0]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {setoresColetivos.map((s) => (
                        <tr key={s.setor} className="border-b">
                          <td className="p-2 font-medium">{s.setor}</td>
                          <td className="p-2 text-center text-muted-foreground">{s.n}</td>
                          {s.porDim.map((d) => (
                            <td key={d.dimId} className="p-1 text-center">
                              {d.dimId === "ofensivos" ? (
                                <div
                                  className="rounded px-2 py-1.5 bg-secondary text-muted-foreground"
                                  title="Comportamentos ofensivos: percentual por setor omitido por sigilo"
                                >
                                  sigilo
                                </div>
                              ) : d.n > 0 ? (
                                (() => {
                                  const c = criticidadeFromScorePct(d.score);
                                  return (
                                    <div
                                      className="rounded px-2 py-1.5 font-bold"
                                      style={{ background: c.color, color: c.texto }}
                                      title={`${d.dimTitle}: ${d.score}% — Triagem ${c.label} (P×S pendente em campo)`}
                                    >
                                      {d.score}%
                                    </div>
                                  );
                                })()
                              ) : (
                                <div
                                  className="rounded px-2 py-1.5 bg-secondary text-muted-foreground"
                                  title={`${d.dimTitle}: sem dados`}
                                >
                                  —
                                </div>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                      {setoresColetivos.length === 0 && (
                        <tr>
                          <td
                            colSpan={2 + aggGeral.length}
                            className="p-4 text-center text-xs text-muted-foreground"
                          >
                            Nenhum setor com respostas nesta visão gerencial.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {resumo.temSetorSigilo && (
                  <p className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                    Existem setores/GES com menos de 3 respostas válidas no recorte. Por sigilo e
                    proteção contra identificação indireta, seus nomes, quantidades e resultados são
                    omitidos no servidor e encaminhados ao responsável técnico de SST para avaliação
                    qualitativa em campo.
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
                  {FAIXAS_CRITICIDADE.map((f) => (
                    <Legenda
                      key={f.label}
                      cor={f.color}
                      label={`${f.faixa} ${f.label} (triagem)`}
                    />
                  ))}
                  <span>— sem dados</span>
                </div>
              </CardContent>
            </Card>
          </>
        )
      )}
    </div>
  );
}

function KPI({
  icon,
  label,
  value,
  accent,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | string;
  accent?: string;
}) {
  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex items-center justify-between text-muted-foreground">
          <span className="text-xs uppercase font-semibold">{label}</span>
          {icon}
        </div>
        <div className={`text-2xl font-bold mt-2 ${accent ?? ""}`}>{value}</div>
      </CardContent>
    </Card>
  );
}

function Legenda({ cor, label }: { cor: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block h-3 w-3 rounded" style={{ background: cor }} />
      {label}
    </span>
  );
}
