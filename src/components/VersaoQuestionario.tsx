import { useEffect, useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  dimensoesDaVersao,
  listarVersoes,
  type Dimension,
  type VersaoQuestionario,
} from "@/lib/copsoq";
import type { Resposta } from "@/lib/respostas";
import {
  contagemComEstrutura,
  contarPorVersao,
  grupoSelecionado,
  haRespostasNaoUtilizadas,
  quatroContagens,
  separarPorVersao,
  TEXTO_SEM_VERSAO,
  type ContagemVersoes,
} from "@/lib/versoes-respostas";

/** Erros do Supabase chegam como objetos com `message`, não como `Error`. */
function mensagemDeErro(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e && typeof e.message === "string")
    return e.message;
  return String(e);
}

export type RespostasPorVersao = {
  /** Respostas da versão exibida — já pontuáveis com `dimensoes`. */
  respostas: Resposta[];
  /** Estrutura da versão exibida. Vazia enquanto carrega ou sem versão. */
  dimensoes: Dimension[];
  versaoId: string | null;
  setVersaoId: (id: string) => void;
  grupos: { versaoId: string; n: number; nome: string }[];
  semVersao: number;
  /**
   * Respostas históricas (sem versão identificada): ficam no histórico, mas
   * não geram percentual, P, S, P×S, inventário nem plano.
   */
  respostasSemVersao: Resposta[];
  /** Com "utilizadas" em 0 enquanto a estrutura não está pronta. */
  contagem: ContagemVersoes;
  /** Estrutura da versão carregada: só então há classificação. */
  estruturaPronta: boolean;
  carregando: boolean;
  erro: string | null;
  nomeVersao: (id: string | null) => string;
};

/**
 * Separa as respostas por versão do questionário e carrega a estrutura da
 * versão exibida. Enquanto a estrutura não chega, `respostas` fica vazio: nada
 * é pontuado com uma estrutura que não é a da resposta.
 */
export function useRespostasPorVersao(todas: Resposta[]): RespostasPorVersao {
  const sep = useMemo(() => separarPorVersao(todas), [todas]);
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const grupo = grupoSelecionado(sep, escolhida);
  const versaoId = grupo?.versaoId ?? null;

  const [versoes, setVersoes] = useState<VersaoQuestionario[]>([]);
  useEffect(() => {
    listarVersoes()
      .then(setVersoes)
      .catch(() => setVersoes([]));
  }, []);

  const [estrutura, setEstrutura] = useState<{ id: string; dims: Dimension[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    if (!versaoId) return;
    let ativo = true;
    setErro(null);
    dimensoesDaVersao(versaoId)
      .then((dims) => ativo && setEstrutura({ id: versaoId, dims }))
      .catch((e) => ativo && setErro(mensagemDeErro(e)));
    return () => {
      ativo = false;
    };
  }, [versaoId]);

  const pronta = !!versaoId && estrutura?.id === versaoId;
  const nomeVersao = (id: string | null) => {
    if (!id) return "sem versão";
    const v = versoes.find((x) => x.id === id);
    return v ? `${v.nome}${v.codigo ? ` (${v.codigo})` : ""}` : `versão ${id.slice(0, 8)}`;
  };

  return {
    respostas: pronta && grupo ? grupo.respostas : [],
    dimensoes: pronta ? estrutura!.dims : [],
    versaoId,
    setVersaoId: setEscolhida,
    grupos: sep.grupos.map((g) => ({
      versaoId: g.versaoId,
      n: g.respostas.length,
      nome: nomeVersao(g.versaoId),
    })),
    semVersao: sep.semVersao.length,
    respostasSemVersao: sep.semVersao,
    contagem: contagemComEstrutura(contarPorVersao(todas, versaoId), pronta),
    estruturaPronta: pronta,
    carregando: !!versaoId && !pronta && !erro,
    erro,
    nomeVersao,
  };
}

/**
 * Contagem das respostas (sempre visível quando há respostas) e, se for o
 * caso, aviso e seletor de versão. As quatro contagens aparecem também no
 * caso comum de uma versão só; o destaque de atenção fica só para quando há
 * respostas fora da classificação (históricas ou de outra versão).
 */
