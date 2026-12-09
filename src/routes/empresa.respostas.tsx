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
import { DIMENSIONS, dimensionRiskScoreOuNulo } from "@/lib/copsoq";
import { MIN_RESPOSTAS_GES } from "@/lib/anonimato";

export const Route = createFileRoute("/empresa/respostas")({
  head: () => ({
    meta: [{ title: "Respostas | Portal da Empresa" }, { name: "robots", content: "noindex" }],
  }),
  component: RespostasEmpresa,
});

function RespostasEmpresa() {
  const [respostas, setRespostas] = useState<Resposta[]>([]);

  useEffect(() => {
    (async () => {
      const e = await getCurrentEmpresa();
      if (e) setRespostas(await listRespostasEmpresa(e.id));
    })();
  }, []);

  // Anonimato: setor ou função com menos de MIN_RESPOSTAS_GES respostas não é
  // mostrado (a linha identificaria a pessoa), e a data vai só até o mês — o dia
  // exato da resposta, junto com setor e função, também identificaria.
  const contagem = useMemo(() => {
    const setor = new Map<string, number>();
    const cargo = new Map<string, number>();
    respostas.forEach((r) => {
      setor.set(r.setor || "", (setor.get(r.setor || "") ?? 0) + 1);
      cargo.set(r.cargo || "", (cargo.get(r.cargo || "") ?? 0) + 1);
    });
    return { setor, cargo };
  }, [respostas]);
  const oculto = (mapa: Map<string, number>, k: string | null | undefined) =>
    (mapa.get(k || "") ?? 0) < MIN_RESPOSTAS_GES;
  const DICA = `Grupo com menos de ${MIN_RESPOSTAS_GES} respostas — oculto para preservar o anonimato`;

  return (
    <div>
      <h1 className="text-2xl md:text-3xl font-bold">Respostas anônimas</h1>
      <p className="text-sm text-muted-foreground">
        {respostas.length} respondente(s) — dados sem identificação pessoal. Setores e funções com
        menos de {MIN_RESPOSTAS_GES} respostas aparecem como "—" e a data mostra só o mês, para que
        nenhuma linha identifique quem respondeu.
      </p>

      <Card className="mt-6">
        <CardContent className="pt-6 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mês</TableHead>
                <TableHead>Setor</TableHead>
                <TableHead>Função</TableHead>
                {DIMENSIONS.map((d) => (
                  <TableHead key={d.id} className="text-right">
                    {d.title.split(" ")[0]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {respostas.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={3 + DIMENSIONS.length}
                    className="text-center py-12 text-muted-foreground"
                  >
                    Nenhuma resposta ainda.
                  </TableCell>
                </TableRow>
              ) : (
                respostas.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-xs">
                      {new Date(r.criadoEm).toLocaleDateString("pt-BR", {
                        month: "2-digit",
                        year: "numeric",
                      })}
                    </TableCell>
                    <TableCell title={oculto(contagem.setor, r.setor) ? DICA : undefined}>
                      {oculto(contagem.setor, r.setor) ? "—" : r.setor || "—"}
                    </TableCell>
                    <TableCell title={oculto(contagem.cargo, r.cargo) ? DICA : undefined}>
                      {oculto(contagem.cargo, r.cargo) ? "—" : r.cargo || "—"}
                    </TableCell>
                    {DIMENSIONS.map((d) => {
                      const v = dimensionRiskScoreOuNulo(d, r.answers);
                      return (
                        <TableCell key={d.id} className="text-right font-mono text-xs">
                          {v === null ? "—" : `${v}%`}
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
    </div>
  );
}
