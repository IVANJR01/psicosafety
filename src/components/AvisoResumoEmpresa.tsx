import type { ResumoGerencialEmpresa } from "@/lib/empresa-resumo-server";
import { textoContagemRelatorio } from "@/lib/versoes-respostas";
import { AlertTriangle } from "lucide-react";

/**
 * Aviso de versão de questionário para o Portal da Empresa usando exclusivamente
 * o resumo agregado vindo do servidor (sem respostas individuais ou contagens
 * reconstruíveis quando há setores < 3).
 */
export function AvisoResumoEmpresa({
  resumo,
  carregando,
  erro,
  onSelecionarVersao,
}: {
  resumo: ResumoGerencialEmpresa | null;
  carregando: boolean;
  erro: string | null;
  onSelecionarVersao?: (versaoId: string) => void;
}) {
  if (erro) {
    return (
      <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
        {erro}
      </div>
    );
  }
  if (carregando && !resumo) {
    return (
      <div className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
        Carregando consolidação segura por GES...
      </div>
    );
  }
  if (!resumo) return null;

  const atencao = resumo.temMultiplasVersoes || resumo.temHistoricasSemVersao;
  if (!resumo.versaoId && !resumo.temHistoricasSemVersao) return null;

  return (
    <div
      role="status"
      className={`rounded-md border p-3 text-sm space-y-2 ${
        atencao ? "border-warning/50 bg-warning/10" : "bg-muted/40"
      }`}
    >
      <div className="flex gap-2">
        {atencao && <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />}
        <div className="space-y-1">
          {resumo.temMultiplasVersoes && (
            <p className="text-xs">
              Existem respostas de múltiplas versões do questionário. Versões diferentes não são
              somadas: os resultados abaixo referem-se apenas à versão selecionada.
            </p>
          )}
          {resumo.temHistoricasSemVersao && (
            <p className="text-xs">
              Há respostas históricas sem versão do questionário identificada; elas permanecem fora
              da pontuação por não permitirem identificar a redação original dos itens.
            </p>
          )}
          {resumo.escopoGeralRestritoASetoresColetivos && (
            <p className="text-xs">
              Os indicadores consolidados consideram exclusivamente os grupos coletivos (≥ 3
              respostas válidas); grupos menores ficam fora do cálculo para impedir inferência
              estatística.
            </p>
          )}
          {resumo.contagem && !resumo.ocultarTotalRespondentes ? (
            <p className="text-xs text-muted-foreground">
              Respostas: {textoContagemRelatorio(resumo.contagem)}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Versão exibida: <strong>{resumo.versaoNome}</strong> (contagens totais suprimidas
              para proteger grupos com menos de 3 respostas).
            </p>
          )}
        </div>
      </div>

      {resumo.versoes.length > 1 && onSelecionarVersao && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs text-muted-foreground">Versão do questionário:</span>
          {resumo.versoes.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => onSelecionarVersao(v.id)}
              className={`rounded px-2.5 py-1 text-xs font-medium border ${
                v.id === resumo.versaoId
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background hover:bg-accent"
              }`}
            >
              {v.nome}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
