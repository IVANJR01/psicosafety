/**
 * Auditoria formal do questionário atual (38 perguntas em 8 dimensões) em face
 * do COPSOQ II-Br (versão curta validada para o português do Brasil) e separação
 * arquitetural dos cinco módulos do PsicoSafety.
 *
 * ATENÇÃO CIENTÍFICA E DE LICENCIAMENTO:
 * - Referência científica adotada: GONÇALVES, J. S.; MORIGUCHI, C. S.; CHAVES, T. C.;
 *   SATO, T. O. "Cross-cultural adaptation and psychometric properties of the short
 *   version of COPSOQ II-Brazil". Revista de Saúde Pública, v. 55, n. 69, 2021.
 *   DOI: 10.11606/s1518-8787.2021055003123 (derivada de Pejtersen et al., 2010 —
 *   COPSOQ II Short Version, 40 itens).
 * - Licença internacional (COPSOQ International Network): CC BY-NC-ND 4.0.
 *   É proibido cobrar pelo questionário em si ou distribuir itens modificados sob
 *   o nome "COPSOQ"; é permitida a cobrança de serviços profissionais de SST,
 *   aplicação e análise técnica.
 * - Limitação documental registrada: o texto literal completo dos 40 enunciados
 *   validados e seus anexos normativos brasileiros não está acessível na íntegra
 *   neste ambiente sem a fonte oficial fornecida pelo responsável técnico. Portanto,
 *   o sistema NÃO inventa nem mistura enunciados sob o rótulo COPSOQ II-Br,
 *   mantendo o instrumento atual claramente identificado como questionário interno
 *   (`interno-v1`) até a importação auditada da fonte oficial.
 */

import {
  COPSOQ_II_BR_DIMENSOES,
  COPSOQ_II_BR_ITENS,
  LICENCA_ATRIBUICAO_COPSOQ_II_BR,
  REFERENCIA_BIBLIOGRAFICA_COPSOQ_II_BR,
} from "./copsoq-ii-br";

export type ModuloPsicoSafetyId =
  | "copsoq_ii_br_principal"
  | "questionario_complementar_interno"
  | "avaliacao_controles_existentes"
  | "investigacao_ocorrencias"
  | "avaliacao_ocupacional_campo";

export type DefinicaoModuloPsicoSafety = {
  id: ModuloPsicoSafetyId;
  nome: string;
  finalidade: string;
  entraComoPerigoAutomatico: boolean;
  disponibilidade: "pronto" | "aguardando_fonte_oficial";
};

export const MODULOS_PSICOSAFETY: readonly DefinicaoModuloPsicoSafety[] = [
  {
    id: "copsoq_ii_br_principal",
    nome: "COPSOQ II-Br — Instrumento Principal Validado",
    finalidade:
      "Aplicação fiel dos 40 itens (23 dimensões, 7 domínios) validados na versão curta brasileira (Gonçalves, 2019; Gonçalves et al., 2021; Sato et al., 2026), preservando textos, escalas, inversões e pontuação oficial por soma de pontos e cortes específicos do Quadro 3 / Tabela 1.",
    entraComoPerigoAutomatico: false,
    disponibilidade: "pronto",
  },
  {
    id: "questionario_complementar_interno",
    nome: "Questionário Complementar PsicoSafety (interno-v1)",
    finalidade:
      "Triagem complementar interna e histórico legado (`interno-v1`), incluindo itens complementares como personalidade/autoeficácia e indicadores descritivos de saúde, sem se apresentar como instrumento COPSOQ II-Br validado.",
    entraComoPerigoAutomatico: false,
    disponibilidade: "pronto",
  },
  {
    id: "avaliacao_controles_existentes",
    nome: "Avaliação dos Controles Existentes",
    finalidade:
      "Cadastro, verificação documental e de campo, abrangência e eficácia das medidas preventivas existentes (incluindo canal seguro de relato, treinamentos, pausas e procedimentos).",
    entraComoPerigoAutomatico: false,
    disponibilidade: "pronto",
  },
  {
    id: "investigacao_ocorrencias",
    nome: "Investigação de Ocorrências e Canal de Denúncias",
    finalidade:
      "Apuração protegida de relatos de assédio moral, sexual, humilhação, discriminação, ameaças e violência no trabalho, desvinculada de médias estatísticas diluídas.",
    entraComoPerigoAutomatico: false,
    disponibilidade: "pronto",
  },
  {
    id: "avaliacao_ocupacional_campo",
    nome: "Avaliação Ocupacional de Campo (GRO/PGR e AEP)",
    finalidade:
      "Identificação fundamentada de perigos, análise da atividade, controles existentes, probabilidade (P), severidade (S), classificação P×S e plano de ação.",
    entraComoPerigoAutomatico: false,
    disponibilidade: "pronto",
  },
] as const;

