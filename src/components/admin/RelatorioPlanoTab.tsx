import { Card, CardContent } from "@/components/ui/card";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Cloud, RefreshCw } from "lucide-react";
import { SugestoesPlanoAcaoPanel } from "@/components/admin/SugestoesPlanoAcaoPanel";
import type { Dimension } from "@/lib/copsoq";
import type { MedidasPreventivasState } from "@/lib/medidas-preventivas-store";
import {
  calcularIndicadoresParticipacaoGes,
  rotuloTriagemQuestionario,
} from "@/lib/apuracao-ges";
import { gesAvaliacaoQualitativa, mteParaDim } from "@/lib/exports/aep-data";
import { dimRef } from "@/lib/empresa-stats";
import { medidasDoDominio } from "@/lib/recomendacoes";
import {
  criticidadeFromScorePct,
  dominioDescritivo,
  type LinhaSetor,
} from "@/lib/risco-matriz";

export type RelatorioPlanoTabProps = {
  linhas: LinhaSetor[];
  dimensoes: Dimension[];
  podeVerQualitativoSst: boolean;
  obterIndicadoresGes: (s: LinhaSetor) => ReturnType<typeof calcularIndicadoresParticipacaoGes>;
  medidasStore: MedidasPreventivasState;
  onChangeMedidasStore: (next: MedidasPreventivasState) => void;
  empresaId: string;
  codigoEmpresa: string;
  usuarioAtual: string;
  sincronizando?: boolean;
  salvoNuvem?: boolean;
  erroNuvem?: string | null;
  onRetryNuvem?: () => void;
};

export function RelatorioPlanoTab({
  linhas,
  dimensoes,
  podeVerQualitativoSst,
  obterIndicadoresGes,
  medidasStore,
  onChangeMedidasStore,
  empresaId,
  codigoEmpresa,
  usuarioAtual,
  sincronizando = false,
  salvoNuvem = false,
  erroNuvem = null,
  onRetryNuvem,
}: RelatorioPlanoTabProps) {
  if (linhas.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          Sem respostas para gerar recomendações preliminares.
        </CardContent>
      </Card>
    );
  }

  const temSigilo = linhas.some((p) => gesAvaliacaoQualitativa(p.n));
  const visiveis = linhas.filter((p) => podeVerQualitativoSst || !gesAvaliacaoQualitativa(p.n));

  const setoresComDecisao: Array<{
    p: LinhaSetor;
    ind: ReturnType<typeof calcularIndicadoresParticipacaoGes>;
    dimsAtivas: Array<any>;
  }> = [];
  const setoresBaixos: string[] = [];

  visiveis.forEach((p) => {
    const ind = obterIndicadoresGes(p);
    const dims = p.porDim
      .filter((d) => d.nResp > 0 && !dominioDescritivo(d.dimId))
      .map((d) => ({
        ...d,
        ...medidasDoDominio(dimRef(d.dimId, dimensoes), d.score),
        crit: criticidadeFromScorePct(d.score),
      }));
    const dimsMedioAlto = dims.filter((d) => d.enquadrado && d.score >= 50);
    if (dimsMedioAlto.length > 0) {
      setoresComDecisao.push({ p, ind, dimsAtivas: dimsMedioAlto });
    } else {
      setoresBaixos.push(p.setor);
    }
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <p>
          Exibindo apenas domínios com criticidade <strong>Média ou Alta (≥ 50%)</strong> para verificação de controle e aprovação do responsável técnico.
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          {sincronizando ? (
            <Badge variant="outline" className="gap-1 font-normal">
              <RefreshCw className="h-3 w-3 animate-spin" /> Sincronizando com Supabase...
            </Badge>
          ) : erroNuvem ? (
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className="gap-1 border-amber-400 bg-amber-50 text-amber-900 font-medium">
                <AlertTriangle className="h-3 w-3" /> Rascunho local (não gravado na nuvem)
              </Badge>
              {onRetryNuvem && (
                <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={onRetryNuvem}>
                  Reenviar agora
                </Button>
              )}
            </div>
          ) : salvoNuvem ? (
            <Badge variant="outline" className="gap-1 border-emerald-300 bg-emerald-50 text-emerald-800 font-normal">
              <Cloud className="h-3 w-3" /> Salvo no Supabase
            </Badge>
          ) : (
            <span>Armazenamento local</span>
          )}
        </div>
      </div>

      {!podeVerQualitativoSst && temSigilo && (
        <p className="text-xs text-amber-900 bg-amber-50/70 border border-amber-200 rounded px-3 py-2">
          Setores com menos de 3 respostas ficam restritos ao perfil técnico SST autorizado.
        </p>
      )}

      {setoresComDecisao.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Nenhum domínio com criticidade Média ou Alta no recorte selecionado. Nenhuma ação automática necessária.
          </CardContent>
        </Card>
      ) : (
        setoresComDecisao.map(({ p, ind, dimsAtivas }) => (
          <Card key={p.setor}>
            <CardContent className="pt-5 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h2 className="text-base font-semibold">{p.setor}</h2>
                  <p className="text-xs text-muted-foreground">
                    Resp. válidas: {ind.respostasValidas} · Trab.: {ind.trabalhadoresCadastrados ?? "Não inform."}
                    {gesAvaliacaoQualitativa(p.n) ? " · Amostra reduzida: interpretar os resultados considerando a quantidade de respostas." : ""}
                  </p>
                </div>
              </div>
              <Accordion type="multiple">
                {dimsAtivas.map((d) => (
                  <AccordionItem key={d.dimId} value={d.dimId}>
                    <AccordionTrigger>
                      <div className="flex items-center justify-between flex-1 pr-3">
                        <span className="text-left font-medium text-sm">{d.dimTitle}</span>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-muted-foreground tabular-nums">{d.score}%</span>
                          <span className={`px-2 py-0.5 rounded-full font-medium ${d.crit.soft}`}>
                            {rotuloTriagemQuestionario(d.crit.label)}
                          </span>
                        </div>
                      </div>
                    </AccordionTrigger>
                    <AccordionContent>
                      <SugestoesPlanoAcaoPanel
                        store={medidasStore}
                        onChangeStore={onChangeMedidasStore}
                        empresaId={empresaId}
                        codigoEmpresa={codigoEmpresa}
                        setor={p.setor}
                        ges={p.ges ?? p.setor}
                        dominioId={d.dimId}
                        dominioTitulo={d.dimTitle}
                        scorePct={d.score}
                        nRespostas={d.nResp}
                        fatorRisco={mteParaDim(d.dimId).perigo || d.dimTitle}
                        ehDescritivo={dominioDescritivo(d.dimId)}
                        podeEditarSst={podeVerQualitativoSst}
                        usuarioAtual={usuarioAtual}
                      />
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </CardContent>
          </Card>
        ))
      )}

      {setoresBaixos.length > 0 && (
        <details className="rounded-lg border bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
          <summary className="cursor-pointer font-medium select-none">
            Setores exclusivamente com criticidade Baixa ({setoresBaixos.length}) — não geram ação automática
          </summary>
          <p className="mt-2">{setoresBaixos.join(" · ")}</p>
        </details>
      )}
    </div>
  );
}
