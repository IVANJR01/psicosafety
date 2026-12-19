import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  criticidadeFromScorePct,
  NOTA_TRIAGEM_PRELIMINAR,
} from "@/lib/empresa-stats";
import type { Nivel } from "@/lib/risco-matriz";
import { useResumoGerencialEmpresa } from "@/lib/use-resumo-empresa";
import { AvisoResumoEmpresa } from "@/components/AvisoResumoEmpresa";

export const Route = createFileRoute("/empresa/classificacao")({
  head: () => ({
    meta: [{ title: "Classificação de Risco | Portal" }, { name: "robots", content: "noindex" }],
  }),
  component: ClassificacaoEmpresa,
});

const SEV_LABEL: Record<Nivel, string> = {
  1: "Leve",
  2: "Baixa",
  3: "Moderada",
  4: "Alta",
  5: "Crítica",
};

function ClassificacaoEmpresa() {
  const [versaoEscolhida, setVersaoEscolhida] = useState<string | null>(null);
  const { resumo, carregando, erro } = useResumoGerencialEmpresa(versaoEscolhida);

  const aggGeral = resumo?.aggGeral ?? [];
  const setoresColetivos = resumo?.setoresColetivos ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold">Triagem e Parâmetros NR-01</h1>
        <p className="text-sm text-muted-foreground">{NOTA_TRIAGEM_PRELIMINAR}</p>
      </div>

      <AvisoResumoEmpresa
        resumo={resumo}
        carregando={carregando}
        erro={erro}
        onSelecionarVersao={setVersaoEscolhida}
      />

      <Card>
        <CardContent className="pt-6">
          <h2 className="font-semibold mb-3">Visão geral por domínio</h2>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Domínio</TableHead>
                  <TableHead className="w-24 text-right">Criticidade</TableHead>
                  <TableHead>Triagem Psicos.</TableHead>
                  <TableHead>P Ocupacional</TableHead>
                  <TableHead>S Ref. Metodológica</TableHead>
                  <TableHead>Situação P×S</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {aggGeral.map((a) => (
                  <TableRow key={a.dimId}>
                    <TableCell className="font-medium">{a.dimTitle}</TableCell>
                    <TableCell className="text-right font-mono">
                      {a.n > 0 ? `${a.score}%` : "—"}
                    </TableCell>
                    <TableCell>
                      {a.n > 0 ? (
                        <span
                          className="px-2 py-0.5 rounded-full text-xs font-bold"
                          style={{ background: a.criticidade.color, color: a.criticidade.texto }}
                        >
                          {a.criticidade.label} (P{a.probPreliminar} prelim.)
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Sem dados</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {a.n > 0 && a.sevReferencia !== null ? "A definir em campo" : "—"}
                    </TableCell>
                    <TableCell className="text-xs">
                      {a.sevReferencia === null
                        ? "—"
                        : `${a.sevReferencia} — ${SEV_LABEL[a.sevReferencia]} (ref. met. — não atribuído)`}
                    </TableCell>
                    <TableCell className="text-xs">
                      {a.n === 0 ? (
                        <span className="text-muted-foreground">Sem dados</span>
                      ) : a.sevReferencia === null ? (
                        <span className="text-muted-foreground">{a.semClassificacaoRotulo}</span>
                      ) : (
                        <span className="text-amber-800 font-medium">
                          Pendente de avaliação em campo
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {(setoresColetivos.length > 0 || resumo?.temSetorSigilo) && (
        <Card>
          <CardContent className="pt-6">
            <h2 className="font-semibold mb-3">Por GES / Setores</h2>
            <div className="space-y-6">
              {setoresColetivos.map((s) => (
                <div key={s.setor}>
                  <div className="flex items-baseline justify-between mb-2">
                    <h3 className="font-semibold">{s.setor}</h3>
                    <span className="text-xs text-muted-foreground">{s.n} resposta(s)</span>
                  </div>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Domínio</TableHead>
                          <TableHead className="w-24 text-right">Criticidade</TableHead>
                          <TableHead>Triagem Psicos.</TableHead>
                          <TableHead>Situação P×S</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {s.porDim.map((d) => {
                          const crit = criticidadeFromScorePct(d.score);
                          const aggRef = aggGeral.find((a) => a.dimId === d.dimId);
                          const sigilo = d.dimId === "ofensivos";
                          return (
                            <TableRow key={d.dimId}>
                              <TableCell className="font-medium">{d.dimTitle}</TableCell>
                              <TableCell className="text-right font-mono">
                                {sigilo ? "sigilo" : d.n > 0 ? `${d.score}%` : "—"}
                              </TableCell>
                              <TableCell>
                                {sigilo ? (
                                  <span className="text-xs text-muted-foreground">sigilo</span>
                                ) : d.n > 0 ? (
                                  <span
                                    className="px-2 py-0.5 rounded-full text-xs font-bold"
                                    style={{ background: crit.color, color: crit.texto }}
                                  >
                                    {crit.label}
                                  </span>
                                ) : (
                                  <span className="text-xs text-muted-foreground">Sem dados</span>
                                )}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {sigilo
                                  ? "sigilo"
                                  : d.n === 0
                                    ? "Sem dados"
                                    : aggRef?.sevReferencia === null
                                      ? aggRef.semClassificacaoRotulo
                                      : "Pendente de avaliação em campo"}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              ))}
              {resumo?.temSetorSigilo && (
                <div className="rounded-lg border border-amber-200 p-4 bg-amber-50/40">
                  <p className="font-semibold text-xs text-amber-900 mb-1">
                    Setores protegidos por sigilo (&lt; 3 respostas)
                  </p>
                  <p className="text-xs text-amber-900/80">
                    Existem setores/GES com menos de 3 respostas válidas no recorte. Seus nomes,
                    quantidades e resultados quantitativos são omitidos no servidor para preservar o
                    sigilo individual; o encaminhamento para avaliação qualitativa em campo cabe ao
                    responsável técnico de SST.
                  </p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