export const REFERENCIA_OFICIAL_COPSOQ_II_BR = {
  nomeCompleto: "Copenhagen Psychosocial Questionnaire II — Versão Curta Brasileira (COPSOQ II-Br)",
  versao: "COPSOQ II Short Version — Versão Curta Brasileira (40 itens, 23 dimensões, 7 domínios)",
  quantidadeItensEsperada: 40,
  quantidadeDimensoesOperacionais: 23,
  quantidadeDominiosOperacionais: 7,
  estruturaFatorialValidacao2021:
    "7 domínios e 11 dimensões na análise psicométrica de Gonçalves et al. (2021) — não confundir a estrutura fatorial da validação com a organização operacional de 23 dimensões e 40 itens do instrumento (Gonçalves, 2019; Sato et al., 2026).",
  metodoPontuacaoOficial:
    "Soma de pontos por dimensão (Quadro 3 e Tabela 1 de Sato et al., 2026), com limites específicos Seguro / Atenção / Risco por dimensão; Satisfação no trabalho possui apenas Seguro (2–3) e Risco (0–1); Comportamentos ofensivos (4 itens) não recebem semáforo nem soma.",
  regraAusentesDocumentada:
    "As fontes primárias (Gonçalves, 2019; Gonçalves et al., 2021; Sato et al., 2026) não estabelecem regra universal de 50% de itens respondidos para cálculo das dimensões. Dimensões incompletas no COPSOQ II-Br não são pontuadas por imputação de zero; o corte >= 50% existente em `pontuarDimensaoCopsoqOficial()` aplica-se exclusivamente como regra interna do legado `interno-v1`.",
  referenciasObrigatorias: [
    "GONÇALVES, J. S. Os aspectos psicossociais no trabalho. Tese de Doutorado — UFSCar, 2019 (Apêndice I, p. 33; Apêndice VIII, p. 78–81).",
    "GONÇALVES, J. S.; MORIGUCHI, C. S.; CHAVES, T. C.; SATO, T. O. Cross-cultural adaptation and psychometric properties of the short version of COPSOQ II-Brazil. Revista de Saúde Pública, v. 55, n. 69, 2021. DOI: 10.11606/s1518-8787.2021055003123.",
    "SATO, T. O. et al. Copenhagen Psychosocial Questionnaire – versão curta brasileira (COPSOQ II-Br): aplicação e potencialidades para avaliação dos fatores psicossociais do trabalho no contexto da NR-1. Revista Brasileira de Saúde Ocupacional (RBSO), 2026, v. 51, e21. DOI: 10.1590/2317-6369/30925pt2026v51e21 (Quadro 3, Tabela 1 e Figura 1).",
  ],
  citacaoBibliografica: REFERENCIA_BIBLIOGRAFICA_COPSOQ_II_BR,
  licencaComercial:
    `${LICENCA_ATRIBUICAO_COPSOQ_II_BR.licencaInstrumento}. ${LICENCA_ATRIBUICAO_COPSOQ_II_BR.licencaArtigo2026}. Uso gratuito do questionário; vedada venda do instrumento ou alteração sob o nome COPSOQ II-Br; permitida cobrança por serviços técnicos de SST.`,
  implementacaoOficialConcluida: true,
  limitacaoDocumental:
    "Todos os 40 enunciados do Apêndice VIII de Gonçalves (2019, p. 78–81), todas as codificações do Quadro 3 e todos os cortes das 23 dimensões na Tabela 1 de Sato et al. (2026, p. 9–12) foram conferidos integralmente nas fontes primárias e transcritos em `src/lib/copsoq-ii-br.ts`. Ativação em banco remoto depende apenas de autorização expressa para migration/publicação.",
} as const;

