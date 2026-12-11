import { useEffect, useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  dimensoesDaVersao,
  listarVersoes,
  type Dimension,
  type VersaoQuestionario,
} from "@/lib/copsoq";
import type { Resposta } from "@/lib/respostas";
import { grupoSelecionado, separarPorVersao } from "@/lib/versoes-respostas";

export type RespostasPorVersao = {
  /** Respostas da versão exibida — já pontuáveis com `dimensoes`. */
  respostas: Resposta[];
  /** Estrutura da versão exibida. Vazia enquanto carrega ou sem versão. */
  dimensoes: Dimension[];
  versaoId: string | null;
  setVersaoId: (id: string) => void;
  grupos: { versaoId: string; n: number; nome: string }[];
  semVersao: number;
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
      .catch((e) => ativo && setErro(e instanceof Error ? e.message : String(e)));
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
    carregando: !!versaoId && !pronta && !erro,
    erro,
    nomeVersao,
  };
}

/**
 * Aviso e seletor de versão. Não aparece quando tudo é de uma única versão
 * identificada — o caso comum.
 */
export function AvisoVersaoQuestionario({ pv }: { pv: RespostasPorVersao }) {
  if (pv.grupos.length <= 1 && pv.semVersao === 0 && !pv.erro) return null;
  return (
    <div
      role="status"
      className="rounded-md border border-warning/50 bg-warning/10 p-3 text-sm space-y-2"
    >
      <div className="flex gap-2">
        <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
        <div className="space-y-1">
          {pv.grupos.length > 1 && (
            <p>
              As respostas foram dadas em {pv.grupos.length} versões do questionário. Versões
              diferentes não são somadas: os resultados abaixo são só da versão selecionada.
            </p>
          )}
          {pv.semVersao > 0 && (
            <p>
              {pv.semVersao} resposta(s) sem versão do questionário identificada não foram pontuadas
              — sem a versão não é possível saber a que pergunta cada código se refere.
            </p>
          )}
          {pv.erro && <p>Não foi possível carregar a estrutura da versão: {pv.erro}</p>}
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
