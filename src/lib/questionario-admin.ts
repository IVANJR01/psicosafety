import {
  COPSOQ_II_BR_DOMINIOS,
  COPSOQ_II_BR_ITENS,
  FONTES_EXPOSICAO_OFENSIVOS,
  VERSAO_COPSOQ_II_BR_CODIGO,
  ehVersaoCopsoqIIBr,
  type ItemCopsoqIIBrDef,
} from "./copsoq";
import type {
  DimensaoExport,
  OpcaoExport,
  PerguntaExport,
  VersaoExport,
} from "./exports/questionario-export";

export const FILTRO_VERSAO_SEM_VERSAO = "__sem_versao__";
export const FILTRO_VERSAO_COPSOQ_OFICIAL = VERSAO_COPSOQ_II_BR_CODIGO;

export const MSG_ERRO_MUTACAO_COPSOQ_OFICIAL =
  "A versão oficial COPSOQ II-Br (copsoq-ii-br-v1) é imutável (licença CC BY-NC-ND 4.0): edição, alteração de alternativas/pontuações e exclusão são bloqueadas.";

export const MSG_ERRO_ESCALA_1_A_5_COPSOQ =
  "Escalas de 1 a 5 não podem ser aplicadas à versão COPSOQ II-Br (Quadro 3 utiliza 0–4, 0–3 ou ocorrências sem semáforo).";

export function versaoEhProtegidaCopsoqIIBr(
  versao?: Pick<VersaoExport, "id" | "codigo"> | string | null,
  catalogo: ReadonlyArray<Pick<VersaoExport, "id" | "codigo">> = [],
): boolean {
  if (!versao) return false;
  if (typeof versao === "string") {
    if (versao === FILTRO_VERSAO_COPSOQ_OFICIAL || ehVersaoCopsoqIIBr(versao)) return true;
    const hit = catalogo.find((v) => v.id === versao || v.codigo === versao);
    return Boolean(hit && hit.codigo === VERSAO_COPSOQ_II_BR_CODIGO);
  }
  return ehVersaoCopsoqIIBr(versao);
}

/**
 * Monta as opções do seletor de versões em `/admin/questionario`, garantindo
 * separação clara entre `interno-v1`, `copsoq-ii-br-v1` (mesmo antes de existir
 * linha no banco remoto) e eventuais dimensões legadas sem `versao_id`.
 */
export function montarOpcoesVersaoAdmin<
  TDim extends { versao_id?: string | null },
  TVersao extends VersaoExport,
>(versoesBanco: ReadonlyArray<TVersao>, dims: ReadonlyArray<TDim>): Array<
  VersaoExport & { somentLeitura: boolean; cadastradaNoBanco: boolean }
> {
  const opcoes: Array<VersaoExport & { somentLeitura: boolean; cadastradaNoBanco: boolean }> =
    versoesBanco.map((v) => ({
      ...v,
      somentLeitura: versaoEhProtegidaCopsoqIIBr(v),
      cadastradaNoBanco: true,
    }));

  if (!opcoes.some((v) => v.codigo === VERSAO_COPSOQ_II_BR_CODIGO)) {
    opcoes.push({
      id: VERSAO_COPSOQ_II_BR_CODIGO,
      codigo: VERSAO_COPSOQ_II_BR_CODIGO,
      nome: "COPSOQ II-Br (versão curta brasileira — oficial)",
      vigente: false,
      somentLeitura: true,
      cadastradaNoBanco: false,
    });
  }

  if (dims.some((d) => !d.versao_id)) {
    opcoes.push({
      id: FILTRO_VERSAO_SEM_VERSAO,
      codigo: "sem-versao",
      nome: "Dimensões sem versão vinculada (legado)",
      vigente: false,
      somentLeitura: false,
      cadastradaNoBanco: true,
    });
  }

  return opcoes;
}

export function escolherVersaoInicialAdmin(
  opcoes: ReadonlyArray<VersaoExport & { somentLeitura: boolean }>,
): string {
  const editavelVigente = opcoes.find((v) => !v.somentLeitura && v.vigente);
  if (editavelVigente) return editavelVigente.id;
  const primeiraEditavel = opcoes.find((v) => !v.somentLeitura);
  if (primeiraEditavel) return primeiraEditavel.id;
  return opcoes[0]?.id ?? FILTRO_VERSAO_COPSOQ_OFICIAL;
}

export function filtrarDimensoesPorVersao<TDim extends { versao_id?: string | null }>(
  dims: ReadonlyArray<TDim>,
  versaoSelecionada: string,
): TDim[] {
  if (!versaoSelecionada) return [];
  if (versaoSelecionada === FILTRO_VERSAO_SEM_VERSAO) {
    return dims.filter((d) => !d.versao_id);
  }
  return dims.filter((d) => d.versao_id === versaoSelecionada);
}