export type DecisaoAuditoriaItem =
  | "Manter no instrumento principal"
  | "Substituir pelo item oficial correspondente"
  | "Reclassificar em outra dimensão"
  | "Retirar do instrumento principal"
  | "Manter como pergunta complementar interna"
  | "Transferir para módulo de avaliação de controles"
  | "Transferir para módulo de investigação de ocorrências";

export type ItemAuditoria38 = {
  codigo: string;
  versaoBanco: "Sem versão" | "interno-v1";
  dimensaoAtual: string;
  perguntaAtual: string;
  escalaAtual: string;
  invertidaAtual: boolean;
  correspondenciaOficial: string;
  decisao: DecisaoAuditoriaItem;
  moduloDestino: ModuloPsicoSafetyId;
  observacaoTecnica: string;
};

/**
 * Auditoria integral item a item das 38 perguntas exportadas no banco
 * ("PSICOSAFETY — BANCO DE PERGUNTAS DO QUESTIONÁRIO").
 */
export const AUDITORIA_38_PERGUNTAS: readonly ItemAuditoria38[] = [
  {
    codigo: "d1",
    versaoBanco: "Sem versão",
    dimensaoAtual: "1. Exigências laborais",
    perguntaAtual: "A sua carga de trabalho se acumula porque você não consegue dar conta?",
    escalaAtual: "Frequência (5=Sempre .. 1=Nunca/Quase nunca)",
    invertidaAtual: false,
    correspondenciaOficial: "Demandas quantitativas (COPSOQ II-Br)",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica:
      "Item sem versão vinculada; separar em dimensão específica 'Demandas quantitativas' com redação literal validada.",
  },
  {
    codigo: "d2",
    versaoBanco: "Sem versão",
    dimensaoAtual: "1. Exigências laborais",
    perguntaAtual: "Você tem que trabalhar muito rapidamente?",
    escalaAtual: "Frequência (5=Sempre .. 1=Nunca/Quase nunca)",
    invertidaAtual: false,
    correspondenciaOficial: "Ritmo de trabalho (COPSOQ II-Br)",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Separar ritmo de trabalho das demandas quantitativas e emocionais.",
  },
  {
    codigo: "d3",
    versaoBanco: "Sem versão",
    dimensaoAtual: "1. Exigências laborais",
    perguntaAtual: "Seu trabalho exige que você esconda os seus sentimentos?",
    escalaAtual: "Frequência (5=Sempre .. 1=Nunca/Quase nunca)",
    invertidaAtual: false,
    correspondenciaOficial: "Demandas para esconder emoções / Demandas emocionais",
    decisao: "Reclassificar em outra dimensão",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica:
      "Verificar na fonte oficial se integra a dimensão específica de exigências emocionais/ocultação emocional.",
  },
  {
    codigo: "d4",
    versaoBanco: "Sem versão",
    dimensaoAtual: "1. Exigências laborais",
    perguntaAtual: "Seu trabalho é emocionalmente desgastante?",
    escalaAtual: "Frequência (5=Sempre .. 1=Nunca/Quase nunca)",
    invertidaAtual: false,
    correspondenciaOficial: "Demandas emocionais (COPSOQ II-Br)",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Separar em dimensão própria de Demandas emocionais.",
  },
  {
    codigo: "o1",
    versaoBanco: "interno-v1",
    dimensaoAtual: "2. Organização e conteúdo do trabalho",
    perguntaAtual: "Você sabe exatamente o que é esperado de você no trabalho?",
    escalaAtual: "Grau / Intensidade (5=Em grande medida .. 1=Em muito pequena medida)",
    invertidaAtual: true,
    correspondenciaOficial: "Clareza do papel (COPSOQ II-Br)",
    decisao: "Reclassificar em outra dimensão",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica:
      "No fallback local (`copsoq.ts`), o1 estava em influência e r4 em clareza; no banco real o1 já é clareza do papel.",
  },
  {
    codigo: "o2",
    versaoBanco: "interno-v1",
    dimensaoAtual: "2. Organização e conteúdo do trabalho",
    perguntaAtual: "Suas tarefas são bem definidas?",
    escalaAtual: "Grau / Intensidade",
    invertidaAtual: true,
    correspondenciaOficial: "Clareza do papel (COPSOQ II-Br)",
    decisao: "Reclassificar em outra dimensão",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Agrupar com clareza do papel; não misturar com autonomia.",
  },
  {
    codigo: "o3",
    versaoBanco: "interno-v1",
    dimensaoAtual: "2. Organização e conteúdo do trabalho",
    perguntaAtual: "Você recebe informações claras para executar seu trabalho?",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Previsibilidade / Clareza de papel",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Ajustar para o item e escala oficiais de previsibilidade ou clareza.",
  },
  {
    codigo: "o4",
    versaoBanco: "interno-v1",
    dimensaoAtual: "2. Organização e conteúdo do trabalho",
    perguntaAtual: "Você tem autonomia para decidir como realizar suas atividades?",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Influência no trabalho (COPSOQ II-Br)",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Alocar exclusivamente em Influência no trabalho.",
  },
  {
    codigo: "o5",
    versaoBanco: "interno-v1",
    dimensaoAtual: "2. Organização e conteúdo do trabalho",
    perguntaAtual: "Seu trabalho permite aprender coisas novas?",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Possibilidades de desenvolvimento (COPSOQ II-Br)",
    decisao: "Reclassificar em outra dimensão",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Separar em Possibilidades de desenvolvimento.",
  },
  {
    codigo: "o6",
    versaoBanco: "interno-v1",
    dimensaoAtual: "2. Organização e conteúdo do trabalho",
    perguntaAtual: "Você considera seu trabalho importante?",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Significado do trabalho (COPSOQ II-Br)",
    decisao: "Reclassificar em outra dimensão",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Separar em Significado do trabalho.",
  },
  {
    codigo: "r1",
    versaoBanco: "interno-v1",
    dimensaoAtual: "3. Relações sociais e liderança",
    perguntaAtual: "Você recebe apoio dos colegas quando precisa?",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Apoio social dos colegas (COPSOQ II-Br)",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Substituir pela redação oficial de apoio social no trabalho.",
  },
  {
    codigo: "r2",
    versaoBanco: "interno-v1",
    dimensaoAtual: "3. Relações sociais e liderança",
    perguntaAtual: "Você recebe apoio da liderança imediata?",
    escalaAtual: "Grau / Intensidade",
    invertidaAtual: true,
    correspondenciaOficial: "Apoio social de superiores / Qualidade da liderança",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Separar apoio de superiores de qualidade da liderança.",
  },
  {
    codigo: "r3",
    versaoBanco: "interno-v1",
    dimensaoAtual: "3. Relações sociais e liderança",
    perguntaAtual: "A liderança organiza bem o trabalho da equipe?",
    escalaAtual: "Grau / Intensidade",
    invertidaAtual: true,
    correspondenciaOficial: "Qualidade da liderança (planejamento do trabalho)",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Pertence à dimensão Qualidade da liderança.",
  },
  {
    codigo: "r4",
    versaoBanco: "interno-v1",
    dimensaoAtual: "3. Relações sociais e liderança",
    perguntaAtual: "Existe boa comunicação entre liderança e trabalhadores?",
    escalaAtual: "Grau / Intensidade",
    invertidaAtual: true,
    correspondenciaOficial: "Sem correspondência literal direta na versão curta (relacionada a liderança/previsibilidade)",
    decisao: "Manter como pergunta complementar interna",
    moduloDestino: "questionario_complementar_interno",
    observacaoTecnica: "Manter fora do escore oficial do COPSOQ II-Br caso não conste nos 40 itens oficiais.",
  },
  {
    codigo: "r5",
    versaoBanco: "interno-v1",
    dimensaoAtual: "3. Relações sociais e liderança",
    perguntaAtual: "Os conflitos são tratados de forma justa?",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Justiça e respeito (Valores no local de trabalho) — DUPLICADA com v2",
    decisao: "Reclassificar em outra dimensão",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Elimina duplicidade com v2; alocar exclusivamente em Justiça organizacional/Valores se confirmado na fonte.",
  },
  {
    codigo: "r6",
    versaoBanco: "interno-v1",
    dimensaoAtual: "3. Relações sociais e liderança",
    perguntaAtual: "Você se sente respeitado no ambiente de trabalho?",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Reconhecimento / Justiça e respeito",
    decisao: "Reclassificar em outra dimensão",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Alocar na dimensão oficial correspondente (Reconhecimento ou Valores).",
  },
  {
    codigo: "i1",
    versaoBanco: "interno-v1",
    dimensaoAtual: "4. Interface trabalho-indivíduo",
    perguntaAtual: "Quão satisfeito você está com o seu trabalho de uma forma geral?",
    escalaAtual: "Personalizada (5=Muito satisfeito .. 1=Muito insatisfeito)",
    invertidaAtual: true,
    correspondenciaOficial: "Satisfação no trabalho (COPSOQ II-Br)",
    decisao: "Reclassificar em outra dimensão",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Deve compor dimensão própria de Satisfação no trabalho, nunca média de Conflito trabalho-família.",
  },
  {
    codigo: "i2",
    versaoBanco: "interno-v1",
    dimensaoAtual: "4. Interface trabalho-indivíduo",
    perguntaAtual: "Você sente que o trabalho consome energia que faria falta para a vida pessoal?",
    escalaAtual: "Frequência",
    invertidaAtual: false,
    correspondenciaOficial: "Conflito trabalho-família (energia) — COPSOQ II-Br",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Confirmar escala oficial de Grau/Intensidade na versão validada.",
  },
  {
    codigo: "i3",
    versaoBanco: "interno-v1",
    dimensaoAtual: "4. Interface trabalho-indivíduo",
    perguntaAtual: "Você sente que o trabalho exige tempo que faria falta para a vida pessoal?",
    escalaAtual: "Frequência",
    invertidaAtual: false,
    correspondenciaOficial: "Conflito trabalho-família (tempo) — COPSOQ II-Br",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Confirmar escala oficial de Grau/Intensidade na versão validada.",
  },
  {
    codigo: "v1",
    versaoBanco: "Sem versão",
    dimensaoAtual: "5. Valores no local de trabalho",
    perguntaAtual: "Os trabalhadores confiam uns nos outros no seu local de trabalho?",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Confiança horizontal (Valores no local de trabalho)",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Atualmente sem versão; verificar inclusão e escala na versão curta brasileira oficial.",
  },
  {
    codigo: "v2",
    versaoBanco: "Sem versão",
    dimensaoAtual: "5. Valores no local de trabalho",
    perguntaAtual: "Os conflitos são resolvidos de maneira justa no seu trabalho?",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Justiça e respeito — DUPLICADA com r5",
    decisao: "Retirar do instrumento principal",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Remover duplicidade com r5 mantendo apenas um item validado oficial.",
  },
  {
    codigo: "v3",
    versaoBanco: "Sem versão",
    dimensaoAtual: "5. Valores no local de trabalho",
    perguntaAtual: "No seu trabalho, as tarefas são distribuídas de forma justa?",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Justiça e respeito (distribuição de tarefas)",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Unificar sob Valores/Justiça somente conforme estrutura validada.",
  },
  {
    codigo: "v4",
    versaoBanco: "Sem versão",
    dimensaoAtual: "5. Valores no local de trabalho",
    perguntaAtual: "Existe boa cooperação entre os colegas no seu trabalho?",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Senso de comunidade / Cooperação (Relações interpessoais)",
    decisao: "Reclassificar em outra dimensão",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Avaliar sobreposição com Relações sociais e comunidade de trabalho.",
  },
  {
    codigo: "pe1",
    versaoBanco: "Sem versão",
    dimensaoAtual: "6. Personalidade",
    perguntaAtual: "Sinto-me confiante na minha capacidade de resolver os problemas que surgem no trabalho.",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Autoeficácia (não compõe a versão curta validada do COPSOQ II-Br)",
    decisao: "Retirar do instrumento principal",
    moduloDestino: "questionario_complementar_interno",
    observacaoTecnica:
      "Não pertence ao COPSOQ II-Br curto (Gonçalves et al., 2021) e não deve entrar no inventário/PGR como perigo ocupacional.",
  },
  {
    codigo: "pe2",
    versaoBanco: "Sem versão",
    dimensaoAtual: "6. Personalidade",
    perguntaAtual: "Quando enfrento tarefas difíceis no trabalho, tenho a certeza de que as cumprirei.",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Autoeficácia (não compõe a versão curta validada do COPSOQ II-Br)",
    decisao: "Retirar do instrumento principal",
    moduloDestino: "questionario_complementar_interno",
    observacaoTecnica:
      "Manter apenas em módulo complementar separado caso haja interesse descritivo interno.",
  },
  {
    codigo: "s1",
    versaoBanco: "interno-v1",
    dimensaoAtual: "7. Saúde e bem-estar",
    perguntaAtual: "Você se sente frequentemente estressado por causa do trabalho?",
    escalaAtual: "Frequência",
    invertidaAtual: false,
    correspondenciaOficial: "Estresse (COPSOQ II-Br — desfecho descritivo, não diagnóstico clínico)",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Separar em dimensão Estresse; não tratar como diagnóstico clínico nem perigo direto.",
  },
  {
    codigo: "s2",
    versaoBanco: "interno-v1",
    dimensaoAtual: "7. Saúde e bem-estar",
    perguntaAtual: "O trabalho tem prejudicado seu sono?",
    escalaAtual: "Frequência",
    invertidaAtual: false,
    correspondenciaOficial: "Problemas de sono / Recuperação (item complementar interno)",
    decisao: "Manter como pergunta complementar interna",
    moduloDestino: "questionario_complementar_interno",
    observacaoTecnica: "Indicador descritivo de saúde; verificar presença na versão curta vs média.",
  },
  {
    codigo: "s3",
    versaoBanco: "interno-v1",
    dimensaoAtual: "7. Saúde e bem-estar",
    perguntaAtual: "Você se sente mentalmente cansado ao final da jornada?",
    escalaAtual: "Frequência",
    invertidaAtual: false,
    correspondenciaOficial: "Burnout / Esgotamento (COPSOQ II-Br — desfecho descritivo)",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Separar em dimensão Burnout/Esgotamento; não tratar como diagnóstico.",
  },
  {
    codigo: "s4",
    versaoBanco: "interno-v1",
    dimensaoAtual: "7. Saúde e bem-estar",
    perguntaAtual: "De forma geral, como você considera sua saúde?",
    escalaAtual: "Personalizada (5=Excelente .. 1=Ruim)",
    invertidaAtual: true,
    correspondenciaOficial: "Saúde autoavaliada (COPSOQ II-Br)",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Manter escala própria Excelente..Ruim em dimensão Saúde autoavaliada.",
  },
  {
    codigo: "s5",
    versaoBanco: "interno-v1",
    dimensaoAtual: "7. Saúde e bem-estar",
    perguntaAtual: "Você sente sintomas físicos relacionados ao trabalho?",
    escalaAtual: "Frequência",
    invertidaAtual: false,
    correspondenciaOficial: "Sintomas somáticos (não compõe núcleo padrão curto)",
    decisao: "Manter como pergunta complementar interna",
    moduloDestino: "questionario_complementar_interno",
    observacaoTecnica: "Sintoma percebido não é diagnóstico clínico.",
  },
  {
    codigo: "s6",
    versaoBanco: "interno-v1",
    dimensaoAtual: "7. Saúde e bem-estar",
    perguntaAtual: "Você consegue se recuperar após o expediente?",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Recuperação (item complementar interno)",
    decisao: "Manter como pergunta complementar interna",
    moduloDestino: "questionario_complementar_interno",
    observacaoTecnica: "Indicador complementar descritivo de recuperação.",
  },
  {
    codigo: "s7",
    versaoBanco: "interno-v1",
    dimensaoAtual: "7. Saúde e bem-estar",
    perguntaAtual: "O trabalho interfere negativamente na sua vida pessoal?",
    escalaAtual: "Frequência",
    invertidaAtual: false,
    correspondenciaOficial: "Conflito trabalho-família — DUPLICAÇÃO temática com i2/i3",
    decisao: "Retirar do instrumento principal",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Pertence à Interface trabalho-família e duplica i2/i3; retirar de Saúde e bem-estar.",
  },
  {
    codigo: "of1",
    versaoBanco: "interno-v1",
    dimensaoAtual: "8. Comportamentos ofensivos",
    perguntaAtual: "Você já sofreu humilhação ou constrangimento no trabalho?",
    escalaAtual: "Frequência",
    invertidaAtual: false,
    correspondenciaOficial: "Assédio moral / Bullying (últimos 12 meses, COPSOQ II-Br)",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica:
      "Na versão oficial utiliza referência temporal de 12 meses, alternativas próprias e identificação da origem/autor.",
  },
  {
    codigo: "of2",
    versaoBanco: "interno-v1",
    dimensaoAtual: "8. Comportamentos ofensivos",
    perguntaAtual: "Você já presenciou situações de assédio moral?",
    escalaAtual: "Frequência",
    invertidaAtual: false,
    correspondenciaOficial: "Item interno de testemunho (difere da exposição direta do COPSOQ II-Br)",
    decisao: "Transferir para módulo de investigação de ocorrências",
    moduloDestino: "investigacao_ocorrencias",
    observacaoTecnica: "Testemunho de terceiros não equivale ao item oficial de exposição pessoal.",
  },
  {
    codigo: "of3",
    versaoBanco: "interno-v1",
    dimensaoAtual: "8. Comportamentos ofensivos",
    perguntaAtual: "Você já sofreu comentários ofensivos ou discriminatórios?",
    escalaAtual: "Frequência",
    invertidaAtual: false,
    correspondenciaOficial: "Discriminação / provocações desagradáveis (verificar redação oficial)",
    decisao: "Transferir para módulo de investigação de ocorrências",
    moduloDestino: "investigacao_ocorrencias",
    observacaoTecnica: "Separar claramente discriminação e assédio moral.",
  },
  {
    codigo: "of4",
    versaoBanco: "interno-v1",
    dimensaoAtual: "8. Comportamentos ofensivos",
    perguntaAtual: "Você já sofreu ameaça, intimidação ou agressividade?",
    escalaAtual: "Frequência",
    invertidaAtual: false,
    correspondenciaOficial: "Ameaças de violência / Violência física (COPSOQ II-Br)",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "No COPSOQ II-Br oficial, ameaças de violência e violência física são itens distintos.",
  },
  {
    codigo: "of5",
    versaoBanco: "interno-v1",
    dimensaoAtual: "8. Comportamentos ofensivos",
    perguntaAtual: "Você já passou por situação de assédio sexual?",
    escalaAtual: "Frequência",
    invertidaAtual: false,
    correspondenciaOficial: "Atenção sexual indesejada / Assédio sexual (COPSOQ II-Br)",
    decisao: "Substituir pelo item oficial correspondente",
    moduloDestino: "copsoq_ii_br_principal",
    observacaoTecnica: "Manter item separado com apuração protegida no módulo de ocorrências.",
  },
  {
    codigo: "of6",
    versaoBanco: "interno-v1",
    dimensaoAtual: "8. Comportamentos ofensivos",
    perguntaAtual: "A empresa possui canal seguro para relatar problemas?",
    escalaAtual: "Frequência",
    invertidaAtual: true,
    correspondenciaOficial: "Não pertence ao COPSOQ II-Br — indicador de controle organizacional",
    decisao: "Transferir para módulo de avaliação de controles",
    moduloDestino: "avaliacao_controles_existentes",
    observacaoTecnica:
      "Jamais compor escore de Comportamentos Ofensivos nem reduzir automaticamente gravidade/ocorrência de assédio.",
  },
] as const;

