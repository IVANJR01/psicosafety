import { cn } from "@/lib/utils";

/**
 * Bloco de carregamento. Ocupa o lugar do conteúdo real para a tela não
 * "pular" quando os dados chegam; anima devagar e para com
 * prefers-reduced-motion. Leitores de tela ouvem o `aria-busy` do contêiner.
 */
function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn("rounded-md bg-muted animate-pulse motion-reduce:animate-none", className)}
      {...props}
    />
  );
}

/** Linhas de tabela fictícias enquanto a lista carrega. */
function SkeletonTabela({ linhas = 5, colunas = 4 }: { linhas?: number; colunas?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label="Carregando" className="space-y-3">
      <div className="flex gap-4">
        {Array.from({ length: colunas }, (_, i) => (
          <Skeleton key={i} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: linhas }, (_, l) => (
        <div key={l} className="flex gap-4">
          {Array.from({ length: colunas }, (_, c) => (
            <Skeleton key={c} className={cn("h-8 flex-1", c === 0 && "flex-[2]")} />
          ))}
        </div>
      ))}
      <span className="sr-only">Carregando…</span>
    </div>
  );
}

/** Painel: fileira de indicadores + dois cartões de gráfico. */
function SkeletonPainel({ kpis = 4 }: { kpis?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label="Carregando" className="space-y-6">
      {kpis > 0 && (
        <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
          {Array.from({ length: kpis }, (_, i) => (
            <div key={i} className="rounded-xl border bg-card p-4 space-y-3">
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-7 w-1/3" />
            </div>
          ))}
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="rounded-xl border bg-card p-6 space-y-4">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-48 w-full" />
          </div>
        ))}
      </div>
      <span className="sr-only">Carregando…</span>
    </div>
  );
}

export { Skeleton, SkeletonTabela, SkeletonPainel };
