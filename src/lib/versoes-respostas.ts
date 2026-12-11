import type { Resposta } from "./respostas";

/**
 * Separação das respostas pela versão do instrumento em que foram dadas.
 *
 * `answers` é indexado pelo CÓDIGO da pergunta, e o mesmo código pode ter outra
 * redação — e outro significado — em outra versão. Pontuar uma resposta antiga
 * com a estrutura carregada hoje atribui a ela uma pergunta que a pessoa não
 * respondeu. Por isso:
 *
 * - cada grupo é pontuado com a estrutura da SUA versão (`dimensoesDaVersao`);
 * - versões diferentes não são consolidadas numa mesma média;
 * - resposta sem versão identificável não é pontuada: não há como saber a que
 *   pergunta cada código se referia, e presumir a estrutura atual seria
 *   afirmar o que não se pode provar.
 */
export type GrupoVersao = {
  versaoId: string;
  respostas: Resposta[];
  /** Data (ISO) da resposta mais recente do grupo. */
  ultimaEm: string;
};

export type SeparacaoPorVersao = {
  /** Mais recente primeiro (pela última resposta de cada versão). */
  grupos: GrupoVersao[];
  semVersao: Resposta[];
};

export function separarPorVersao(respostas: Resposta[]): SeparacaoPorVersao {
  const porVersao = new Map<string, Resposta[]>();
  const semVersao: Resposta[] = [];
  for (const r of respostas) {
    const v = r.versaoId;
    if (!v) {
      semVersao.push(r);
      continue;
    }
    const arr = porVersao.get(v) ?? [];
    arr.push(r);
    porVersao.set(v, arr);
  }
  const grupos: GrupoVersao[] = [...porVersao.entries()].map(([versaoId, arr]) => ({
    versaoId,
    respostas: arr,
    ultimaEm: arr.reduce((m, r) => (r.criadoEm > m ? r.criadoEm : m), ""),
  }));
  grupos.sort((a, b) =>
    a.ultimaEm === b.ultimaEm
      ? a.versaoId.localeCompare(b.versaoId)
      : a.ultimaEm < b.ultimaEm
        ? 1
        : -1,
  );
  return { grupos, semVersao };
}

/**
 * Grupo a exibir: o escolhido, se existir entre os grupos; senão o da versão
 * com a resposta mais recente.
 */
export function grupoSelecionado(
  sep: SeparacaoPorVersao,
  versaoEscolhida: string | null,
): GrupoVersao | null {
  if (sep.grupos.length === 0) return null;
  return sep.grupos.find((g) => g.versaoId === versaoEscolhida) ?? sep.grupos[0];
}

export type RecorteVersaoUnica =
  | { ok: true; versaoId: string; respostas: Resposta[] }
  | { ok: false; motivo: "sem_respostas" }
  | { ok: false; motivo: "sem_versao"; semVersao: number }
  | { ok: false; motivo: "varias_versoes"; versoes: string[] };

/**
 * Para documentos que consolidam um recorte (AEP): só segue se TODAS as
 * respostas forem de uma única versão identificada. Não escolhe por conta
 * própria qual descartar — quem gera o documento filtra a campanha ou a
 * versão, e o documento diz exatamente o que foi avaliado.
 */
export function exigirVersaoUnica(respostas: Resposta[]): RecorteVersaoUnica {
  if (respostas.length === 0) return { ok: false, motivo: "sem_respostas" };
  const sep = separarPorVersao(respostas);
  if (sep.semVersao.length > 0)
    return { ok: false, motivo: "sem_versao", semVersao: sep.semVersao.length };
  if (sep.grupos.length > 1)
    return { ok: false, motivo: "varias_versoes", versoes: sep.grupos.map((g) => g.versaoId) };
  return { ok: true, versaoId: sep.grupos[0].versaoId, respostas };
}

export function mensagemVersaoUnica(
  r: Exclude<RecorteVersaoUnica, { ok: true }>,
  nomeVersao: (id: string) => string = (id) => id,
): string {
  switch (r.motivo) {
    case "sem_respostas":
      return "Não há respostas no recorte.";
    case "sem_versao":
      return `${r.semVersao} resposta(s) do recorte não têm versão do questionário identificada. Sem a versão, não é possível saber a que pergunta cada código se refere; essas respostas não podem ser pontuadas.`;
    case "varias_versoes":
      return `O recorte mistura respostas de ${r.versoes.length} versões do questionário (${r.versoes.map(nomeVersao).join(", ")}). Versões diferentes não são consolidadas: selecione uma campanha de uma única versão.`;
  }
}