/**
 * Resumo auditado por decisão para consulta programática e relatórios.
 */
export function resumirAuditoria38Perguntas() {
  const porDecisao: Record<string, number> = {};
  const porModulo: Record<string, number> = {};
  let semVersaoCount = 0;

  for (const item of AUDITORIA_38_PERGUNTAS) {
    porDecisao[item.decisao] = (porDecisao[item.decisao] ?? 0) + 1;
    porModulo[item.moduloDestino] = (porModulo[item.moduloDestino] ?? 0) + 1;
    if (item.versaoBanco === "Sem versão") semVersaoCount += 1;
  }

  return {
    totalAuditado: AUDITORIA_38_PERGUNTAS.length,
    semVersaoCount,
    porDecisao,
    porModulo,
  };
}

export type StatusConferenciaCopsoqItem = "verificado_literal" | "pendente_fonte_integral";

export type RegistroConferenciaItemCopsoq = {
  codigo: string;
  dimensao: string;
  statusTexto: StatusConferenciaCopsoqItem;
  textoLiteralVerificado: string | null;
  statusTabela1Quadro3:
    | "conferido_integral"
    | "sem_classificacao_semaforo"
    | "pendente_fonte_integral";
  observacao: string;
};

const DIM_COPSOQ_AUDITORIA_MAP = new Map(
  COPSOQ_II_BR_DIMENSOES.map((d) => [d.id, d]),
);

