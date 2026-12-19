import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FileDown, ShieldCheck, FileText, BarChart3 } from "lucide-react";
import { gerarPgrPdfGerencial } from "@/lib/pgr-pdf";
import { toast } from "sonner";
import { NOTA_TRIAGEM_PRELIMINAR } from "@/lib/empresa-stats";
import { useResumoGerencialEmpresa } from "@/lib/use-resumo-empresa";
import { AvisoResumoEmpresa } from "@/components/AvisoResumoEmpresa";

export const Route = createFileRoute("/empresa/pgr")({
  head: () => ({
    meta: [{ title: "Relatório PGR | Portal da Empresa" }, { name: "robots", content: "noindex" }],
  }),
  component: PgrPage,
});

function PgrPage() {
  const [versaoEscolhida, setVersaoEscolhida] = useState<string | null>(null);
  const { resumo, carregando, erro } = useResumoGerencialEmpresa(versaoEscolhida);

  const aggs = resumo?.aggGeral ?? [];
  const criticos = aggs.filter(
    (a) => a.n > 0 && a.sevReferencia !== null && a.score >= 80,
  ).length;
  const semDadosPontuaveis = !resumo || !resumo.versaoId || aggs.length === 0;

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold">
          Subsídios ao PGR — Triagem Psicossocial
        </h1>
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
          <h2 className="font-semibold mb-4">O relatório inclui</h2>
          <ul className="space-y-3 text-sm">
            <li className="flex gap-3">
              <FileText className="h-5 w-5 text-primary mt-0.5" />
              <div>
                <strong>Capa institucional</strong> com identificação da empresa, período e
                metodologia de triagem.
              </div>
            </li>
            <li className="flex gap-3">
              <BarChart3 className="h-5 w-5 text-primary mt-0.5" />
              <div>
                <strong>Resumo por domínio psicossocial</strong> com criticidade (%) e triagem
                preliminar (P×S pendente de confirmação em campo).
              </div>
            </li>
            <li className="flex gap-3">
              <ShieldCheck className="h-5 w-5 text-primary mt-0.5" />
              <div>
                <strong>Heatmap por GES / Setores (triagem)</strong>, inclusive grupos com 1 ou 2
                respostas. Comportamentos ofensivos seguem sem percentual por setor.
              </div>
            </li>
            <li className="flex gap-3">
              <FileDown className="h-5 w-5 text-primary mt-0.5" />
              <div>
                <strong>Recomendações preliminares para verificação em campo</strong> (prazos e P×S
                definidos no PGR após avaliação ocupacional).
              </div>
            </li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <div className="grid grid-cols-3 gap-4 text-center">
            <div>
              <div className="text-xs text-muted-foreground uppercase">Respondentes</div>
              <div className="text-2xl font-bold">
                {!resumo
                  ? "—"
                  : resumo.ocultarTotalRespondentes || resumo.totalRespondentes === null
                    ? "Sigilo (< 3)"
                    : resumo.totalRespondentes}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground uppercase">Domínios</div>
              <div className="text-2xl font-bold">{aggs.length}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground uppercase">Criticidade Alta (≥ 80%)</div>
              <div className={`text-2xl font-bold ${criticos > 0 ? "text-destructive" : ""}`}>
                {criticos}
              </div>
            </div>
          </div>

          <Button
            className="w-full mt-6 h-12"
            size="lg"
            onClick={() =>
              resumo &&
              gerarPgrPdfGerencial(resumo).catch((e) =>
                toast.error(
                  `Não foi possível gerar o PDF: ${e instanceof Error ? e.message : String(e)}`,
                ),
              )
            }
            disabled={carregando || semDadosPontuaveis}
          >
            <FileDown className="h-5 w-5 mr-2" />
            {carregando
              ? "Carregando consolidação segura…"
              : semDadosPontuaveis
                ? "Sem respostas para gerar o PGR"
                : "Baixar Relatório PGR (PDF)"}
          </Button>
          {semDadosPontuaveis && !carregando && (
            <p className="text-xs text-muted-foreground text-center mt-2">
              {resumo?.temHistoricasSemVersao
                ? "Há apenas respostas históricas, sem versão do questionário identificada. Elas não são pontuadas."
                : "Compartilhe o link do questionário com seus colaboradores para começar."}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
