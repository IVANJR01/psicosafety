/**
 * Especificação fiel e imutável do COPSOQ II-Br — Versão Curta Brasileira (`copsoq-ii-br-v1`).
 *
 * Fontes primárias verificadas integralmente:
 * 1. GONÇALVES, J. S. Os aspectos psicossociais no trabalho. Tese de Doutorado — UFSCar, 2019
 *    (Apêndice I, p. 33; Apêndice VIII, p. 78–81).
 * 2. GONÇALVES, J. S.; MORIGUCHI, C. S.; CHAVES, T. C.; SATO, T. O. Cross-cultural adaptation
 *    and psychometric properties of the short version of COPSOQ II-Brazil. Revista de Saúde
 *    Pública, v. 55, n. 69, 2021. DOI: 10.11606/s1518-8787.2021055003123.
 * 3. SATO, T. O.; TRICHES, M. I.; MIRANDA, F. M.; LEMES, L. C.; CLAUDIO, A. C. J.;
 *    MORIGUCHI, C. S.; MININEL, V. A. Copenhagen Psychosocial Questionnaire – versão curta
 *    brasileira (COPSOQ II-Br): aplicação e potencialidades para avaliação dos fatores
 *    psicossociais do trabalho no contexto da NR-1. Revista Brasileira de Saúde Ocupacional,
 *    2026, v. 51, e21. DOI: 10.1590/2317-6369/30925pt2026v51e21 (Quadro 3, Tabela 1 e Figura 1).
 */

import { calcularIndicadoresParticipacaoGes, type IndicadoresParticipacaoGes } from "./apuracao-ges";
import type { Answers, Dimension, LikertOption, Question, VersaoQuestionario } from "./copsoq";

export const VERSAO_COPSOQ_II_BR_CODIGO = "copsoq-ii-br-v1" as const;

export const VERSAO_COPSOQ_II_BR_V1: VersaoQuestionario = {
  id: VERSAO_COPSOQ_II_BR_CODIGO,
  codigo: VERSAO_COPSOQ_II_BR_CODIGO,
  nome: "COPSOQ II-Br — Versão Curta Brasileira (Gonçalves, 2019; Sato et al., 2026)",
  vigente: false,
};

export const REFERENCIA_BIBLIOGRAFICA_COPSOQ_II_BR =
  "GONÇALVES, J. S. Os aspectos psicossociais no trabalho. Tese (Doutorado em Fisioterapia) — UFSCar, 2019 (p. 78–81, Apêndice VIII); " +
  "GONÇALVES, J. S. et al. Rev. Saúde Pública, v. 55, n. 69, 2021. DOI: 10.11606/s1518-8787.2021055003123; " +
  "SATO, T. O. et al. Rev Bras Saude Ocup, v. 51, e21, 2026. DOI: 10.1590/2317-6369/30925pt2026v51e21 (Quadro 3, Tabela 1 e Figura 1).";

export const LICENCA_ATRIBUICAO_COPSOQ_II_BR = {
  licencaInstrumento: "CC BY-NC-ND 4.0 (COPSOQ International Network / NRCWE / LAFIPE-UFSCar)",
  licencaArtigo2026: "CC BY 4.0 (Revista Brasileira de Saúde Ocupacional — artigo científico, não se confunde com a licença de uso do instrumento)",
  autorizacaoOriginalTese:
    "Autorização formal registrada no Apêndice I de Gonçalves (2019, p. 33) por Sannie Vester Thorsen (NRCWE, Dinamarca): uso gratuito aberto mantendo integridade e atribuição.",
  regrasUsoComercial: [
    "Uso do questionário gratuito, sem cobrança de licença pela entrega ou acesso ao texto do instrumento em si.",
    "Vedado alterar enunciados, codificações ou recortar itens e continuar identificando o material modificado como 'COPSOQ' ou 'COPSOQ II-Br'.",
    "Permitida a cobrança por serviços técnicos especializados de SST (aplicação, avaliação ocupacional, diagnóstico coletivo, consultoria e elaboração de AEP/PGR).",
    "Não sugerir endosso institucional da COPSOQ International Network ou dos autores brasileiros a serviços comerciais privados.",
  ],
} as const;

export const ORIENTACOES_APENDICE_VIII_COPSOQ_II_BR = {
  introducaoEtica: [
    "A participação é voluntária. Ninguém deve se sentir pressionado a participar.",
    "O participante é anônimo. Os resultados são calculados para os grupos e as respostas de cada participante não poderão ser identificadas.",
    "Todos os funcionários que contribuírem para a pesquisa poderão ver os resultados globais.",
    "O local de trabalho e seus departamentos estão sendo estudados, e não cada um dos funcionários.",
  ],
  instrucaoGeral: "Por favor, escolha a resposta que mais descreve seu ambiente psicossocial de trabalho.",
  instrucaoConflitoTrabalhoFamilia:
    "As próximas duas perguntas são sobre a forma como o seu trabalho afeta a sua vida particular e familiar.",
  instrucaoValoresEmpresa:
    "As próximas quatro perguntas não são sobre o seu próprio trabalho, mas sobre a empresa em que você trabalha.",
  instrucaoSaudeBemEstar:
    "As próximas cinco perguntas são sobre a sua própria saúde e bem-estar. Por favor, tente não distinguir entre sintomas que são causados pelo trabalho e sintomas que se devem a outras causas. Descreva como você está no geral. As perguntas são sobre a sua saúde e bem-estar nas últimas quatro semanas:",
  definicaoBullying:
    "“Bullying” significa que uma pessoa é repetidamente exposta a tratamento desagradável ou degradante, do qual a vítima tem dificuldade para se defender.",
  campoAbertoFinal:
    "Nesta página você pode escrever mais sobre as suas condições de trabalho, estresse, saúde, etc.",
} as const;

export type DominioCopsoqIIBrId =
  | "demandas_no_trabalho"
  | "organizacao_e_conteudo_do_trabalho"
  | "relacoes_interpessoais"
  | "interface_trabalho_individuo"
  | "valores_do_local_de_trabalho"
  | "saude_e_bem_estar"
  | "comportamentos_ofensivos";