export function AvisoVersaoQuestionario({ pv }: { pv: RespostasPorVersao }) {
  if (pv.contagem.total === 0 && !pv.erro) return null;
  // Destaque de atenção: SÓ quando há respostas fora da classificação. Erro ao
  // carregar a estrutura tem bloco próprio, abaixo.
  const atencao = haRespostasNaoUtilizadas(pv.contagem);
  const semClassificacao = !!pv.versaoId && !pv.estruturaPronta;
  if (!atencao && !semClassificacao && pv.grupos.length <= 1) {
    return (
      <div className="space-y-2">
        <div
          role="status"
          data-atencao="nao"
          className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground flex flex-wrap items-center justify-between gap-2"
        >
          <span>
            Instrumento: <strong className="text-foreground">{pv.nomeVersao(pv.versaoId)}</strong> ·{" "}
            <strong className="text-foreground tabular-nums">{pv.contagem.utilizadas}</strong>/{pv.contagem.total}{" "}
            resposta(s) classificada(s)
          </span>
          <details className="text-xs">
            <summary className="cursor-pointer hover:text-foreground select-none">
              Ver contagens
            </summary>
            <ul className="mt-2 grid gap-x-6 gap-y-0.5 sm:grid-cols-2 tabular-nums">
              {quatroContagens(pv.contagem).map((c) => (
                <li key={c.rotulo}>
                  {c.rotulo}: <strong>{c.valor}</strong>
                </li>
              ))}
            </ul>
          </details>
        </div>
        {pv.erro && (
          <div
            role="alert"
            className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm"
          >
            Não foi possível carregar a estrutura da versão do questionário: {pv.erro}. Sem a
            estrutura, nenhuma resposta foi classificada.
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div
        role="status"
        data-atencao={atencao ? "sim" : "nao"}
        className={`rounded-md border p-3 text-sm space-y-2 ${
          atencao ? "border-warning/50 bg-warning/10" : "bg-muted/40"
        }`}
      >
        <div className="flex gap-2">
          {atencao && <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />}
          <div className="space-y-1">
            {pv.grupos.length > 1 && (
              <p>
                As respostas foram dadas em {pv.grupos.length} versões do questionário. Versões
                diferentes não são somadas: os resultados abaixo são só da versão selecionada.
              </p>
            )}
            {pv.semVersao > 0 && (
              <p>
                {pv.semVersao} resposta(s) histórica(s) sem versão do questionário identificada:
                ficam no histórico, mas não são pontuadas — sem a versão não é possível saber a que
                pergunta cada código se refere.{" "}
                {pv.grupos.length === 0 &&
                  "Não há respostas com versão identificada para classificar."}
              </p>
            )}
            <ul className="grid gap-x-6 gap-y-0.5 sm:grid-cols-2 tabular-nums">
              {quatroContagens(pv.contagem).map((c, i) => (
                <li key={c.rotulo}>
                  {c.rotulo}: <strong>{c.valor}</strong>
                  {i === 3 && pv.versaoId && <> ({pv.nomeVersao(pv.versaoId)})</>}
                  {i === 3 && semClassificacao && (
                    <>
                      {" "}
                      —{" "}
                      {pv.erro
                        ? "estrutura da versão não carregada; nenhuma classificação calculada"
                        : "carregando a estrutura da versão"}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
        {pv.grupos.length > 1 && (
          <label className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Versão do questionário:</span>
            <select
              className="rounded-md border bg-background px-2 py-1"
              value={pv.versaoId ?? ""}
              onChange={(e) => pv.setVersaoId(e.target.value)}
            >
              {pv.grupos.map((g) => (
                <option key={g.versaoId} value={g.versaoId}>
                  {g.nome} — {g.n} resposta(s)
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {pv.erro && (
        <div
          role="alert"
          className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm"
        >
          Não foi possível carregar a estrutura da versão do questionário: {pv.erro}. Sem a
          estrutura, nenhuma resposta foi classificada.
        </div>
      )}
    </div>
  );
}

/**
 * Estruturas de todas as versões presentes em `respostas` (id → dimensões).
 * Para comparações entre recortes que podem ser de versões diferentes, cada
 * um pontuado com a estrutura da própria versão.
 */
export function useEstruturasDasVersoes(respostas: Resposta[]): Map<string, Dimension[]> {
  const ids = useMemo(
    () => [...new Set(respostas.map((r) => r.versaoId).filter((v): v is string => !!v))].sort(),
    [respostas],
  );
  const chave = ids.join("|");
  const [mapa, setMapa] = useState<Map<string, Dimension[]>>(new Map());
  useEffect(() => {
    let ativo = true;
    Promise.all(ids.map(async (id) => [id, await dimensoesDaVersao(id)] as const))
      .then((pares) => ativo && setMapa(new Map(pares)))
      .catch(() => ativo && setMapa(new Map()));
    return () => {
      ativo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);
  return mapa;
}

/** Linha de uma resposta histórica, no lugar dos escores. */
export function CelulaSemVersao({ colSpan }: { colSpan: number }) {
  return (
    <td colSpan={colSpan} className="px-2 py-2 text-xs italic text-muted-foreground">
      {TEXTO_SEM_VERSAO}
    </td>
  );
}
