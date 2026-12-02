import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { MTE_MAPA } from "@/lib/exports/aep-data";

export const Route = createFileRoute("/fatores-de-risco")({
  head: () => ({
    meta: [
      { title: "Fatores de riscos psicossociais | PSICOSAFETY" },
      {
        name: "description",
        content:
          "Os 13 perigos do Guia de Fatores de Riscos Psicossociais do MTE, com as possíveis consequências e as situações em que aparecem no trabalho.",
      },
    ],
  }),
  component: Fatores,
});

// A lista vem de MTE_MAPA — a mesma que monta o inventário do relatório AEP.
// Antes esta página tinha seis "fatores" próprios e citava agravos (estresse,
// esgotamento, depressão) que não estão na listagem oficial do Guia.
function Fatores() {
  return (
    <div className="container mx-auto px-5 sm:px-6 py-12 md:py-16">
      <div className="max-w-3xl">
        <h1 className="text-3xl md:text-4xl font-semibold tracking-tight">
          Fatores de riscos psicossociais
        </h1>
        <p className="mt-4 text-lg text-muted-foreground">
          Decorrem da organização e da gestão do trabalho. O Guia de Fatores de Riscos Psicossociais
          do MTE lista {MTE_MAPA.length} perigos, com a possível consequência de cada um. São estes
          que a plataforma usa no inventário do relatório.
        </p>
      </div>

      <div className="mt-10 overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
            <tr>
              <th className="font-medium px-4 py-3 w-8">#</th>
              <th className="font-medium px-4 py-3">Perigo (Guia MTE)</th>
              <th className="font-medium px-4 py-3">Possível consequência (Guia MTE)</th>
              <th className="font-medium px-4 py-3 hidden md:table-cell">
                Situações observadas no trabalho
              </th>
            </tr>
          </thead>
          <tbody>
            {MTE_MAPA.map((f, i) => (
              <tr key={f.perigo} className="border-t align-top">
                <td className="px-4 py-3 tabular-nums text-muted-foreground">{i + 1}</td>
                <td className="px-4 py-3 font-medium">{f.perigo}</td>
                <td className="px-4 py-3">{f.consequencia}</td>
                <td className="px-4 py-3 text-muted-foreground hidden md:table-cell">{f.agente}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Perigo e consequência transcritos do Guia MTE. A coluna de situações é descritiva, para
        orientar a identificação em campo.
      </p>

      <Link
        to="/como-funciona"
        className="mt-8 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
      >
        Como a avaliação é feita <ArrowRight className="h-4 w-4" />
      </Link>
    </div>
  );
}
