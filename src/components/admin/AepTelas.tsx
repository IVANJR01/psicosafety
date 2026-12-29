import { useState } from "react";
import { AlertTriangle, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { nivelDoRisco, P_ROTULO, PRAZO, vaiParaPlano, type Nivel } from "@/lib/aep-calculo";
import type { AepDataset } from "@/lib/exports/aep-data";
import type { AvaliacoesCampo } from "@/lib/avaliacao-campo";
import {
  DialogoEditarPerigo,
  DialogoEditarSetor,
  type EdicaoCampoInventario,
} from "@/components/admin/AvaliacaoCampoEdicao";
import { DialogoEditarPlano, type EdicaoPlanoInventario } from "@/components/admin/PlanoAcaoEdicao";
import {
  A_DEFINIR_EMPRESA,
  FAIXAS_P,
  NOTA_DORT_NR17,
  NOTA_P_PROVISORIO,
  NOTA_PLANO,
  SEM_ACAO_OBRIGATORIA,
  avisosPlano,
  indicadoresComplementares,
  blocosInventario,
  linhasPlano,
  MARCA_P_AJUSTADO,
  PENDENTE_CAMPO_SIGILO,
  SUBTITULO_INVENTARIO,
  TITULO_VERIFICACAO_SIGILOSA,
  notaTabelaResultado,
  linhaLocalEDataAssinatura,
  pendenciasEmissaoAep,
  agruparPendencias,
  tabelaResultadoQuestionario,
  type InventarioCalculado,
  type LinhaPlano,
  type PendenciaEmissao,
} from "@/lib/exports/aep-conteudo";
import { STATUS_PLANO_ROTULO } from "@/lib/plano-acao";

/**
 * Telas de Relatórios desenhadas a partir das MESMAS linhas do PDF da AEP
 * (`aep-conteudo.ts`). Nada é recalculado aqui: o que aparece na tela é o que
 * sai impresso — percentuais, P × S, nível, agravos e sigilo.
 */

/** Cores de nível com contraste AA (texto 700/800 sobre fundo claro). */
const NIVEL_CLASSE: Record<Nivel, string> = {
  Trivial: "bg-emerald-50 text-emerald-800 border-emerald-200",
  Tolerável: "bg-emerald-100 text-emerald-900 border-emerald-300",
  Moderado: "bg-yellow-50 text-yellow-900 border-yellow-300",
  Substancial: "bg-orange-50 text-orange-900 border-orange-300",
  Intolerável: "bg-red-50 text-red-800 border-red-300",
};

function Multilinha({ texto, className }: { texto: string; className?: string }) {
  return <span className={`whitespace-pre-line ${className ?? ""}`}>{texto}</span>;
}

/** Checklist visível antes de emitir: o PDF não imprime [Preencher] nem /20. */
export function ChecklistPreEmissao({
  pendencias,
  localEData,
}: {
  pendencias: PendenciaEmissao[];
  localEData?: string;
}) {
  if (!pendencias.length && !localEData) return null;
  return (
    <div className="space-y-2">
      {localEData ? (
        <div className="flex gap-2 rounded-lg border bg-muted/30 px-4 py-3 text-sm">
          <Info className="h-4 w-4 shrink-0 mt-0.5 text-muted-foreground" />
          <div className="space-y-1 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Encerramento do PDF</p>
            <p>{localEData}</p>
            <p>
              Data no fuso America/Fortaleza. Para assinar à mão, marque “Imprimir local e data em
              branco” na exportação.
            </p>
          </div>
        </div>
      ) : null}
      {pendencias.length > 0 ? (
        <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-950">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-medium">Pré-emissão — ainda falta preencher</p>
            <ul className="list-disc pl-4 text-xs space-y-1">
              {agruparPendencias(pendencias).map((g) => (
                <li key={g.grupo}>
                  <span className="font-medium">{g.grupo}:</span> {g.resumo}
                </li>
              ))}
            </ul>
            <p className="text-xs">Preencha em Inventário PGR → Editar setor.</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function IndicadoresComplementares({ data }: { data: AepDataset }) {
  const ind = indicadoresComplementares(data);
  if (!ind.length) return null;
  return (
    <div className="rounded-lg border border-dashed bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
      <span className="font-medium text-foreground">Indicadores complementares</span> (descritivos,
      empresa toda; não entram no cálculo de risco): {ind.join(" · ")}.
    </div>
  );
}

// --------------------------------------------------------------- Apuração

/** Visão geral: resumo do inventário P × S, indicadores e matriz de critérios. */
export function AepVisaoGeral({ data, inv }: { data: AepDataset; inv: InventarioCalculado }) {
  const perigos = inv.gesInventario.flatMap((g) => g.perigos ?? []);
  const porNivel = (n: Nivel) => perigos.filter((l) => l.nivel === n).length;
  const gesComNota = inv.gesInventario.filter((g) => (g.perigos?.length ?? 0) > 0).length;
  const noPlano = linhasPlano(inv).length;
  const niveis: Nivel[] = ["Intolerável", "Substancial", "Moderado", "Tolerável", "Trivial"];
  return (
    <div className="space-y-6">
      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        <Resumo rotulo="GES com nota" valor={gesComNota} dica="todos os GES com respostas" />
        <Resumo
          rotulo="Linhas no plano"
          valor={noPlano}
          dica="Apenas riscos R ≥ 9 (Moderado, Substancial ou Intolerável)"
        />
        <Resumo
          rotulo="Relato de comportamento ofensivo"
          valor={data.relatoOfensivo ? "Sim" : "Não"}
          dica={data.relatoOfensivo ? "verificação sigilosa na seção 05" : "nenhum relato"}
        />
      </div>
      <Card>
        <CardContent className="pt-6 space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Perigos por nível (P × S)</h2>
          <div className="flex flex-wrap gap-2">
            {niveis.map((n) => (
              <span
                key={n}
                className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm ${NIVEL_CLASSE[n]}`}
              >
                <strong className="tabular-nums">{porNivel(n)}</strong> {n}
                <span className="text-xs opacity-80">
                  {vaiParaPlano(n === "Trivial" ? 1 : n === "Tolerável" ? 4 : 9)
                    ? "· plano"
                    : "· monitorar"}
                </span>
              </span>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Contagem dos perigos dos GES com 3 ou mais respostas (P provisório, a confirmar em
            campo). É a mesma classificação da seção 05 do PDF.
          </p>
          <IndicadoresComplementares data={data} />
        </CardContent>
      </Card>
      <MatrizCriterios />
    </div>
  );
}

function Resumo({ rotulo, valor, dica }: { rotulo: string; valor: React.ReactNode; dica: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="text-sm text-muted-foreground leading-tight min-h-[2.5em]">{rotulo}</div>
      <div className="mt-2 text-2xl font-semibold tabular-nums">{valor}</div>
      <div className="mt-0.5 text-xs text-muted-foreground">{dica}</div>
    </div>
  );
}

/** Matriz 5 × 5 e faixas — mesmos valores da seção 04 do PDF. */
export function MatrizCriterios() {
  return (
    <Card>
      <CardContent className="pt-6 space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Critérios de avaliação</h2>
        <Table scrollLabel="Matriz P × S">
          <TableHeader>
            <TableRow>
              <TableHead>P x S</TableHead>
              {[1, 2, 3, 4, 5].map((s) => (
                <TableHead key={s} className="text-center">
                  S{s}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {[5, 4, 3, 2, 1].map((p) => (
              <TableRow key={p}>
                <TableCell className="font-medium whitespace-nowrap">
                  P{p} — {P_ROTULO[p]}
                </TableCell>
                {[1, 2, 3, 4, 5].map((s) => (
                  <TableCell key={s} className="text-center p-1">
                    <span
                      className={`inline-block w-full rounded border py-1 font-semibold tabular-nums ${NIVEL_CLASSE[nivelDoRisco(p * s)]}`}
                    >
                      {p * s}
                    </span>
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Table scrollLabel="Faixas de P">
          <TableHeader>
            <TableRow>
              <TableHead>Faixa de criticidade</TableHead>
              <TableHead>P</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {FAIXAS_P.map(([faixa, p]) => (
              <TableRow key={p}>
                <TableCell>{faixa}</TableCell>
                <TableCell className="font-medium">{p}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="text-xs text-muted-foreground">
          Trivial 1–3 e Tolerável 4–8: monitorar · Moderado 9–12: {PRAZO.Moderado.toLowerCase()} ·
          Substancial 13–15: {PRAZO.Substancial.toLowerCase()} · Intolerável 16–25:{" "}
          {PRAZO.Intolerável.toLowerCase()}. S: 3 = estresse ocupacional; 4 = transtornos
          psicológicos / DORT; 5 = adoecimento ou lesão grave.
        </p>
      </CardContent>
    </Card>
  );
}

// -------------------------------------------------------------- Respostas

/** Seção 03 do PDF: resultado por GES, com ofensivos em sigilo. */
export function AepResultadoGes({
  data,
  efetivoPorGes,
  avaliacaoCampo,
}: {
  data: AepDataset;
  efetivoPorGes?: Record<string, number>;
  avaliacaoCampo?: AvaliacoesCampo;
}) {
  const { colunas, linhas } = tabelaResultadoQuestionario(data, efetivoPorGes, avaliacaoCampo);
  return (
    <Card>
      <CardContent className="pt-6 space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Resultado do questionário por GES</h2>
        <Table scrollLabel="Resultado do questionário por GES">
          <TableHeader>
            <TableRow>
              <TableHead>GES / Setores</TableHead>
              <TableHead>Funções</TableHead>
              <TableHead className="text-center">Efetivo total</TableHead>
              <TableHead className="text-center">Resp.</TableHead>
              {colunas.map(([id, t]) => (
                <TableHead key={id} className="text-center">
                  {t}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.map((l) => (
              <TableRow key={l.label} className={l.sigilo ? "bg-muted/30" : undefined}>
                <TableCell className="font-medium min-w-[180px]">
                  <Multilinha texto={l.rotulo} />
                </TableCell>
                <TableCell className="text-xs text-muted-foreground min-w-[160px]">
                  <Multilinha texto={l.funcoes} />
                </TableCell>
                <TableCell className="text-center text-xs">{l.efetivo}</TableCell>
                <TableCell className="text-center tabular-nums">{l.respostas}</TableCell>
                {l.valores.map((v, i) => (
                  <TableCell
                    key={i}
                    className={`text-center tabular-nums ${v === "sigilo" || v === "n/a" ? "text-xs text-muted-foreground" : ""}`}
                  >
                    {v}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="text-xs text-muted-foreground">{notaTabelaResultado(data)}</p>
        <IndicadoresComplementares data={data} />
      </CardContent>
    </Card>
  );
}

// --------------------------------------------------------- Inventário PGR

/** Seção 05 do PDF: um bloco por setor; relatos sigilosos em caixa própria. */
export function AepInventario({
  data,
  inv,
  efetivoPorGes,
  avaliacaoCampo,
  edicao,
}: {
  data?: AepDataset;
  inv: InventarioCalculado;
  efetivoPorGes?: Record<string, number>;
  avaliacaoCampo?: AvaliacoesCampo;
  edicao?: EdicaoCampoInventario;
}) {
  const blocos = blocosInventario(inv, efetivoPorGes, avaliacaoCampo);
  const pendencias = data ? pendenciasEmissaoAep(data, inv, efetivoPorGes, avaliacaoCampo) : [];
  const [setorEditando, setSetorEditando] = useState<{
    label: string;
    aplicarModelo?: boolean;
  } | null>(null);
  const [perigoEditando, setPerigoEditando] = useState<{
    ges: string;
    perigo: (typeof blocos.setores)[0]["perigos"][0];
  } | null>(null);
  return (
    <Card>
      <CardContent className="pt-6 space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Inventário de riscos psicossociais por setor
        </h2>
        <p className="text-xs text-muted-foreground">{SUBTITULO_INVENTARIO}</p>
        <p className="text-xs text-muted-foreground">{NOTA_P_PROVISORIO}</p>
        <ChecklistPreEmissao
          pendencias={pendencias}
          localEData={data ? linhaLocalEDataAssinatura(data.empresa) : undefined}
        />
        {blocos.setores.map((setor) => (
          <div key={setor.label} className="rounded-lg border overflow-hidden">
            <div className="grid gap-2 bg-muted/40 px-4 py-3 md:grid-cols-[1.2fr_0.4fr_1.6fr_auto]">
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  Setor
                </div>
                <div className="font-medium">{setor.setor}</div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  Expostos
                </div>
                <div>{setor.expostos}</div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  Processo, ambiente ou atividade
                </div>
                <div>{setor.processo}</div>
              </div>
              {edicao ? (
                <div className="flex flex-wrap items-start justify-end gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setSetorEditando({ label: setor.label, aplicarModelo: true })}
                  >
                    Aplicar modelo do setor
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setSetorEditando({ label: setor.label })}
                  >
                    Editar setor
                  </Button>
                </div>
              ) : null}
            </div>
            {setor.pendente ? (
              <p className="px-4 py-3 text-sm text-muted-foreground">{PENDENTE_CAMPO_SIGILO}</p>
            ) : (
              <>
                {/* Celular: um cartão por perigo; a tabela de 8 colunas cortava "Agravos". */}
                <ul className="divide-y md:hidden">
                  {setor.perigos.map((p) => (
                    <li key={p.perigo} className="px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold text-sm leading-snug">{p.perigo}</div>
                          <div className="text-xs text-muted-foreground">{p.fonte}</div>
                        </div>
                        {p.nivel ? (
                          <span
                            className={`shrink-0 whitespace-nowrap rounded border px-2 py-0.5 text-xs font-semibold ${NIVEL_CLASSE[p.nivel]}`}
                          >
                            {p.nivel}
                          </span>
                        ) : null}
                      </div>
                      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                        <dt className="text-muted-foreground">Agravos</dt>
                        <dd>{p.agravos || "—"}</dd>
                        <dt className="text-muted-foreground">Medidas existentes</dt>
                        <dd>{p.medidas || "—"}</dd>
                        <dt className="text-muted-foreground">Exposição</dt>
                        <dd>{p.exposicao || "—"}</dd>
                        <dt className="text-muted-foreground">P × S</dt>
                        <dd className="tabular-nums">
                          {p.p ?? "—"} × {p.s ?? "—"}
                          {p.ajustado ? (
                            <span className="ml-1 text-muted-foreground">{MARCA_P_AJUSTADO}</span>
                          ) : null}
                        </dd>
                      </dl>
                      {edicao ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="mt-2"
                          onClick={() => setPerigoEditando({ ges: setor.label, perigo: p })}
                        >
                          Editar
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <div className="hidden md:block">
                  <Table scrollLabel={`Riscos de ${setor.setor}`}>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Perigo e fonte</TableHead>
                        <TableHead>Agravos</TableHead>
                        <TableHead>Medidas existentes</TableHead>
                        <TableHead>Exposição</TableHead>
                        <TableHead className="w-28 text-center">P</TableHead>
                        <TableHead className="w-12 text-center">S</TableHead>
                        <TableHead className="text-center">Nível</TableHead>
                        {edicao ? <TableHead className="w-20" /> : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {setor.perigos.map((p) => (
                        <TableRow
                          key={p.perigo}
                          className={`align-top ${edicao ? "cursor-pointer hover:bg-muted/40" : ""}`}
                          onClick={
                            edicao
                              ? () => setPerigoEditando({ ges: setor.label, perigo: p })
                              : undefined
                          }
                        >
                          <TableCell className="min-w-[240px]">
                            <div className="font-semibold">{p.perigo}</div>
                            <div className="text-xs text-muted-foreground">{p.fonte}</div>
                          </TableCell>
                          <TableCell className="text-sm">{p.agravos}</TableCell>
                          <TableCell className="text-sm">{p.medidas}</TableCell>
                          <TableCell className="text-sm">{p.exposicao}</TableCell>
                          <TableCell className="text-center align-middle">
                            <div className="tabular-nums font-medium">{p.p ?? "—"}</div>
                            {p.ajustado ? (
                              <div className="whitespace-nowrap text-[10px] leading-tight text-muted-foreground">
                                {MARCA_P_AJUSTADO}
                              </div>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-center align-middle tabular-nums font-medium">
                            {p.s ?? "—"}
                          </TableCell>
                          <TableCell className="text-center align-middle">
                            {p.nivel ? (
                              <span
                                className={`inline-block whitespace-nowrap rounded border px-2 py-0.5 text-xs font-semibold ${NIVEL_CLASSE[p.nivel]}`}
                              >
                                {p.nivel}
                              </span>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          {edicao ? (
                            <TableCell className="align-middle">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPerigoEditando({ ges: setor.label, perigo: p });
                                }}
                              >
                                Editar
                              </Button>
                            </TableCell>
                          ) : null}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </div>
        ))}
        {blocos.relatos.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-4 space-y-3">
            <h3 className="font-semibold text-sm">{TITULO_VERIFICACAO_SIGILOSA}</h3>
            {blocos.relatos.map((r) => (
              <div key={r.perigo} className="text-sm">
                <div className="font-semibold">{r.perigo}</div>
                <div className="text-xs text-muted-foreground">{r.fonte}</div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  <span className="tabular-nums">P {r.p ?? "—"}</span>
                  <span className="tabular-nums">S {r.s ?? "—"}</span>
                  {r.nivel ? (
                    <span
                      className={`inline-block whitespace-nowrap rounded border px-2 py-0.5 font-semibold ${NIVEL_CLASSE[r.nivel]}`}
                    >
                      {r.nivel}
                    </span>
                  ) : null}
                  {r.observacao ? (
                    <span className="text-muted-foreground">
                      {r.observacao.replace(/\n/g, " · ")}
                    </span>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="text-xs italic text-muted-foreground">{NOTA_DORT_NR17}</p>
      </CardContent>
      {edicao && setorEditando ? (
        <DialogoEditarSetor
          open
          gesChave={setorEditando.label}
          edicao={edicao}
          perigosInventario={
            blocos.setores
              .find((s) => s.label === setorEditando.label)
              ?.perigos.map((p) => p.perigo) ?? []
          }
          aplicarModeloAoAbrir={Boolean(setorEditando.aplicarModelo)}
          onClose={() => setSetorEditando(null)}
        />
      ) : null}
      {edicao && perigoEditando ? (
        <DialogoEditarPerigo
          open
          gesChave={perigoEditando.ges}
          perigo={perigoEditando.perigo}
          edicao={edicao}
          onClose={() => setPerigoEditando(null)}
        />
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------- Plano de Ação

function celulaEmpresa(valor: string) {
  return valor.trim() ? (
    valor
  ) : (
    <span className="italic text-muted-foreground">{A_DEFINIR_EMPRESA}</span>
  );
}

/** Seção 06 do PDF: só R ≥ 9 e relatos sigilosos; avisos de campo abaixo. */
export function AepPlano({
  data,
  inv,
  edicao,
}: {
  data: AepDataset;
  inv: InventarioCalculado;
  edicao?: EdicaoPlanoInventario;
}) {
  const linhas = linhasPlano(inv, edicao?.acoes);
  const avisos = avisosPlano(data, inv);
  const [editando, setEditando] = useState<LinhaPlano | null>(null);
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">{NOTA_PLANO}</p>
      {linhas.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            {SEM_ACAO_OBRIGATORIA}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="pt-6">
            {/* Celular: um cartão por ação (a tabela tem 9 colunas). */}
            <ul className="space-y-3 md:hidden">
              {linhas.map((l) => (
                <li key={`${l.gesChave}-${l.perigo}`} className="rounded-lg border p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs text-muted-foreground">
                        <Multilinha texto={l.ges} />
                      </div>
                      <div className="font-semibold text-sm leading-snug">{l.perigo}</div>
                    </div>
                    <span
                      className={`shrink-0 rounded border px-2 py-0.5 text-xs font-semibold ${l.nivel ? NIVEL_CLASSE[l.nivel] : "bg-muted text-foreground border-border"}`}
                    >
                      <Multilinha texto={l.nivelTexto} />
                    </span>
                  </div>
                  <ul className="mt-2 list-disc pl-4 space-y-1 text-sm">
                    {l.medidas.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                  <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                    <dt className="text-muted-foreground">Prazo</dt>
                    <dd>{l.prazo}</dd>
                    <dt className="text-muted-foreground">Responsável</dt>
                    <dd>{celulaEmpresa(l.responsavel)}</dd>
                    <dt className="text-muted-foreground">Acompanhamento</dt>
                    <dd>{celulaEmpresa(l.acompanhamento)}</dd>
                    <dt className="text-muted-foreground">Aferição de eficácia</dt>
                    <dd>{celulaEmpresa(l.afericao)}</dd>
                    <dt className="text-muted-foreground">Status</dt>
                    <dd className="font-medium">{STATUS_PLANO_ROTULO[l.status]}</dd>
                  </dl>
                  {edicao ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-2"
                      onClick={() => setEditando(l)}
                    >
                      Editar ação
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
            <div className="hidden md:block">
              <Table scrollLabel="Plano de ação">
                <TableHeader>
                  <TableRow>
                    <TableHead>GES</TableHead>
                    <TableHead>Perigo</TableHead>
                    <TableHead>Medidas propostas</TableHead>
                    <TableHead>Prazo</TableHead>
                    <TableHead className="text-center">Nível</TableHead>
                    <TableHead>Responsável</TableHead>
                    <TableHead>Acompanhamento</TableHead>
                    <TableHead>Aferição de eficácia</TableHead>
                    <TableHead>Status</TableHead>
                    {edicao ? <TableHead className="w-20" /> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {linhas.map((l) => (
                    <TableRow
                      key={`${l.gesChave}-${l.perigo}`}
                      className={`align-top ${edicao ? "cursor-pointer hover:bg-muted/40" : ""}`}
                      onClick={edicao ? () => setEditando(l) : undefined}
                    >
                      <TableCell className="font-medium min-w-[140px]">
                        <Multilinha texto={l.ges} />
                      </TableCell>
                      <TableCell className="min-w-[160px]">{l.perigo}</TableCell>
                      <TableCell className="min-w-[220px]">
                        <ul className="list-disc pl-4 space-y-1 text-sm">
                          {l.medidas.map((m) => (
                            <li key={m}>{m}</li>
                          ))}
                        </ul>
                      </TableCell>
                      <TableCell className="text-sm whitespace-nowrap">{l.prazo}</TableCell>
                      <TableCell className="text-center">
                        <span
                          className={`inline-block rounded border px-2 py-1 text-xs font-semibold ${l.nivel ? NIVEL_CLASSE[l.nivel] : "bg-muted text-foreground border-border"}`}
                        >
                          <Multilinha texto={l.nivelTexto} />
                        </span>
                      </TableCell>
                      <TableCell className="text-sm">{celulaEmpresa(l.responsavel)}</TableCell>
                      <TableCell className="text-sm">{celulaEmpresa(l.acompanhamento)}</TableCell>
                      <TableCell className="text-sm">{celulaEmpresa(l.afericao)}</TableCell>
                      <TableCell className="text-xs whitespace-nowrap">
                        {STATUS_PLANO_ROTULO[l.status]}
                      </TableCell>
                      {edicao ? (
                        <TableCell>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditando(l);
                            }}
                          >
                            Editar
                          </Button>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
      {avisos.map((a) => (
        <div
          key={a}
          className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-4 py-3 text-xs text-amber-900"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{a}</span>
        </div>
      ))}
      {edicao && editando ? (
        <DialogoEditarPlano
          open
          linha={editando}
          edicao={edicao}
          onClose={() => setEditando(null)}
        />
      ) : null}
    </div>
  );
}

/** Quando o recorte não permite montar a AEP, a tela diz por quê (o PDF também não sairia). */
export function AepIndisponivel({ motivo }: { motivo: string }) {
  return (
    <Card>
      <CardContent className="py-8 flex gap-3 text-sm text-muted-foreground">
        <Info className="h-5 w-5 shrink-0 text-primary" />
        <span>{motivo}</span>
      </CardContent>
    </Card>
  );
}