export type DimensaoCopsoqIIBrId =
  | "demandas_quantitativas"
  | "ritmo_trabalho"
  | "demandas_emocionais"
  | "influencia_trabalho"
  | "possibilidade_desenvolvimento"
  | "significado_trabalho"
  | "comprometimento_trabalho"
  | "previsibilidade"
  | "reconhecimento"
  | "clareza_papel"
  | "qualidade_lideranca"
  | "suporte_social"
  | "satisfacao_trabalho"
  | "conflitos_trabalho_familia"
  | "confianca_gestao"
  | "justica"
  | "saude_geral"
  | "sintomas_burnout"
  | "sintomas_estresse"
  | "atencao_sexual_indesejada"
  | "ameacas_violencia"
  | "violencia_fisica"
  | "bullying";

export type DirecaoPontuacaoCopsoq =
  | "maior_ponto_maior_risco"
  | "maior_ponto_menor_risco"
  | "sem_pontuacao_registro_ocorrencia";

export type GrupoCodificacaoQuadro3 =
  | "grupo_a_freq_risco_direto"
  | "item_1b_freq_invertido"
  | "grupo_b_freq_protecao"
  | "grupo_b_grau_protecao"
  | "item_13_satisfacao"
  | "itens_14_conflito_trabalho_familia"
  | "item_17_saude_geral"
  | "itens_20_23_comportamentos_ofensivos";

export type FonteExposicaoOfensivoId =
  | "colegas"
  | "gerente_supervisor"
  | "subordinados"
  | "clientes_fregueses_pacientes";

export type OpcaoOfensivo =
  | "Sim, diariamente"
  | "Sim, semanalmente"
  | "Sim, mensalmente"
  | "Sim, poucas vezes"
  | "Não";

export const FONTES_EXPOSICAO_OFENSIVOS: ReadonlyArray<{
  id: FonteExposicaoOfensivoId;
  rotuloQuadro3: string;
  rotulo: string;
}> = [
  { id: "colegas", rotuloQuadro3: "colegas", rotulo: "Colegas" },
  {
    id: "gerente_supervisor",
    rotuloQuadro3: "gerente, supervisor",
    rotulo: "Gerente ou supervisor",
  },
  { id: "subordinados", rotuloQuadro3: "subordinados", rotulo: "Subordinados" },
  {
    id: "clientes_fregueses_pacientes",
    rotuloQuadro3: "clientes, fregueses, pacientes",
    rotulo: "Clientes, fregueses ou pacientes",
  },
] as const;

export const OPCOES_OFENSIVOS_QUADRO3: readonly OpcaoOfensivo[] = [
  "Sim, diariamente",
  "Sim, semanalmente",
  "Sim, mensalmente",
  "Sim, poucas vezes",
  "Não",
] as const;

export type OpcaoItemCopsoqIIBr = {
  /** Valor numérico exato do Quadro 3; `null` para itens 20–23 (não somados em escala). */
  valor: number | null;
  rotulo: string;
};

export const ESCALAS_QUADRO3: Readonly<Record<GrupoCodificacaoQuadro3, readonly OpcaoItemCopsoqIIBr[]>> = {
  grupo_a_freq_risco_direto: [
    { valor: 4, rotulo: "Sempre" },
    { valor: 3, rotulo: "Frequentemente" },
    { valor: 2, rotulo: "Às vezes" },
    { valor: 1, rotulo: "Raramente" },
    { valor: 0, rotulo: "Nunca" },
  ],
  item_1b_freq_invertido: [
    { valor: 0, rotulo: "Sempre" },
    { valor: 1, rotulo: "Frequentemente" },
    { valor: 2, rotulo: "Às vezes" },
    { valor: 3, rotulo: "Raramente" },
    { valor: 4, rotulo: "Nunca" },
  ],
  grupo_b_freq_protecao: [
    { valor: 4, rotulo: "Sempre" },
    { valor: 3, rotulo: "Frequentemente" },
    { valor: 2, rotulo: "Às vezes" },
    { valor: 1, rotulo: "Raramente" },
    { valor: 0, rotulo: "Nunca" },
  ],
  grupo_b_grau_protecao: [
    { valor: 4, rotulo: "Em grande parte" },
    { valor: 3, rotulo: "Em boa parte" },
    { valor: 2, rotulo: "De certa forma" },
    { valor: 1, rotulo: "Pouco" },
    { valor: 0, rotulo: "Muito pouco" },
  ],
  item_13_satisfacao: [
    { valor: 3, rotulo: "Muito satisfeito" },
    { valor: 2, rotulo: "Satisfeito" },
    { valor: 1, rotulo: "Insatisfeito" },
    { valor: 0, rotulo: "Muito insatisfeito" },
  ],
  itens_14_conflito_trabalho_familia: [
    { valor: 3, rotulo: "Sim, com certeza" },
    { valor: 2, rotulo: "Sim, até certo ponto" },
    { valor: 1, rotulo: "Sim, mas muito pouco" },
    { valor: 0, rotulo: "Não, realmente não" },
  ],
  item_17_saude_geral: [
    { valor: 4, rotulo: "Excelente" },
    { valor: 3, rotulo: "Muito boa" },
    { valor: 2, rotulo: "Boa" },
    { valor: 1, rotulo: "Razoável" },
    { valor: 0, rotulo: "Ruim" },
  ],
  itens_20_23_comportamentos_ofensivos: OPCOES_OFENSIVOS_QUADRO3.map((rotulo) => ({
    valor: null,
    rotulo,
  })),
};

export type DominioCopsoqIIBrDef = {
  ordem: number;
  id: DominioCopsoqIIBrId;
  titulo: string;
  dimensoes: readonly DimensaoCopsoqIIBrId[];
};

export const COPSOQ_II_BR_DOMINIOS: readonly DominioCopsoqIIBrDef[] = [
  {
    ordem: 1,
    id: "demandas_no_trabalho",
    titulo: "Demandas no trabalho",
    dimensoes: ["demandas_quantitativas", "ritmo_trabalho", "demandas_emocionais"],
  },
  {
    ordem: 2,
    id: "organizacao_e_conteudo_do_trabalho",
    titulo: "Organização e conteúdo do trabalho",
    dimensoes: [
      "influencia_trabalho",
      "possibilidade_desenvolvimento",
      "significado_trabalho",
      "comprometimento_trabalho",
    ],
  },
  {
    ordem: 3,
    id: "relacoes_interpessoais",
    titulo: "Relações interpessoais",
    dimensoes: [
      "previsibilidade",
      "reconhecimento",
      "clareza_papel",
      "qualidade_lideranca",
      "suporte_social",
    ],
  },
  {
    ordem: 4,
    id: "interface_trabalho_individuo",
    titulo: "Interface trabalho-indivíduo",
    dimensoes: ["satisfacao_trabalho", "conflitos_trabalho_familia"],
  },
  {
    ordem: 5,
    id: "valores_do_local_de_trabalho",
    titulo: "Valores do local de trabalho",
    dimensoes: ["confianca_gestao", "justica"],
  },
  {
    ordem: 6,
    id: "saude_e_bem_estar",
    titulo: "Saúde e bem-estar",
    dimensoes: ["saude_geral", "sintomas_burnout", "sintomas_estresse"],
  },
  {
    ordem: 7,
    id: "comportamentos_ofensivos",
    titulo: "Comportamentos ofensivos",
    dimensoes: [
      "atencao_sexual_indesejada",
      "ameacas_violencia",
      "violencia_fisica",
      "bullying",
    ],
  },
] as const;

