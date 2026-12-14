import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getCurrentEmpresa, listRespostasEmpresa, type Resposta } from "@/lib/storage";
import { aggregateBySetor } from "@/lib/empresa-stats";
import { gesAvaliacaoQualitativa } from "@/lib/exports/aep-data";
import {
  AvisoVersaoQuestionario,
  useRespostasPorVersao,
} from "@/components/VersaoQuestionario";

export const Route = createFileRoute("/empresa/respostas")({
  head: () => ({
    meta: [{ title: "Respostas | Portal da Empresa" }, { name: "robots", content: "noindex" }],
  }),
  component: RespostasEmpresa,
});

function RespostasEmpresa() {
  const [todas, setTodas] = useState<Resposta[]>([]);

  useEffect(() => {
    (async () => {
      const e = await getCurrentEmpresa();
      if (e) setTodas(await listRespostasEmpresa(e.id));
    })();
  }, []);

  // Respostas da versão exibida, pontuadas com a estrutura dela; as históricas
  // (sem versão) continuam listadas, sem escore.
  const pv = useRespostasPorVersao(todas);
  const respostas = pv.respostas;
  const dimensoes = pv.dimensoes;
  const historicas = pv.respostasSemVersao;

  const setores = useMemo(() => aggregateBySetor(respostas, dimensoes), [respostas, dimensoes]);
  const setoresColetivos = useMemo(
    () => setores.filter((s) => !gesAvaliacaoQualitativa(s.n)),
    [setores],
  );
  const setoresQualitativos = useMemo(
    () => setores.filter((s) => gesAvaliacaoQualitativa(s.n)),
    [setores],
  );

  return (
    <div className="space-y-4">
      <h1 className="text-2xl md:text-3xl font-bold">Consolidação por GES / Setor</h1>
      <p className="text-sm text-muted-foreground">
        Resultados coletivos agregados. Respostas individuais e setores com menos de 3 respostas
        permanecem protegidos por sigilo para impedir identificação dos participantes.
      </p>

      <AvisoVersaoQuestionario pv={pv} />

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
                    {respostas.length === 0 && historicas.length === 0
                      ? "Nenhuma resposta ainda."
                      : "Nenhum GES atingiu o mínimo de 3 respostas para exibição quantitativa coletiva."}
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
                          {pd && pd.n > 0 ? `${pd.score}%` : "—"}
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

      {setoresQualitativos.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/40">
          <CardContent className="pt-6 text-sm space-y-1">
            <p className="font-semibold text-amber-900">
              Setores encaminhados para avaliação qualitativa em campo (&lt; 3 respostas)
            </p>
            <p className="text-xs text-amber-900/80">
              <strong>Setores:</strong> {setoresQualitativos.map((s) => s.setor).join(", ")}. Os
              percentuais e funções individuais foram suprimidos para preservar o anonimato dos
              respondentes.
            </p>
          </CardContent>
        </Card>
      )}

      {historicas.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Há registros históricos sem versão do questionário vinculada; eles não compõem os
          percentuais acima.
        </p>
      )}
    </div>
  );
}
