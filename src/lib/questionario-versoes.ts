/**
 * Organiza o banco de perguntas por versão. O banco guarda várias versões lado
 * a lado (as antigas continuam lá para ler as respostas coletadas nelas), mas
 * o link público só mostra a versão vigente. Listar tudo junto, ordenado só
 * pela ordem do bloco, intercalava as versões e fazia perguntas antigas
 * parecerem em uso.
 */
export type VersaoBasica = { id: string; codigo: string; nome?: string; vigente: boolean };

export type GrupoVersao<D> = {
  /** `null` = blocos sem versão cadastrada. */
  versao: VersaoBasica | null;
  /** É a versão que o link público entrega. */
  emUso: boolean;
  dims: D[];
};

export function vigenteId(versoes: ReadonlyArray<VersaoBasica>): string | null {
  return versoes.find((v) => v.vigente)?.id ?? null;
}

/** Vigente primeiro; depois as demais na ordem cadastrada; blocos sem versão por último. */
export function agruparDimsPorVersao<D extends { versao_id?: string | null; ordem: number }>(
  dims: ReadonlyArray<D>,
  versoes: ReadonlyArray<VersaoBasica>,
): GrupoVersao<D>[] {
  const idVig = vigenteId(versoes);
  const ordemVersao = [...versoes.filter((v) => v.vigente), ...versoes.filter((v) => !v.vigente)];
  const grupos: GrupoVersao<D>[] = ordemVersao.map((v) => ({
    versao: v,
    emUso: v.id === idVig,
    dims: [],
  }));
  const semVersao: GrupoVersao<D> = { versao: null, emUso: false, dims: [] };
  const porId = new Map(grupos.map((g) => [g.versao!.id, g]));
  for (const d of dims) (porId.get(d.versao_id ?? "") ?? semVersao).dims.push(d);
  return [...grupos, semVersao]
    .filter((g) => g.dims.length > 0)
    .map((g) => ({ ...g, dims: [...g.dims].sort((a, b) => a.ordem - b.ordem) }));
}

export function rotuloGrupoVersao(g: GrupoVersao<unknown>): string {
  if (!g.versao) return "Sem versão — não aparece no link";
  return g.emUso
    ? `${g.versao.codigo} — em uso no link`
    : `${g.versao.codigo} — fora do link (guardada para ler respostas antigas)`;
}