export type CategoriaCopsoqIIBr = "Seguro" | "Atenção" | "Risco";

export type DimensaoCopsoqIIBrDef =
  | {
      numero: number;
      id: Exclude<
        DimensaoCopsoqIIBrId,
        "atencao_sexual_indesejada" | "ameacas_violencia" | "violencia_fisica" | "bullying"
      >;
      titulo: string;
      dominioId: Exclude<DominioCopsoqIIBrId, "comportamentos_ofensivos">;
      codigosItens: readonly string[];
      escalaSoma: readonly [number, number];
      direcaoPontuacao: "maior_ponto_maior_risco" | "maior_ponto_menor_risco";
      semClassificacaoSemaforo: false;
      faixas: {
        seguro: readonly [number, number];
        atencao: readonly [number, number] | null;
        risco: readonly [number, number];
      };
    }
  | {
      numero: number;
      id: "atencao_sexual_indesejada" | "ameacas_violencia" | "violencia_fisica" | "bullying";
      titulo: string;
      dominioId: "comportamentos_ofensivos";
      codigosItens: readonly [string];
      escalaSoma: null;
      direcaoPontuacao: "sem_pontuacao_registro_ocorrencia";
      semClassificacaoSemaforo: true;
      faixas: null;
    };

export const COPSOQ_II_BR_DIMENSOES: readonly DimensaoCopsoqIIBrDef[] = [
  {
    numero: 1,
    id: "demandas_quantitativas",
    titulo: "Demandas quantitativas",
    dominioId: "demandas_no_trabalho",
    codigosItens: ["1A", "1B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_maior_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [0, 3], atencao: [4, 4], risco: [5, 8] },
  },
  {
    numero: 2,
    id: "ritmo_trabalho",
    titulo: "Ritmo de trabalho",
    dominioId: "demandas_no_trabalho",
    codigosItens: ["2A", "2B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_maior_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [0, 3], atencao: [4, 5], risco: [6, 8] },
  },
  {
    numero: 3,
    id: "demandas_emocionais",
    titulo: "Demandas emocionais",
    dominioId: "demandas_no_trabalho",
    codigosItens: ["3A", "3B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_maior_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [0, 3], atencao: [4, 4], risco: [5, 8] },
  },
  {
    numero: 4,
    id: "influencia_trabalho",
    titulo: "Influência no trabalho",
    dominioId: "organizacao_e_conteudo_do_trabalho",
    codigosItens: ["4A", "4B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_menor_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [5, 8], atencao: [4, 4], risco: [0, 3] },
  },
  {
    numero: 5,
    id: "possibilidade_desenvolvimento",
    titulo: "Possibilidade de desenvolvimento",
    dominioId: "organizacao_e_conteudo_do_trabalho",
    codigosItens: ["5A", "5B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_menor_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [5, 8], atencao: [4, 4], risco: [0, 3] },
  },
  {
    numero: 6,
    id: "significado_trabalho",
    titulo: "Significado do trabalho",
    dominioId: "organizacao_e_conteudo_do_trabalho",
    codigosItens: ["6A", "6B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_menor_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [6, 8], atencao: [5, 5], risco: [0, 4] },
  },
  {
    numero: 7,
    id: "comprometimento_trabalho",
    titulo: "Comprometimento com o trabalho",
    dominioId: "organizacao_e_conteudo_do_trabalho",
    codigosItens: ["7A", "7B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_menor_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [5, 8], atencao: [4, 4], risco: [0, 3] },
  },
  {
    numero: 8,
    id: "previsibilidade",
    titulo: "Previsibilidade",
    dominioId: "relacoes_interpessoais",
    codigosItens: ["8A", "8B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_menor_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [5, 8], atencao: [4, 4], risco: [0, 3] },
  },
  {
    numero: 9,
    id: "reconhecimento",
    titulo: "Reconhecimento",
    dominioId: "relacoes_interpessoais",
    codigosItens: ["9A", "9B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_menor_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [5, 8], atencao: [4, 4], risco: [0, 3] },
  },
  {
    numero: 10,
    id: "clareza_papel",
    titulo: "Clareza do papel",
    dominioId: "relacoes_interpessoais",
    codigosItens: ["10A", "10B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_menor_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [6, 8], atencao: [4, 5], risco: [0, 3] },
  },
  {
    numero: 11,
    id: "qualidade_lideranca",
    titulo: "Qualidade da liderança",
    dominioId: "relacoes_interpessoais",
    codigosItens: ["11A", "11B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_menor_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [5, 8], atencao: [4, 4], risco: [0, 3] },
  },
  {
    numero: 12,
    id: "suporte_social",
    titulo: "Suporte social",
    dominioId: "relacoes_interpessoais",
    codigosItens: ["12A", "12B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_menor_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [6, 8], atencao: [4, 5], risco: [0, 3] },
  },
  {
    numero: 13,
    id: "satisfacao_trabalho",
    titulo: "Satisfação no trabalho",
    dominioId: "interface_trabalho_individuo",
    codigosItens: ["13"],
    escalaSoma: [0, 3],
    direcaoPontuacao: "maior_ponto_menor_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [2, 3], atencao: null, risco: [0, 1] },
  },
  {
    numero: 14,
    id: "conflitos_trabalho_familia",
    titulo: "Conflitos trabalho e família",
    dominioId: "interface_trabalho_individuo",
    codigosItens: ["14A", "14B"],
    escalaSoma: [0, 6],
    direcaoPontuacao: "maior_ponto_maior_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [0, 2], atencao: [3, 3], risco: [4, 6] },
  },
  {
    numero: 15,
    id: "confianca_gestao",
    titulo: "Confiança na gestão",
    dominioId: "valores_do_local_de_trabalho",
    codigosItens: ["15A", "15B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_menor_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [5, 8], atencao: [4, 4], risco: [0, 3] },
  },
  {
    numero: 16,
    id: "justica",
    titulo: "Justiça",
    dominioId: "valores_do_local_de_trabalho",
    codigosItens: ["16A", "16B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_menor_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [5, 8], atencao: [4, 4], risco: [0, 3] },
  },
  {
    numero: 17,
    id: "saude_geral",
    titulo: "Saúde geral",
    dominioId: "saude_e_bem_estar",
    codigosItens: ["17"],
    escalaSoma: [0, 4],
    direcaoPontuacao: "maior_ponto_menor_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [3, 4], atencao: [2, 2], risco: [0, 1] },
  },
  {
    numero: 18,
    id: "sintomas_burnout",
    titulo: "Sintomas de burnout",
    dominioId: "saude_e_bem_estar",
    codigosItens: ["18A", "18B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_maior_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [0, 2], atencao: [3, 3], risco: [4, 8] },
  },
  {
    numero: 19,
    id: "sintomas_estresse",
    titulo: "Sintomas de estresse",
    dominioId: "saude_e_bem_estar",
    codigosItens: ["19A", "19B"],
    escalaSoma: [0, 8],
    direcaoPontuacao: "maior_ponto_maior_risco",
    semClassificacaoSemaforo: false,
    faixas: { seguro: [0, 2], atencao: [3, 3], risco: [4, 8] },
  },
  {
    numero: 20,
    id: "atencao_sexual_indesejada",
    titulo: "Atenção sexual indesejada",
    dominioId: "comportamentos_ofensivos",
    codigosItens: ["20"],
    escalaSoma: null,
    direcaoPontuacao: "sem_pontuacao_registro_ocorrencia",
    semClassificacaoSemaforo: true,
    faixas: null,
  },
  {
    numero: 21,
    id: "ameacas_violencia",
    titulo: "Ameaças de violência",
    dominioId: "comportamentos_ofensivos",
    codigosItens: ["21"],
    escalaSoma: null,
    direcaoPontuacao: "sem_pontuacao_registro_ocorrencia",
    semClassificacaoSemaforo: true,
    faixas: null,
  },
  {
    numero: 22,
    id: "violencia_fisica",
    titulo: "Violência física",
    dominioId: "comportamentos_ofensivos",
    codigosItens: ["22"],
    escalaSoma: null,
    direcaoPontuacao: "sem_pontuacao_registro_ocorrencia",
    semClassificacaoSemaforo: true,
    faixas: null,
  },
  {
    numero: 23,
    id: "bullying",
    titulo: "Bullying",
    dominioId: "comportamentos_ofensivos",
    codigosItens: ["23"],
    escalaSoma: null,
    direcaoPontuacao: "sem_pontuacao_registro_ocorrencia",
    semClassificacaoSemaforo: true,
    faixas: null,
  },
] as const;

export type ItemCopsoqIIBrDef = {
  identificador: string;
  codigoOriginal: string;
  dominioId: DominioCopsoqIIBrId;
  dominio: string;
  dimensaoId: DimensaoCopsoqIIBrId;
  dimensao: string;
  enunciado: string;
  grupoCodificacao: GrupoCodificacaoQuadro3;
  opcoes: readonly OpcaoItemCopsoqIIBr[];
  direcaoPontuacao: DirecaoPontuacaoCopsoq;
  codificacaoInvertidaNaEscala: boolean;
  permiteFontesExposicao: boolean;
  fontesExposicao?: typeof FONTES_EXPOSICAO_OFENSIVOS;
  versao: typeof VERSAO_COPSOQ_II_BR_CODIGO;
  referenciaBibliografica: string;
};

type ItemSpec = {
  codigo: string;
  dimensaoId: DimensaoCopsoqIIBrId;
  enunciado: string;
  grupoCodificacao: GrupoCodificacaoQuadro3;
};

const DOMINIO_BY_ID = new Map(COPSOQ_II_BR_DOMINIOS.map((d) => [d.id, d]));
const DIMENSAO_BY_ID = new Map(COPSOQ_II_BR_DIMENSOES.map((d) => [d.id, d]));

const ITENS_SPEC: readonly ItemSpec[] = [
  // Domínio 1 — Demandas no trabalho
  {
    codigo: "1A",
    dimensaoId: "demandas_quantitativas",
    enunciado: "Você atrasa a entrega do seu trabalho?",
    grupoCodificacao: "grupo_a_freq_risco_direto",
  },
  {
    codigo: "1B",
    dimensaoId: "demandas_quantitativas",
    enunciado: "O tempo para realizar as suas tarefas no trabalho é suficiente?",
    grupoCodificacao: "item_1b_freq_invertido",
  },
  {
    codigo: "2A",
    dimensaoId: "ritmo_trabalho",
    enunciado: "É necessário manter um ritmo acelerado no trabalho?",
    grupoCodificacao: "grupo_a_freq_risco_direto",
  },
  {
    codigo: "2B",
    dimensaoId: "ritmo_trabalho",
    enunciado: "Você trabalha em ritmo acelerado ao longo de toda jornada?",
    grupoCodificacao: "grupo_a_freq_risco_direto",
  },
  {
    codigo: "3A",
    dimensaoId: "demandas_emocionais",
    enunciado: "Seu trabalho coloca você em situações emocionalmente desgastantes?",
    grupoCodificacao: "grupo_a_freq_risco_direto",
  },
  {
    codigo: "3B",
    dimensaoId: "demandas_emocionais",
    enunciado: "Você tem que lidar com os problemas pessoais de outras pessoas como parte do seu trabalho?",
    grupoCodificacao: "grupo_a_freq_risco_direto",
  },

  // Domínio 2 — Organização e conteúdo do trabalho
  {
    codigo: "4A",
    dimensaoId: "influencia_trabalho",
    enunciado: "Você tem um alto grau de influência nas decisões sobre o seu trabalho?",
    grupoCodificacao: "grupo_b_freq_protecao",
  },
  {
    codigo: "4B",
    dimensaoId: "influencia_trabalho",
    enunciado: "Você pode interferir na quantidade de trabalho atribuída a você?",
    grupoCodificacao: "grupo_b_freq_protecao",
  },
  {
    codigo: "5A",
    dimensaoId: "possibilidade_desenvolvimento",
    enunciado: "Você tem a possibilidade de aprender coisas novas através do seu trabalho?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "5B",
    dimensaoId: "possibilidade_desenvolvimento",
    enunciado: "O seu trabalho exige que você tome iniciativas?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "6A",
    dimensaoId: "significado_trabalho",
    enunciado: "O seu trabalho é significativo?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "6B",
    dimensaoId: "significado_trabalho",
    enunciado: "Você sente que o trabalho que você faz é importante?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "7A",
    dimensaoId: "comprometimento_trabalho",
    enunciado: "Você sente que o seu local de trabalho é muito importante para você?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "7B",
    dimensaoId: "comprometimento_trabalho",
    enunciado: "Você recomendaria a um amigo que se candidatasse a uma vaga no seu local de trabalho?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },

  // Domínio 3 — Relações interpessoais
  {
    codigo: "8A",
    dimensaoId: "previsibilidade",
    enunciado: "No seu local de trabalho, você é informado antecipadamente sobre decisões importantes, mudanças ou planos para o futuro?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "8B",
    dimensaoId: "previsibilidade",
    enunciado: "Você recebe toda a informação necessária para fazer bem o seu trabalho?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "9A",
    dimensaoId: "reconhecimento",
    enunciado: "O seu trabalho é reconhecido e valorizado pelos seus superiores?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "9B",
    dimensaoId: "reconhecimento",
    enunciado: "Você é tratado de forma justa no seu local de trabalho?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "10A",
    dimensaoId: "clareza_papel",
    enunciado: "O seu trabalho tem objetivos/metas claros(as)?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "10B",
    dimensaoId: "clareza_papel",
    enunciado: "Você sabe exatamente o que se espera de você no trabalho?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "11A",
    dimensaoId: "qualidade_lideranca",
    enunciado: "Você diria que o seu superior imediato dá alta prioridade para a satisfação com trabalho?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "11B",
    dimensaoId: "qualidade_lideranca",
    enunciado: "Você diria que o seu superior imediato é bom no planejamento do trabalho?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "12A",
    dimensaoId: "suporte_social",
    enunciado: "Com que frequência o seu superior imediato está disposto a ouvir os seus problemas no trabalho?",
    grupoCodificacao: "grupo_b_freq_protecao",
  },
  {
    codigo: "12B",
    dimensaoId: "suporte_social",
    enunciado: "Com que frequência você recebe ajuda e suporte do seu superior imediato?",
    grupoCodificacao: "grupo_b_freq_protecao",
  },

  // Domínio 4 — Interface trabalho-indivíduo
  {
    codigo: "13",
    dimensaoId: "satisfacao_trabalho",
    enunciado: "Qual o seu nível de satisfação com o seu trabalho como um todo, considerando todos os aspectos?",
    grupoCodificacao: "item_13_satisfacao",
  },
  {
    codigo: "14A",
    dimensaoId: "conflitos_trabalho_familia",
    enunciado: "Você sente que o seu trabalho consome tanto sua energia que ele tem um efeito negativo na sua vida particular?",
    grupoCodificacao: "itens_14_conflito_trabalho_familia",
  },
  {
    codigo: "14B",
    dimensaoId: "conflitos_trabalho_familia",
    enunciado: "Você sente que o seu trabalho ocupa tanto tempo que ele tem um efeito negativo na sua vida particular?",
    grupoCodificacao: "itens_14_conflito_trabalho_familia",
  },

  // Domínio 5 — Valores do local de trabalho
  {
    codigo: "15A",
    dimensaoId: "confianca_gestao",
    enunciado: "Você pode confiar nas informações que vêm dos seus superiores?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "15B",
    dimensaoId: "confianca_gestao",
    enunciado: "Os seus superiores confiam que os funcionários farão bem seu trabalho?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "16A",
    dimensaoId: "justica",
    enunciado: "Os conflitos são resolvidos de forma justa?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },
  {
    codigo: "16B",
    dimensaoId: "justica",
    enunciado: "O trabalho é distribuído de forma justa?",
    grupoCodificacao: "grupo_b_grau_protecao",
  },

  // Domínio 6 — Saúde e bem-estar
  {
    codigo: "17",
    dimensaoId: "saude_geral",
    enunciado: "Em geral, você diria que a sua saúde é:",
    grupoCodificacao: "item_17_saude_geral",
  },
  {
    codigo: "18A",
    dimensaoId: "sintomas_burnout",
    enunciado: "Com que frequência você tem se sentido fisicamente esgotado?",
    grupoCodificacao: "grupo_a_freq_risco_direto",
  },
  {
    codigo: "18B",
    dimensaoId: "sintomas_burnout",
    enunciado: "Com que frequência você tem se sentido emocionalmente esgotado?",
    grupoCodificacao: "grupo_a_freq_risco_direto",
  },
  {
    codigo: "19A",
    dimensaoId: "sintomas_estresse",
    enunciado: "Com que frequência você tem se sentido estressado?",
    grupoCodificacao: "grupo_a_freq_risco_direto",
  },
  {
    codigo: "19B",
    dimensaoId: "sintomas_estresse",
    enunciado: "Com que frequência você tem se sentido irritado?",
    grupoCodificacao: "grupo_a_freq_risco_direto",
  },

  // Domínio 7 — Comportamentos ofensivos
  {
    codigo: "20",
    dimensaoId: "atencao_sexual_indesejada",
    enunciado: "Você foi exposto a atenção sexual indesejada no seu local de trabalho durante os últimos 12 meses?",
    grupoCodificacao: "itens_20_23_comportamentos_ofensivos",
  },
  {
    codigo: "21",
    dimensaoId: "ameacas_violencia",
    enunciado: "Você foi exposto a ameaças de violência no seu local de trabalho nos últimos 12 meses?",
    grupoCodificacao: "itens_20_23_comportamentos_ofensivos",
  },
  {
    codigo: "22",
    dimensaoId: "violencia_fisica",
    enunciado: "Você foi exposto a violência física em seu local de trabalho durante os últimos 12 meses?",
    grupoCodificacao: "itens_20_23_comportamentos_ofensivos",
  },
  {
    codigo: "23",
    dimensaoId: "bullying",
    enunciado: "Você foi exposto a “bullying” no seu local de trabalho nos últimos 12 meses?",
    grupoCodificacao: "itens_20_23_comportamentos_ofensivos",
  },
];

export const COPSOQ_II_BR_ITENS: readonly ItemCopsoqIIBrDef[] = ITENS_SPEC.map((spec) => {
  const dim = DIMENSAO_BY_ID.get(spec.dimensaoId)!;
  const dom = DOMINIO_BY_ID.get(dim.dominioId)!;
  const ehOfensivo = spec.grupoCodificacao === "itens_20_23_comportamentos_ofensivos";
  return {
    identificador: `${VERSAO_COPSOQ_II_BR_CODIGO}:${spec.codigo}`,
    codigoOriginal: spec.codigo,
    dominioId: dom.id,
    dominio: dom.titulo,
    dimensaoId: dim.id,
    dimensao: dim.titulo,
    enunciado: spec.enunciado,
    grupoCodificacao: spec.grupoCodificacao,
    opcoes: ESCALAS_QUADRO3[spec.grupoCodificacao],
    direcaoPontuacao: dim.direcaoPontuacao,
    codificacaoInvertidaNaEscala: spec.codigo === "1B",
    permiteFontesExposicao: ehOfensivo,
    fontesExposicao: ehOfensivo ? FONTES_EXPOSICAO_OFENSIVOS : undefined,
    versao: VERSAO_COPSOQ_II_BR_CODIGO,
    referenciaBibliografica: REFERENCIA_BIBLIOGRAFICA_COPSOQ_II_BR,
  };
});

export const ITEM_COPSOQ_BY_CODIGO = new Map(
  COPSOQ_II_BR_ITENS.map((item) => [item.codigoOriginal, item]),
);

/**
 * Representação compatível com `Dimension[]` (7 domínios oficiais com os 40 itens),
 * utilizável pela interface de coleta (`q.$codigo`), inventário/AEP e `dimensoesDaVersao()`.
 * Itens de Comportamentos ofensivos recebem valores de índice apenas para seleção da alternativa
 * em UI sem conversão numérica para soma de risco.
 */
export const COPSOQ_II_BR_DIMENSOES_POR_DOMINIO: Dimension[] = COPSOQ_II_BR_DOMINIOS.map((dom) => {
  const itens = COPSOQ_II_BR_ITENS.filter((i) => i.dominioId === dom.id);
  const questions: Question[] = itens.map((item) => {
    const scale: LikertOption[] = item.opcoes.map((opt, idx) => ({
      value: opt.valor !== null ? opt.valor : 4 - idx,
      label: opt.rotulo,
    }));
    return {
      id: item.codigoOriginal,
      text: item.enunciado,
      scale,
      reverse: item.codificacaoInvertidaNaEscala || item.direcaoPontuacao === "maior_ponto_menor_risco",
    };
  });
  return {
    id: dom.id,
    title: dom.titulo,
    description: `COPSOQ II-Br — ${dom.dimensoes.map((dId) => DIMENSAO_BY_ID.get(dId)!.titulo).join(" · ")}`,
    questions,
  };
});

/** Lista com as 23 dimensões operacionais no formato `Dimension[]`. */
export const COPSOQ_II_BR_DIMENSOES_23: Dimension[] = COPSOQ_II_BR_DIMENSOES.map((dim) => {
  const itens = dim.codigosItens.map((c) => ITEM_COPSOQ_BY_CODIGO.get(c)!);
  const dom = DOMINIO_BY_ID.get(dim.dominioId)!;
  return {
    id: dim.id,
    title: dim.titulo,
    description: `${dom.titulo} (${dim.codigosItens.join(", ")})`,
    questions: itens.map((item) => ({
      id: item.codigoOriginal,
      text: item.enunciado,
      scale: item.opcoes.map((opt, idx) => ({
        value: opt.valor !== null ? opt.valor : 4 - idx,
        label: opt.rotulo,
      })),
      reverse:
        item.codificacaoInvertidaNaEscala || item.direcaoPontuacao === "maior_ponto_menor_risco",
    })),
  };
});

/** Respostas brutas aceitas no COPSOQ II-Br (números dos itens 1A..19B, opções/códigos 20..23 e fontes `<codigo>_fontes`). */
export type AnswersCopsoqIIBr = Record<string, unknown>;

export function chaveFontesOfensivo(codigo: "20" | "21" | "22" | "23" | string): string {
  return `${codigo}_fontes`;
}

export function normalizarOpcaoOfensivo(raw: unknown): OpcaoOfensivo | null {
  if (typeof raw === "string") {
    const s = raw.trim().toLowerCase();
    if (s.includes("diaria")) return "Sim, diariamente";
    if (s.includes("seman")) return "Sim, semanalmente";
    if (s.includes("mensal")) return "Sim, mensalmente";
    if (s.includes("poucas")) return "Sim, poucas vezes";
    if (s === "nao" || s === "não") return "Não";
    return null;
  }
  if (typeof raw === "number" && Number.isInteger(raw)) {
    // Mapeamento de armazenamento de formulário quando salvo como enum discreto 4..0
    const porIndice: Record<number, OpcaoOfensivo> = {
      4: "Sim, diariamente",
      3: "Sim, semanalmente",
      2: "Sim, mensalmente",
      1: "Sim, poucas vezes",
      0: "Não",
    };
    return porIndice[raw] ?? null;
  }
  return null;
}

export function normalizarFontesExposicao(raw: unknown): FonteExposicaoOfensivoId[] {
  if (!Array.isArray(raw)) return [];
  const validos = new Set<FonteExposicaoOfensivoId>();
  for (const item of raw) {
    const s = String(item ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
    if (!s) continue;
    if (s === "colegas" || s.includes("colega")) validos.add("colegas");
    else if (s === "gerente_supervisor" || s.includes("gerente") || s.includes("supervisor"))
      validos.add("gerente_supervisor");
    else if (s === "subordinados" || s.includes("subordinado")) validos.add("subordinados");
    else if (
      s === "clientes_fregueses_pacientes" ||
      s.includes("cliente") ||
      s.includes("fregu") ||
      s.includes("paciente")
    )
      validos.add("clientes_fregueses_pacientes");
  }
  return [...validos];
}

export type ResultadoOcorrenciaOfensivoCopsoq = {
  dimensaoId: "atencao_sexual_indesejada" | "ameacas_violencia" | "violencia_fisica" | "bullying";
  codigoItem: "20" | "21" | "22" | "23";
  exposto: boolean | null;
  opcaoSelecionada: OpcaoOfensivo | null;
  fontes: FonteExposicaoOfensivoId[];
  semClassificacaoSemaforo: true;
  observacao: string;
};

export function avaliarOcorrenciaOfensivoCopsoqIIBr(
  codigoItem: "20" | "21" | "22" | "23",
  answers: AnswersCopsoqIIBr,
): ResultadoOcorrenciaOfensivoCopsoq {
  const item = ITEM_COPSOQ_BY_CODIGO.get(codigoItem)!;
  const opcao = normalizarOpcaoOfensivo(answers[codigoItem]);
  const exposto = opcao === null ? null : opcao !== "Não";
  const fontesBrutas = normalizarFontesExposicao(answers[chaveFontesOfensivo(codigoItem)]);
  return {
    dimensaoId: item.dimensaoId as ResultadoOcorrenciaOfensivoCopsoq["dimensaoId"],
    codigoItem,
    exposto,
    opcaoSelecionada: opcao,
    fontes: exposto ? fontesBrutas : [],
    semClassificacaoSemaforo: true,
    observacao:
      "Comportamentos ofensivos (Quadro 3 / Tabela 1, Sato et al., 2026) não recebem pontuação nem classificação semafórica; requerem suporte imediato, canal protegido e prevenção.",
  };
}

export type ResultadoDimensaoIndividualCopsoqIIBr =
  | {
      status: "classificado";
      dimensaoId: DimensaoCopsoqIIBrId;
      titulo: string;
      soma: number;
      categoria: CategoriaCopsoqIIBr;
      itensRespondidos: number;
      totalItens: number;
    }
  | {
      status: "incompleta";
      dimensaoId: DimensaoCopsoqIIBrId;
      titulo: string;
      soma: null;
      categoria: null;
      itensRespondidos: number;
      totalItens: number;
      motivo: string;
    }
  | {
      status: "sem_classificacao_semaforo";
      dimensaoId: "atencao_sexual_indesejada" | "ameacas_violencia" | "violencia_fisica" | "bullying";
      titulo: string;
      soma: null;
      categoria: null;
      ocorrencia: ResultadoOcorrenciaOfensivoCopsoq;
    };

/**
 * Pontua UMA dimensão do COPSOQ II-Br para um único trabalhador com fidelidade à Tabela 1 (Sato et al., 2026):
 * - Soma estrita dos itens da dimensão conforme os valores do Quadro 3;
 * - NUNCA substitui item ausente por 0 nem usa corte de 50% (incompleto => `status: "incompleta"`);
 * - NUNCA classifica Comportamentos ofensivos por semáforo;
 * - Respeita `Satisfação no trabalho` sem faixa intermediária (`Atenção`).
 */
export function pontuarDimensaoIndividualCopsoqIIBr(
  dimId: DimensaoCopsoqIIBrId,
  answers: AnswersCopsoqIIBr,
): ResultadoDimensaoIndividualCopsoqIIBr {
  const dim = DIMENSAO_BY_ID.get(dimId);
  if (!dim) {
    throw new Error(`Dimensão COPSOQ II-Br desconhecida: ${dimId}`);
  }

  if (dim.semClassificacaoSemaforo) {
    return {
      status: "sem_classificacao_semaforo",
      dimensaoId: dim.id,
      titulo: dim.titulo,
      soma: null,
      categoria: null,
      ocorrencia: avaliarOcorrenciaOfensivoCopsoqIIBr(
        dim.codigosItens[0] as "20" | "21" | "22" | "23",
        answers,
      ),
    };
  }

  const valores: number[] = [];
  for (const codigo of dim.codigosItens) {
    const item = ITEM_COPSOQ_BY_CODIGO.get(codigo)!;
    const raw = answers[codigo];
    if (typeof raw !== "number" || !Number.isInteger(raw)) continue;
    const valoresValidos = item.opcoes
      .map((o) => o.valor)
      .filter((v): v is number => v !== null);
    if (!valoresValidos.includes(raw)) continue;
    valores.push(raw);
  }

  const totalItens = dim.codigosItens.length;
  const respondidas = valores.length;
  if (respondidas < totalItens) {
    return {
      status: "incompleta",
      dimensaoId: dim.id,
      titulo: dim.titulo,
      soma: null,
      categoria: null,
      itensRespondidos: respondidas,
      totalItens,
      motivo:
        respondidas === 0
          ? "Sem respostas válidas para esta dimensão."
          : `Dimensão incompleta (${respondidas}/${totalItens} itens respondidos). O COPSOQ II-Br não prevê substituição por zero nem regra universal de 50%.`,
    };
  }

  const soma = valores.reduce((a, b) => a + b, 0);
  const inRange = (val: number, faixa: readonly [number, number] | null) =>
    faixa !== null && val >= faixa[0] && val <= faixa[1];

  let categoria: CategoriaCopsoqIIBr;
  if (inRange(soma, dim.faixas.seguro)) categoria = "Seguro";
  else if (inRange(soma, dim.faixas.atencao)) categoria = "Atenção";
  else if (inRange(soma, dim.faixas.risco)) categoria = "Risco";
  else {
    throw new Error(`Soma ${soma} fora das faixas da Tabela 1 para ${dim.id}`);
  }

  return {
    status: "classificado",
    dimensaoId: dim.id,
    titulo: dim.titulo,
    soma,
    categoria,
    itensRespondidos: respondidas,
    totalItens,
  };
}

export type DistribuicaoColetivaDimensaoCopsoqIIBr = {
  dimensaoId: Exclude<
    DimensaoCopsoqIIBrId,
    "atencao_sexual_indesejada" | "ameacas_violencia" | "violencia_fisica" | "bullying"
  >;
  numero: number;
  titulo: string;
  dominioId: DominioCopsoqIIBrId;
  /** Quantidade de trabalhadores com todos os itens válidos nesta dimensão. */
  nValidos: number;
  /** Quantidade de respostas com dimensão incompleta (excluídas sem imputação de zero). */
  nIncompletos: number;
  nSeguro: number;
  nAtencao: number;
  nRisco: number;
  /** Percentual de trabalhadores classificados em Seguro (0–100). */
  pctSeguro: number;
  /** Percentual em Atenção (0–100), ou `null` em `Satisfação no trabalho` (sem faixa intermediária). */
  pctAtencao: number | null;
  /** Percentual de trabalhadores classificados em Risco (0–100). */
  pctRisco: number;
  temCategoriaAtencao: boolean;
};

export type ConsolidadoOfensivoCopsoqIIBr = {
  dimensaoId: "atencao_sexual_indesejada" | "ameacas_violencia" | "violencia_fisica" | "bullying";
  numero: number;
  titulo: string;
  codigoItem: "20" | "21" | "22" | "23";
  nRespondidos: number;
  nOcorrencias: number;
  nSemExposicao: number;
  percentualExposicao: number | null;
  porFrequencia: Record<OpcaoOfensivo, number>;
  porFonte: Record<FonteExposicaoOfensivoId, number>;
  semClassificacaoSemaforo: true;
};

export type ResultadoColetivoGesCopsoqIIBr = {
  versao: typeof VERSAO_COPSOQ_II_BR_CODIGO;
  participacao: IndicadoresParticipacaoGes;
  /** Distribuição percentual em Seguro / Atenção / Risco (Figura 1, Sato et al., 2026) das 19 dimensões. */
  distribuicaoDimensoes: DistribuicaoColetivaDimensaoCopsoqIIBr[];
  /** Registro protegido dos 4 comportamentos ofensivos (sem classificação semafórica). */
  comportamentosOfensivos: ConsolidadoOfensivoCopsoqIIBr[];
  /** Nunca gera P ou S nem classifica por média genérica de percentuais. */
  conversaoAutomaticaPxS: false;
  observacoes: string[];
};

/**
 * Calcula a distribuição coletiva por GES conforme Figura 1 e orientações de Sato et al. (2026):
 * 1) Pontua individualmente cada trabalhador nas 19 dimensões (sem imputar zeros);
 * 2) Classifica cada trabalhador em Seguro / Atenção / Risco segundo Tabela 1;
 * 3) Calcula os percentuais coletivos de trabalhadores em cada categoria por dimensão;
 * 4) Consolida ocorrências e fontes dos 4 itens de Comportamentos ofensivos sem semáforo;
 * 5) Preserva indicadores de participação e advertências de grupos pequenos/trabalhador único.
 */
export function apurarColetivoCopsoqIIBrPorGes(params: {
  respostas: ReadonlyArray<{ answers: Answers | AnswersCopsoqIIBr }>;
  trabalhadoresCadastrados: number | null;
}): ResultadoColetivoGesCopsoqIIBr {
  const participacao = calcularIndicadoresParticipacaoGes({
    nRespostas: params.respostas.length,
    trabalhadoresCadastrados: params.trabalhadoresCadastrados,
  });

  const distribuicaoDimensoes: DistribuicaoColetivaDimensaoCopsoqIIBr[] = [];
  const comportamentosOfensivos: ConsolidadoOfensivoCopsoqIIBr[] = [];

  for (const dim of COPSOQ_II_BR_DIMENSOES) {
    if (dim.semClassificacaoSemaforo) {
      const porFrequencia: Record<OpcaoOfensivo, number> = {
        "Sim, diariamente": 0,
        "Sim, semanalmente": 0,
        "Sim, mensalmente": 0,
        "Sim, poucas vezes": 0,
        Não: 0,
      };
      const porFonte: Record<FonteExposicaoOfensivoId, number> = {
        colegas: 0,
        gerente_supervisor: 0,
        subordinados: 0,
        clientes_fregueses_pacientes: 0,
      };
      let nRespondidos = 0;
      let nOcorrencias = 0;
      let nSemExposicao = 0;

      for (const r of params.respostas) {
        const av = avaliarOcorrenciaOfensivoCopsoqIIBr(
          dim.codigosItens[0] as "20" | "21" | "22" | "23",
          r.answers as AnswersCopsoqIIBr,
        );
        if (av.opcaoSelecionada === null) continue;
        nRespondidos += 1;
        porFrequencia[av.opcaoSelecionada] += 1;
        if (av.exposto) {
          nOcorrencias += 1;
          for (const f of av.fontes) {
            porFonte[f] += 1;
          }
        } else {
          nSemExposicao += 1;
        }
      }

      comportamentosOfensivos.push({
        dimensaoId: dim.id,
        numero: dim.numero,
        titulo: dim.titulo,
        codigoItem: dim.codigosItens[0] as "20" | "21" | "22" | "23",
        nRespondidos,
        nOcorrencias,
        nSemExposicao,
        percentualExposicao:
          nRespondidos > 0 ? Math.round((nOcorrencias / nRespondidos) * 1000) / 10 : null,
        porFrequencia,
        porFonte,
        semClassificacaoSemaforo: true,
      });
      continue;
    }

    let nValidos = 0;
    let nIncompletos = 0;
    let nSeguro = 0;
    let nAtencao = 0;
    let nRisco = 0;

    for (const r of params.respostas) {
      const res = pontuarDimensaoIndividualCopsoqIIBr(dim.id, r.answers as AnswersCopsoqIIBr);
      if (res.status === "incompleta") {
        nIncompletos += 1;
        continue;
      }
      if (res.status === "classificado") {
        nValidos += 1;
        if (res.categoria === "Seguro") nSeguro += 1;
        else if (res.categoria === "Atenção") nAtencao += 1;
        else nRisco += 1;
      }
    }

    const temCategoriaAtencao = dim.faixas.atencao !== null;
    const pct = (parte: number) =>
      nValidos > 0 ? Math.round((parte / nValidos) * 1000) / 10 : 0;

    distribuicaoDimensoes.push({
      dimensaoId: dim.id,
      numero: dim.numero,
      titulo: dim.titulo,
      dominioId: dim.dominioId,
      nValidos,
      nIncompletos,
      nSeguro,
      nAtencao,
      nRisco,
      pctSeguro: pct(nSeguro),
      pctAtencao: temCategoriaAtencao ? pct(nAtencao) : null,
      pctRisco: pct(nRisco),
      temCategoriaAtencao,
    });
  }

  const observacoes: string[] = [
    "Distribuição coletiva calculada por categoria individual da Tabela 1 (Seguro / Atenção / Risco), sem conversão automática para Probabilidade (P), Severidade (S) ou classificação por média genérica.",
    ...participacao.alertas,
  ];
  if (participacao.baixaParticipacaoInterna) {
    observacoes.push(
      "Participação inferior a 50% (indicador metodológico interno): interpretar resultados com cautela e complementar com observação do trabalho, análise da atividade e diálogo com os trabalhadores.",
    );
  }

  return {
    versao: VERSAO_COPSOQ_II_BR_CODIGO,
    participacao,
    distribuicaoDimensoes,
    comportamentosOfensivos,
    conversaoAutomaticaPxS: false,
    observacoes,
  };
}
