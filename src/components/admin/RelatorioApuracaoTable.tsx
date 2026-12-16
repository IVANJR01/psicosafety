import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { rotuloTriagemQuestionario } from "@/lib/apuracao-ges";
import { mteParaDimensao } from "@/lib/exports/aep-data";
import {
  type ApuLinha,
  celulasApuracao,
  criticidadeFromScorePct,
  NOTA_TRIAGEM_PRELIMINAR,
} from "@/lib/risco-matriz";

export function RelatorioApuracaoTable({
  titulo,
  linhas,
}: {
  titulo: string;
  linhas: ApuLinha[];
}) {
  return (
    <Card className="overflow-hidden">
      <CardContent className="pt-6">
        <h3 className="font-bold text-primary uppercase tracking-wide text-sm mb-3">{titulo}</h3>
        <RelatorioApuracaoTableInner linhas={linhas} />
      </CardContent>
    </Card>
  );
}

export function RelatorioApuracaoTableInner({ linhas }: { linhas: ApuLinha[] }) {
  if (linhas.every((l) => l.n === 0)) {
    return (
      <p className="text-sm text-muted-foreground py-6 text-center">Sem respostas no recorte.</p>
    );
  }

  return (
    <div className="space-y-2.5">
      {/* Desktop / Impressão: tabela completa de 9 colunas */}
      <div className="hidden md:block print:block overflow-x-auto rounded-lg border">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-primary text-primary-foreground">
              <Th className="w-[13%]">DOMÍNIO</Th>
              <Th className="w-[7%] text-center">
                CRITICIDADE<div className="text-[10px] font-normal opacity-80">(Etapa 1)</div>
              </Th>
              <Th className="w-[14%] text-center">
                TRIAGEM QUESTIONÁRIO<div className="text-[10px] font-normal opacity-80">(não é P×S)</div>
              </Th>
              <Th className="w-[15%]">
                AGENTE / SITUAÇÃO<div className="text-[10px] font-normal opacity-80">(Etapa 2)</div>
              </Th>
              <Th className="w-[14%]">
                FATOR A VERIFICAR<div className="text-[10px] font-normal opacity-80">(Guia MTE)</div>
              </Th>
              <Th className="w-[13%]">
                POSSÍVEL CONSEQUÊNCIA
                <div className="text-[10px] font-normal opacity-80">(ref. Guia MTE)</div>
              </Th>
              <Th className="w-[8%] text-center">
                P OCUP.<div className="text-[10px] font-normal opacity-80">(Etapa 3)</div>
              </Th>
              <Th className="w-[7%] text-center">
                S REF. / CAMPO<div className="text-[10px] font-normal opacity-80">(catálogo)</div>
              </Th>
              <Th className="w-[9%] text-center">CLASSIF. P×S</Th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => {
              const meta = mteParaDimensao(l.dim);
              const c = celulasApuracao(l);
              const crit = criticidadeFromScorePct(l.score);
              const pctCls = c.semRespostas ? "bg-muted text-muted-foreground" : crit.soft;
              return (
                <tr key={l.dim.id} className="border-t align-top">
                  <Td className="font-medium">{l.dim.title}</Td>
                  <Td className="text-center">
                    <span
                      className={`inline-block px-2 py-1 rounded font-bold tabular-nums ${pctCls}`}
                    >
                      {c.pct}
                    </span>
                  </Td>
                  <Td className="text-center">
                    {c.semRespostas ? (
                      <span className="text-xs text-muted-foreground">—</span>
                    ) : c.pendente ? (
                      <span className="text-xs text-muted-foreground">{c.nivel}</span>
                    ) : (
                      <span className={`inline-block px-2 py-0.5 rounded text-xs font-bold ${crit.soft}`}>
                        {rotuloTriagemQuestionario(crit.label)}
                      </span>
                    )}
                  </Td>
                  <Td className="text-muted-foreground">{meta.agente}</Td>
                  <Td className="font-medium">{meta.perigo}</Td>
                  <Td className="text-muted-foreground">{meta.consequencia}</Td>
                  <Td className="text-center text-xs text-muted-foreground">
                    {c.semRespostas || c.pendente
                      ? "—"
                      : c.p !== "—"
                        ? `P${c.p} (campo)`
                        : "A definir em campo"}
                  </Td>
                  <Td className="text-center text-xs text-muted-foreground">
                    {c.semRespostas || c.pendente
                      ? "—"
                      : c.s !== "—"
                        ? `S${c.s} (campo)`
                        : `S${c.sRef} (ref. met. — não atribuído)`}
                  </Td>
                  <Td className="text-center">
                    {c.semRespostas ? (
                      <span className="text-xs text-muted-foreground">—</span>
                    ) : l.avaliacaoOcupacionalConfirmada ? (
                      <span
                        className={`inline-block px-2 py-1 rounded font-semibold text-xs ${l.risco.soft}`}
                      >
                        {l.risco.nivel} — {c.nivel}
                      </span>
                    ) : (
                      <span className="inline-block px-2 py-1 rounded font-medium text-xs bg-muted text-muted-foreground">
                        {c.pendente ? c.nivel : "Pendente em campo"}
                      </span>
                    )}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile (< 768px): cards empilhados sem rolagem horizontal */}
      <div className="md:hidden print:hidden space-y-2.5">
        {linhas.map((l) => {
          const meta = mteParaDimensao(l.dim);
          const c = celulasApuracao(l);
          const crit = criticidadeFromScorePct(l.score);
          const pctCls = c.semRespostas ? "bg-muted text-muted-foreground" : crit.soft;
          const textoProb =
            c.semRespostas || c.pendente
              ? "—"
              : c.p !== "—"
                ? `P${c.p} (campo)`
                : "A definir em campo";
          const textoSev =
            c.semRespostas || c.pendente
              ? "—"
              : c.s !== "—"
                ? `S${c.s} (campo)`
                : `S${c.sRef} (ref. met.)`;

          return (
            <div key={l.dim.id} className="rounded-lg border bg-card p-3 space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold text-sm leading-snug">{l.dim.title}</div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className={`px-2 py-0.5 rounded font-bold tabular-nums ${pctCls}`}>
                    {c.pct}
                  </span>
                  {!c.semRespostas && !c.pendente && (
                    <span className={`px-2 py-0.5 rounded font-bold ${crit.soft}`}>
                      {rotuloTriagemQuestionario(crit.label)}
                    </span>
                  )}
                </div>
              </div>

              {c.pendente && !c.semRespostas && (
                <div className="text-muted-foreground">{c.nivel}</div>
              )}

              <div className="space-y-1 text-muted-foreground border-t pt-2">
                <div>
                  <span className="font-medium text-foreground">Fator (Guia MTE): </span>
                  {meta.perigo}
                </div>
                <div>
                  <span className="font-medium text-foreground">Agente / Situação: </span>
                  {meta.agente}
                </div>
                <div>
                  <span className="font-medium text-foreground">Consequência ref.: </span>
                  {meta.consequencia}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 border-t pt-2 items-center">
                <div>
                  <div className="text-[10px] uppercase text-muted-foreground">P Ocup.</div>
                  <div className="font-medium text-foreground">{textoProb}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-muted-foreground">S Ref. / Campo</div>
                  <div className="font-medium text-foreground">{textoSev}</div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] uppercase text-muted-foreground">Classif. P×S</div>
                  {c.semRespostas ? (
                    <span className="text-muted-foreground">—</span>
                  ) : l.avaliacaoOcupacionalConfirmada ? (
                    <span className={`inline-block px-1.5 py-0.5 rounded font-semibold ${l.risco.soft}`}>
                      {l.risco.nivel} — {c.nivel}
                    </span>
                  ) : (
                    <span className="inline-block px-1.5 py-0.5 rounded font-medium bg-muted text-muted-foreground">
                      {c.pendente ? c.nivel : "Pendente em campo"}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-xs text-muted-foreground">{NOTA_TRIAGEM_PRELIMINAR}</p>
    </div>
  );
}

function Th({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <th className={`text-left text-xs font-bold uppercase tracking-wide px-3 py-2.5 ${className}`}>
      {children}
    </th>
  );
}

function Td({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <td className={`px-3 py-3 text-sm ${className}`}>{children}</td>;
}