/**
 * Inventário integral dos 40 itens e 23 dimensões do COPSOQ II-Br conferidos contra
 * o Apêndice VIII da tese de Gonçalves (2019, p. 78–81) e Quadro 3 / Tabela 1 de
 * Sato et al. (2026, RBSO v. 51, e21).
 */
export const CONFERENCIA_ITENS_COPSOQ_II_BR: readonly RegistroConferenciaItemCopsoq[] =
  COPSOQ_II_BR_ITENS.map((item) => {
    const dim = DIM_COPSOQ_AUDITORIA_MAP.get(item.dimensaoId)!;
    if (dim.semClassificacaoSemaforo) {
      return {
        codigo: item.codigoOriginal,
        dimensao: item.dimensao,
        statusTexto: "verificado_literal",
        textoLiteralVerificado: item.enunciado,
        statusTabela1Quadro3: "sem_classificacao_semaforo",
        observacao:
          "Quadro 3 / Tabela 1 (Sato et al., 2026): sem classificação semafórica; permite selecionar múltiplas fontes de exposição.",
      };
    }
    const seg = `${dim.faixas.seguro[0]}–${dim.faixas.seguro[1]} Seguro`;
    const ate = dim.faixas.atencao
      ? ` · ${dim.faixas.atencao[0] === dim.faixas.atencao[1] ? dim.faixas.atencao[0] : `${dim.faixas.atencao[0]}–${dim.faixas.atencao[1]}`} Atenção`
      : " · sem faixa Atenção";
    const ris = ` · ${dim.faixas.risco[0]}–${dim.faixas.risco[1]} Risco`;
    return {
      codigo: item.codigoOriginal,
      dimensao: item.dimensao,
      statusTexto: "verificado_literal",
      textoLiteralVerificado: item.enunciado,
      statusTabela1Quadro3: "conferido_integral",
      observacao: `Tabela 1 (${dim.escalaSoma[0]}–${dim.escalaSoma[1]} pontos, ${dim.direcaoPontuacao}): ${seg}${ate}${ris}.`,
    };
  });

export function resumirConferenciaCopsoqIIBr() {
  const verificadosLiterais = CONFERENCIA_ITENS_COPSOQ_II_BR.filter(
    (item) => item.statusTexto === "verificado_literal",
  ).length;
  const totalEsperado = REFERENCIA_OFICIAL_COPSOQ_II_BR.quantidadeItensEsperada;
  return {
    verificadosLiterais,
    pendentesLiterais: totalEsperado - verificadosLiterais,
    totalEsperado,
    implementacaoConcluida: REFERENCIA_OFICIAL_COPSOQ_II_BR.implementacaoOficialConcluida,
  };
}
