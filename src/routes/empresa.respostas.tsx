import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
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
import { dimensionRiskScoreOuNulo } from "@/lib/copsoq";
import {
  AvisoVersaoQuestionario,
  CelulaSemVersao,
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

  return (
    <div className="space-y-4">
      <h1 className="text-2xl md:text-3xl font-bold">Respostas anônimas</h1>
      <p className="text-sm text-muted-foreground">
        {todas.length} respondente(s) — dados sem identificação pessoal.
      </p>

      <AvisoVersaoQuestionario pv={pv} />

      <Card>
        <CardContent className="pt-6 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead>
                <TableHead>Setor</TableHead>
                <TableHead>Função</TableHead>
                {dimensoes.map((d) => (
                  <TableHead key={d.id} className="text-right">
                    {d.title.split(" ")[0]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {respostas.length === 0 && historicas.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={3 + dimensoes.length}
                    className="text-center py-12 text-muted-foreground"
                  >
                    Nenhuma resposta ainda.
                  </TableCell>
                </TableRow>
              ) : (
                <>
                  {respostas.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-xs">
                        {new Date(r.criadoEm).toLocaleDateString("pt-BR")}
                      </TableCell>
                      <TableCell>{r.setor || "—"}</TableCell>
                      <TableCell>{r.cargo || "—"}</TableCell>
                      {dimensoes.map((d) => {
                        const v = dimensionRiskScoreOuNulo(d, r.answers);
                        return (
                          <TableCell key={d.id} className="text-right font-mono text-xs">
                            {v === null ? "—" : `${v}%`}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                  {historicas.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-xs">
                        {new Date(r.criadoEm).toLocaleDateString("pt-BR")}
                      </TableCell>
                      <TableCell>{r.setor || "—"}</TableCell>
                      <TableCell>{r.cargo || "—"}</TableCell>
                      <CelulaSemVersao colSpan={Math.max(dimensoes.length, 1)} />
                    </TableRow>
                  ))}
                </>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