export function filtrarPerguntasPorVersao<
  TDim extends { id: string },
  TPerg extends { dimensao_id: string },
>(dimsFiltradas: ReadonlyArray<TDim>, pergs: ReadonlyArray<TPerg>): TPerg[] {
  const dimIds = new Set(dimsFiltradas.map((d) => d.id));
  return pergs.filter((p) => dimIds.has(p.dimensao_id));
}

/**
 * Valida em tempo de execução (antes de qualquer INSERT/UPDATE/DELETE) que o
 * administrador não está editando, excluindo ou aplicando escalas 1..5 ao COPSOQ II-Br.
 */
export function assertMutacaoPermitidaVersao(params: {
  versaoId?: string | null;
  versoes: ReadonlyArray<Pick<VersaoExport, "id" | "codigo">>;
  escala?: string | null;
  opcoesValores?: ReadonlyArray<number>;
}): void {
  const { versaoId, versoes, escala, opcoesValores } = params;
  if (versaoEhProtegidaCopsoqIIBr(versaoId, versoes)) {
    if (
      escala === "freq" ||
      escala === "grau" ||
      (opcoesValores && opcoesValores.some((v) => v === 5))
    ) {
      throw new Error(MSG_ERRO_ESCALA_1_A_5_COPSOQ);
    }
    throw new Error(MSG_ERRO_MUTACAO_COPSOQ_OFICIAL);
  }
}

export type DominioOficialSomenteLeitura = {
  id: string;
  ordem: number;
  titulo: string;
  itens: ItemCopsoqIIBrDef[];
};

export function construirVisualizacaoOficialCopsoqIIBr(): DominioOficialSomenteLeitura[] {
  return COPSOQ_II_BR_DOMINIOS.map((dom) => ({
    id: dom.id,
    ordem: dom.ordem,
    titulo: dom.titulo,
    itens: COPSOQ_II_BR_ITENS.filter((i) => i.dominioId === dom.id),
  }));
}

/** Gera estrutura somente-leitura compatível com CSV/PDF oficiais (valores Quadro 3 0–4 / 0–3). */
export function montarExportacaoOficialCopsoqIIBr(
  versaoOficialMeta?: VersaoExport | null,
): {
  dims: DimensaoExport[];
  pergs: PerguntaExport[];
  opcs: OpcaoExport[];
  versoes: VersaoExport[];
} {
  const versaoId = versaoOficialMeta?.id ?? VERSAO_COPSOQ_II_BR_CODIGO;
  const versoes: VersaoExport[] = [
    versaoOficialMeta ?? {
      id: versaoId,
      codigo: VERSAO_COPSOQ_II_BR_CODIGO,
      nome: "COPSOQ II-Br (versão curta brasileira)",
      vigente: false,
    },
  ];
  const dims: DimensaoExport[] = COPSOQ_II_BR_DOMINIOS.map((d) => ({
    id: `oficial-${d.id}`,
    slug: d.id,
    titulo: d.titulo,
    descricao: `Domínio ${d.ordem} oficial COPSOQ II-Br (Quadro 3 / Tabela 1)`,
    ordem: d.ordem,
    ativo: true,
    versao_id: versaoId,
  }));

  const pergs: PerguntaExport[] = [];
  const opcs: OpcaoExport[] = [];
  COPSOQ_II_BR_DOMINIOS.forEach((d) => {
    const itens = COPSOQ_II_BR_ITENS.filter((i) => i.dominioId === d.id);
    itens.forEach((it, idx) => {
      const pergId = `oficial-q-${it.codigoOriginal}`;
      pergs.push({
        id: pergId,
        dimensao_id: `oficial-${d.id}`,
        codigo: it.codigoOriginal,
        texto: `${it.enunciado}${it.permiteFontesExposicao ? ` [Fontes: ${FONTES_EXPOSICAO_OFENSIVOS.map((f) => f.rotulo).join(", ")}]` : ""}`,
        escala: "custom",
        reverse: it.codificacaoInvertidaNaEscala || it.direcaoPontuacao === "maior_ponto_menor_risco",
        ordem: idx + 1,
        ativo: true,
      });
      it.opcoes.forEach((opt, optIdx) => {
        opcs.push({
          pergunta_id: pergId,
          valor: opt.valor !== null ? opt.valor : 0,
          rotulo: opt.valor !== null ? opt.rotulo : `${opt.rotulo} (sem pontuação semafórica)`,
          ordem: optIdx + 1,
        });
      });
    });
  });

  return { dims, pergs, opcs, versoes };
}
