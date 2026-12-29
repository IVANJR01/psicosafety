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
 * Versão exibida quando ninguém escolheu: a que tem mais respostas (empate: a
 * mais recente). Antes era sempre a mais recente, e uma versão nova com 3
 * respostas escondia 194 da anterior ("Mostrando 3 de 197"). Versões
 * diferentes continuam sem ser somadas.
 */
export function grupoPadrao(sep: SeparacaoPorVersao): GrupoVersao | null {
  if (sep.grupos.length === 0) return null;
  // grupos já vem do mais recente para o mais antigo: reduce mantém o primeiro no empate.
  return sep.grupos.reduce((m, g) => (g.respostas.length > m.respostas.length ? g : m));
}

/** Grupo a exibir: o escolhido, se existir entre os grupos; senão o padrão. */
export function grupoSelecionado(
  sep: SeparacaoPorVersao,
  versaoEscolhida: string | null,
): GrupoVersao | null {
  if (sep.grupos.length === 0) return null;
  return sep.grupos.find((g) => g.versaoId === versaoEscolhida) ?? grupoPadrao(sep);
}

/** Rótulo das respostas anteriores ao versionamento, em telas e relatórios. */
export const TEXTO_SEM_VERSAO =
  "Resposta histórica — versão do questionário não identificada — não pontuada.";

export type ContagemVersoes = {
  /** Todas as respostas do recorte, pontuadas ou não. */
  total: number;
  comVersao: number;
  semVersao: number;
  /** Respostas de outras versões identificadas, fora da versão selecionada. */
  outrasVersoes: number;
  /** Efetivamente usadas na classificação (as da versão selecionada). */
  utilizadas: number;
};

export function contarPorVersao(
  respostas: Resposta[],
  versaoSelecionada: string | null,
): ContagemVersoes {
  const sep = separarPorVersao(respostas);
  const grupo = grupoSelecionado(sep, versaoSelecionada);
  const comVersao = respostas.length - sep.semVersao.length;
  const utilizadas = grupo?.respostas.length ?? 0;
  return {
    total: respostas.length,
    comVersao,
    semVersao: sep.semVersao.length,
    outrasVersoes: comVersao - utilizadas,
    utilizadas,
  };
}

export type RecorteDaVersao =
  | { ok: true; versaoId: string; respostas: Resposta[]; contagem: ContagemVersoes }
  | { ok: false; motivo: "sem_respostas" }
  | { ok: false; motivo: "somente_sem_versao"; semVersao: number }
  | { ok: false; motivo: "versao_nao_encontrada"; versaoId: string };

/**
 * Recorte de UMA versão para documentos (AEP): as respostas da versão
 * selecionada, com a contagem do que ficou de fora. Respostas sem versão e de
 * outras versões não entram e não impedem o documento da versão escolhida.
 * Sem versão selecionada, usa a mesma regra das telas (grupoPadrao).
 */
export function recorteDaVersao(
  respostas: Resposta[],
  versaoSelecionada: string | null,
): RecorteDaVersao {
  if (respostas.length === 0) return { ok: false, motivo: "sem_respostas" };
  const sep = separarPorVersao(respostas);
  if (sep.grupos.length === 0)
    return { ok: false, motivo: "somente_sem_versao", semVersao: sep.semVersao.length };
  const grupo = versaoSelecionada
    ? sep.grupos.find((g) => g.versaoId === versaoSelecionada)
    : grupoPadrao(sep);
  if (!grupo) return { ok: false, motivo: "versao_nao_encontrada", versaoId: versaoSelecionada! };
  return {
    ok: true,
    versaoId: grupo.versaoId,
    respostas: grupo.respostas,
    contagem: contarPorVersao(respostas, grupo.versaoId),
  };
}

export function mensagemRecorteDaVersao(
  r: Exclude<RecorteDaVersao, { ok: true }>,
  nomeVersao: (id: string) => string = (id) => id,
): string {
  switch (r.motivo) {
    case "sem_respostas":
      return "Não há respostas no recorte.";
    case "somente_sem_versao":
      return `O recorte tem apenas ${r.semVersao} resposta(s) histórica(s), sem versão do questionário identificada. Elas não são pontuadas: para classificá-las é preciso recuperar a estrutura do questionário aplicado e associá-la, após conferência técnica, a uma versão legada.`;
    case "versao_nao_encontrada":
      return `Não há respostas da versão selecionada (${nomeVersao(r.versaoId)}) neste recorte.`;
  }
}

/**
 * As quatro contagens, sempre — inclusive no caso comum de uma versão só, em
 * que aparecem com zero respostas sem versão.
 */
export function quatroContagens(c: ContagemVersoes): { rotulo: string; valor: number }[] {
  return [
    { rotulo: "Respostas existentes", valor: c.total },
    { rotulo: "Com versão identificada", valor: c.comVersao },
    { rotulo: "Sem versão identificada (históricas, não pontuadas)", valor: c.semVersao },
    { rotulo: "Utilizadas na classificação", valor: c.utilizadas },
  ];
}

/**
 * Contagem que a tela pode exibir: enquanto a estrutura da versão não está
 * carregada (ou falhou ao carregar), nada foi classificado — "utilizadas"
 * fica em 0 para não sugerir uma classificação concluída. As demais
 * contagens não dependem da estrutura e seguem iguais.
 */
export function contagemComEstrutura(
  c: ContagemVersoes,
  estruturaPronta: boolean,
): ContagemVersoes {
  return estruturaPronta ? c : { ...c, utilizadas: 0 };
}

/**
 * Há respostas fora da classificação (históricas ou de outra versão)? É o
 * único critério do destaque de atenção — erro de carregamento é tratado à
 * parte e não muda este resultado.
 */
export function haRespostasNaoUtilizadas(c: ContagemVersoes): boolean {
  return c.semVersao > 0 || c.outrasVersoes > 0;
}

/** Texto das contagens nos relatórios (AEP e PGR). */
export function textoContagemRelatorio(c: ContagemVersoes): string {
  return (
    `${c.total} existente(s); ${c.comVersao} com versão identificada; ` +
    `${c.semVersao} sem versão identificada (respostas históricas — não pontuadas)` +
    (c.outrasVersoes > 0 ? `; ${c.outrasVersoes} de outra(s) versão(ões), não somadas` : "") +
    `; ${c.utilizadas} utilizada(s) na classificação.`
  );
}

/** Linha de transparência usada em telas e relatórios. */
export function descreverContagem(c: ContagemVersoes, nomeVersao: string): string {
  return (
    `${c.total} resposta(s) existente(s) · ${c.comVersao} com versão identificada · ` +
    `${c.semVersao} sem versão identificada (histórica, não pontuada)` +
    (c.outrasVersoes > 0 ? ` · ${c.outrasVersoes} de outra(s) versão(ões), não somada(s)` : "") +
    ` · ${c.utilizadas} utilizada(s) na classificação (${nomeVersao})`
  );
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
