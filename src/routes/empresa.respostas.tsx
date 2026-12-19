import { createFileRoute } from "@tanstack/react-router";
import { SkeletonTabela } from "@/components/ui/skeleton";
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
import { useResumoGerencialEmpresa } from "@/lib/use-resumo-empresa";
import { AvisoResumoEmpresa } from "@/components/AvisoResumoEmpresa";

export const Route = createFileRoute("/empresa/respostas")({
  head: () => ({
    meta: [{ title: "Respostas | Portal da Empresa" }, { name: "robots", content: "noindex" }],
  }),
  component: RespostasEmpresa,
});

function RespostasEmpresa() {
  const [versaoEscolhida, setVersaoEscolhida] = useState<string | null>(null);
  const { resumo, carregando, erro } = useResumoGerencialEmpresa(versaoEscolhida);

  const dimensoes = resumo?.dimensoes ?? [];
  const setoresColetivos = resumo?.setoresColetivos ?? [];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl md:text-3xl font-bold">Consolidação por GES / Setor</h1>
      <p className="text-sm text-muted-foreground">
        Resultados coletivos agregados no servidor. Cada GES aparece com o próprio resultado,
        inclusive com 1 ou 2 respostas. Registros individuais e cargos não são exibidos.
        Comportamentos ofensivos seguem sem percentual por setor.
      </p>

      <AvisoResumoEmpresa
        resumo={resumo}
        carregando={carregando}
        erro={erro}
        onSelecionarVersao={setVersaoEscolhida}
      />

      <Card>
        <CardContent className="pt-6 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>GES / Setor</TableHead>
                <TableHead className="text-right">Respostas</TableHead>
                {dimensoes.map((d) => (
                  <TableHead key={d.id} className="text-right">
                    {d.title.split(" ")[0]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {setoresColetivos.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={2 + dimensoes.length}
                    className="text-center py-12 text-muted-foreground"
                  >
                    {carregando ? (
                      <SkeletonTabela linhas={3} colunas={4} />
                    ) : !resumo ||
                      (resumo.totalRespondentes === 0 && !resumo.temHistoricasSemVersao) ? (
                      "Nenhuma resposta ainda."
                    ) : (
                      "Nenhum GES com respostas nesta visão."
                    )}
                  </TableCell>
                </TableRow>
              ) : (
                setoresColetivos.map((s) => (
                  <TableRow key={s.setor}>
                    <TableCell className="font-medium">{s.setor}</TableCell>
                    <TableCell className="text-right font-mono text-xs">{s.n}</TableCell>
                    {dimensoes.map((d) => {
                      const pd = s.porDim.find((x) => x.dimId === d.id);
                      return (
                        <TableCell key={d.id} className="text-right font-mono text-xs">
                          {d.id === "ofensivos" ? "sigilo" : pd && pd.n > 0 ? `${pd.score}%` : "—"}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {resumo?.temSetorSigilo && (
        <Card className="border-amber-200 bg-amber-50/40">
          <CardContent className="pt-6 text-sm space-y-1">
            <p className="font-semibold text-amber-900">
              Grupos protegidos por sigilo (&lt; 3 respostas)
            </p>
            <p className="text-xs text-amber-900/80">
              Existem setores/GES com menos de 3 respostas válidas no recorte. Seus nomes,
              quantidades, funções e percentuais individuais são omitidos no servidor para impedir
              identificação dos participantes; o encaminhamento técnico para avaliação qualitativa
              em campo compete ao responsável de SST.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
