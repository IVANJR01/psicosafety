/**
 * Conteúdo da AEP — FONTE ÚNICA para o PDF (`aep-pdf.ts`) e para as telas de
 * Relatórios (Apuração, Respostas, Inventário PGR e Plano de Ação).
 *
 * Tudo aqui é puro: recebe o `AepDataset` (montado por `buildAepDataset`, o
 * mesmo motor P × S de `aep-calculo.ts`) e devolve as linhas já com texto.
 * O PDF só diagrama essas linhas; a tela só as desenha. Assim percentual,
 * P × S, nível, agravos e regras de sigilo não têm como divergir entre o que
 * o técnico vê no sistema e o que sai impresso.
 */
import { AGRAVOS, type Perigo } from "@/lib/aep-catalogo";
import {
  dimensionRiskScoreOuNulo,
  indicadoresComplementaresDoQuestionario,
  type Answers,
  type Dimension,
  type IndicadorComplementarQuestionario,
} from "@/lib/copsoq";
import { dimensaoCanonica } from "@/lib/risco-matriz";
import {
  PRAZO,
  fmtPct,
  perigosDoGrupo,
  relatosOfensivos,
  semPerigosOfensivos,
  type LinhaPerigo,
  type Nivel,
} from "@/lib/aep-calculo";
import { getRecomendacoesPorFaixa } from "@/lib/recomendacoes";
import {
  type AepDataset,
  type GesInventario,
  type Nivel5,
  ROTULO_DEMAIS_SETORES,
  dominiosNaoMedidos,
  suprimirSubgruposFuncoes,
} from "./aep-data";

// ---------------------------------------------------------------- rótulos

/**
 * "GES 08 — ALMOXARIFADO / EXPEDIÇÃO" em duas linhas: o código numa, os
 * setores na outra. Espaços dos nomes ficam normais (NBSP fazia o autoTable
 * cortar letra a letra); só o código "GES 08 —" não quebra.
 */
export function formatLabelGes(label: string): string {
  if (!label) return "—";
  if (label.startsWith(`${ROTULO_DEMAIS_SETORES}:`)) {
    const partes = label.slice(ROTULO_DEMAIS_SETORES.length + 1).split(";");
    return [ROTULO_DEMAIS_SETORES + ":", ...partes.map((p) => p.trim())].join("\n");
  }
  const m = label.match(/^(GES\s*\d+)\s*[—\-–]\s*(.+)$/i);
  if (!m) return label.replace(/\s+/g, " ").trim() || "—";
  const prefixo = m[1].toUpperCase().replace(/\s+/g, "\u00A0") + "\u00A0—";
  const setores = m[2]
    .split(/\s*[/,]\s*/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (setores.length === 0) return prefixo;
  return `${prefixo}\n${setores.join(" / ")}`;
}

/** Efetivo do GES (trabalhadores, não respostas), ou `null` se não informado. */
export function efetivoDoGes(label: string, efetivo?: Record<string, number>): number | null {
  const v = efetivo?.[label];
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

/**
 * Medidas de apoio individual (acolhimento, PAE) vão para o fim: o Guia MTE
 * (p. 15) dá preferência às intervenções na organização do trabalho.
 */
const MEDIDAS_INDIVIDUAIS = /acolhimento|programa de apoio ao empregado|PAE\b/i;
export function ordenarMedidasOrganizacionaisPrimeiro<T extends { titulo: string }>(
  acoes: T[],
): T[] {
  return [
    ...acoes.filter((a) => !MEDIDAS_INDIVIDUAIS.test(a.titulo)),
    ...acoes.filter((a) => MEDIDAS_INDIVIDUAIS.test(a.titulo)),
  ];
}

// ------------------------------------------------ seção 03 — resultado

export const COLUNAS_DOMINIO = [
  ["demandas", "Demandas"],
  ["organizacao", "Organiz."],
  ["relacoes", "Relações"],
  ["interface", "Trab.-vida"],
  ["ofensivos", "Ofensivos"],
] as const;

export type LinhaResultadoGes = {
  /** Rótulo cru do GES (chave de efetivo e de ajustes). */
  label: string;
  /** Rótulo formatado em duas linhas. */
  rotulo: string;
  funcoes: string;
  efetivo: string;
  respostas: string;
  /** Uma célula por coluna de `colunas`: "25%", "sigilo" ou "n/a". */
  valores: string[];
  /** Grupo com menos de 3 respostas (sem números). */
  sigilo: boolean;
  /** Linha "Demais setores agrupados". */
  agrupado: boolean;
};

export function tabelaResultadoQuestionario(
  data: AepDataset,
  efetivoPorGes?: Record<string, number>,
): { colunas: Array<readonly [string, string]>; linhas: LinhaResultadoGes[] } {
  const colunas = COLUNAS_DOMINIO.filter(([id]) =>
    data.estatisticaQuestionario.some((l) => l.dominios?.some((d) => d.dominio === id)),
  );
  const funcoesDoGes = (label: string): string => {
    const g = data.gesInventario.find((x) => x.label === label);
    if (!g) return "—";
    return suprimirSubgruposFuncoes(g.funcoes).linhasExibicao.join("\n") || "—";
  };
  const linhas = data.estatisticaQuestionario.map((l): LinhaResultadoGes => {
    const agrupado = l.label.startsWith(`${ROTULO_DEMAIS_SETORES}:`);
    // Efetivo é o nº de trabalhadores do GES (cadastro), não de respostas.
    const efetivo = agrupado
      ? "[Preencher]"
      : String(efetivoDoGes(l.label, efetivoPorGes) ?? "[Preencher]");
    if (!l.dominios) {
      return {
        label: l.label,
        rotulo: `${formatLabelGes(l.label)}\nsigilo — avaliar em campo`,
        funcoes: funcoesDoGes(l.label),
        efetivo,
        respostas: String(l.n),
        valores: colunas.map(([id]) => id === "ofensivos" && data.relatoOfensivo ? "sigilo" : "—"),
        sigilo: true,
        agrupado,
      };
    }
    return {
      label: l.label,
      rotulo: formatLabelGes(l.label),
      funcoes: agrupado ? "Omitidas por sigilo" : funcoesDoGes(l.label),
      efetivo,
      respostas: String(l.n),
      valores: colunas.map(([id]) => {
        // Com relato, o % de ofensivos por GES mostraria de onde ele veio.
        if (id === "ofensivos" && data.relatoOfensivo) return "sigilo";
        const d = l.dominios!.find((x) => x.dominio === id);
        return d ? fmtPct(d.criticidade) : "n/a";
      }),
      sigilo: false,
      agrupado,
    };
  });
  return { colunas, linhas };
}

export const NOTA_TABELA_RESULTADO =
  "Valores = criticidade média do domínio (0% = sem risco percebido; 100% = máximo). " +
  "n/a = domínio não medido nesta versão. Grupos com menos de 3 respostas ficam sem nota por sigilo.";

export function notaTabelaResultado(data: AepDataset): string {
  return (
    NOTA_TABELA_RESULTADO +
    (data.relatoOfensivo
      ? " Ofensivos: houve relato no questionário; o percentual por GES não é informado, por sigilo (ver seção 05)."
      : "")
  );
}

/**
 * Indicadores descritivos da empresa toda (consolidado que já exclui os GES
 * pequenos isolados), só com 3+ respostas. Ficam FORA do risco: Saúde e
 * bem-estar mede efeito; satisfação e canal seguro não são perigo.
 */
export function indicadoresComplementares(data: AepDataset): string[] {
  const saude = data.fatoresGerais.find((f) => f.dim.id === "saude");
  return formatarIndicadores(
    saude ? { pct: saude.scorePct, n: saude.n } : null,
    data.indicadoresComplementares ?? [],
  );
}

/** Mesmo texto, a partir das respostas (telas sem o dataset da AEP, como a Visão geral). */
export function indicadoresDeRespostas(
  respostas: ReadonlyArray<{ answers: Answers }>,
  dims: Dimension[],
): string[] {
  const dSaude = dims.find((d) => dimensaoCanonica(d.id) === "saude");
  let saude: { pct: number; n: number } | null = null;
  if (dSaude) {
    const v = respostas
      .map((r) => dimensionRiskScoreOuNulo(dSaude, r.answers))
      .filter((x): x is number => x !== null);
    if (v.length) saude = { pct: Math.round(v.reduce((a, b) => a + b, 0) / v.length), n: v.length };
  }
  return formatarIndicadores(saude, indicadoresComplementaresDoQuestionario(dims, respostas));
}

function formatarIndicadores(
  saude: { pct: number; n: number } | null,
  outros: IndicadorComplementarQuestionario[],
): string[] {
  const ind: string[] = [];
  if (saude && saude.n >= 3) ind.push(`Saúde e bem-estar: criticidade ${saude.pct}%`);
  for (const i of outros) {
    if (i.n < 3) continue;
    ind.push(
      i.tipo === "satisfacao"
        ? `Insatisfação geral: ${i.percentual}%`
        : `Canal seguro favorável: ${i.percentual}%`,
    );
  }
  return ind;
}

// --------------------------------------------- seções 05/06 — inventário

export type AjusteFeito = { g: GesInventario; l: LinhaPerigo; justificativa: string };
export type LinhaRelato = { perigo: Perigo; nota: LinhaPerigo | undefined };
export type InventarioCalculado = {
  gesInventario: GesInventario[];
  ajustesFeitos: AjusteFeito[];
  linhasRelato: LinhaRelato[];
};

/**
 * Aplica o P ajustado em campo (recalcula R, nível e plano), mantém o sigilo
 * de comportamentos ofensivos por GES e monta as linhas de relato da empresa.
 */
export function calcularInventario(
  data: AepDataset,
  ajustesP?: Record<string, Partial<Record<Perigo, number>>>,
  justificativasP?: Record<string, Partial<Record<Perigo, string>>>,
): InventarioCalculado {
  const dims = data.fatoresGerais.map((f) => f.dim);
  const gesInventario = data.gesInventario.map((g) => {
    if (!g.perigos || !ajustesP?.[g.label]) return g;
    const recalculado = perigosDoGrupo(g.respostas, dims, ajustesP[g.label]);
    return {
      ...g,
      perigos: data.relatoOfensivo ? semPerigosOfensivos(recalculado) : recalculado,
    };
  });
  const ajustesFeitos = gesInventario.flatMap((g) =>
    (g.perigos ?? [])
      .filter((l) => l.ajustado)
      .map((l) => ({
        g,
        l,
        justificativa: (justificativasP?.[g.label]?.[l.perigo] ?? "").trim(),
      })),
  );
  // Relato de assédio e de eventos violentos: uma linha cada, da empresa toda,
  // sem setor. A nota geral usa só GES com 3+ respostas (protege os pequenos
  // por subtração) e só aparece quando o relato também está nesses GES: senão,
  // "nota 0% e houve relato" apontaria um GES pequeno.
  const publicaveis = gesInventario.filter((g) => g.perigos).flatMap((g) => g.respostas);
  const relatosPublicaveis = relatosOfensivos(publicaveis, dims);
  const linhasRelato = data.relatosOfensivos.map((perigo) => ({
    perigo,
    nota: relatosPublicaveis.includes(perigo)
      ? perigosDoGrupo(publicaveis, dims).find((l) => l.perigo === perigo)
      : undefined,
  }));
  return { gesInventario, ajustesFeitos, linhasRelato };
}

export const CAMPO_PROCESSO = "[Descrever em campo]";
export const CAMPO_MEDIDAS = '[Informar controles ou "Nenhuma"]';
export const CAMPO_EXPOSICAO = "[Confirmar em campo]";
export const AVALIAR_EM_CAMPO_SIGILO = "Avaliar em campo (sigilo)";

export type LinhaInventario = {
  /** "GES 02" (para repetir em continuação de página). */
  gesCurto: string;
  /** Primeira linha do GES (as seguintes não repetem GES, processo e expostos). */
  primeira: boolean;
  ges: string;
  processo: string;
  perigo: string;
  fonte: string;
  agravos: string;
  expostos: string;
  medidas: string;
  exposicao: string;
  pxs: string;
  nivel: Nivel | null;
  tipo: "perigo" | "sigilo" | "relato";
};

/** Seção 05 — uma linha por perigo de cada GES; GES < 3 sem nota; relatos no fim. */
export function linhasInventario(
  inv: InventarioCalculado,
  efetivoPorGes?: Record<string, number>,
): LinhaInventario[] {
  const out: LinhaInventario[] = [];
  const expostos = (label: string) => `total: ${efetivoDoGes(label, efetivoPorGes) ?? "[X]"}`;
  for (const g of inv.gesInventario) {
    const rotulo = formatLabelGes(g.label);
    const gesCurto = rotulo.split("\n")[0];
    if (!g.perigos) {
      out.push({
        gesCurto,
        primeira: true,
        ges: `${rotulo}\nMenos de 3 respostas`,
        processo: CAMPO_PROCESSO,
        perigo: "Perigos a identificar em campo",
        fonte: "Sem nota por sigilo (menos de 3 respostas)",
        agravos: "A definir em campo",
        expostos: expostos(g.label),
        medidas: CAMPO_MEDIDAS,
        exposicao: CAMPO_EXPOSICAO,
        pxs: AVALIAR_EM_CAMPO_SIGILO,
        nivel: null,
        tipo: "sigilo",
      });
      continue;
    }
    g.perigos.forEach((l, i) => {
      out.push({
        gesCurto,
        primeira: i === 0,
        ges: i === 0 ? rotulo : "",
        processo: i === 0 ? CAMPO_PROCESSO : "",
        perigo: l.perigo,
        fonte:
          "Fonte: organização do trabalho — " +
          l.itens.map((it) => `${it.item.indicio}: ${fmtPct(it.criticidade)}`).join("\n"),
        agravos: l.agravos,
        expostos: i === 0 ? expostos(g.label) : "",
        medidas: CAMPO_MEDIDAS,
        exposicao: CAMPO_EXPOSICAO,
        pxs:
          `P${l.p} × S${l.s} = ${l.r}\n${l.nivel.toUpperCase()}` +
          (l.ajustado
            ? `\n(P ajustado em campo; questionário: P${l.pQuestionario}; justificativa abaixo)`
            : "\n(P provisório)"),
        nivel: l.nivel,
        tipo: "perigo",
      });
    });
  }
  for (const { perigo, nota } of inv.linhasRelato) {
    out.push({
      gesCurto: "Todos os setores",
      primeira: true,
      ges: "Todos os setores\n(setor não informado por sigilo)",
      processo: CAMPO_PROCESSO,
      perigo,
      fonte: nota
        ? `Nota geral do questionário: ${fmtPct(nota.criticidade)}. Houve relato.`
        : "Houve relato no questionário (setor e nota não informados por sigilo)",
      agravos: AGRAVOS[perigo],
      expostos: "Todos os trabalhadores",
      medidas: CAMPO_MEDIDAS,
      exposicao: CAMPO_EXPOSICAO,
      pxs:
        (nota
          ? `P${nota.p} × S${nota.s} = ${nota.r}\n${nota.nivel.toUpperCase()}\n`
          : "Classificar em campo\n") + "+ VERIFICAÇÃO SIGILOSA do relato",
      nivel: nota?.nivel ?? null,
      tipo: "relato",
    });
  }
  return out;
}

export const NOTA_DORT_NR17 =
  "O potencial físico de DORT e as demais áreas da NR-17 (mobiliário, cargas, máquinas/ferramentas e conforto ambiental) devem ser avaliados na parte física da NR-17 no PGR.";

// ---------------------------------------------------- seção 06 — plano

export type LinhaPlano = {
  ges: string;
  perigo: string;
  medidas: string[];
  prazo: string;
  /** "Moderado\nR = 12" ou "Relato no questionário". */
  nivelTexto: string;
  nivel: Nivel | null;
  relato: boolean;
};

const ORDEM_NIVEL: Nivel[] = ["Intolerável", "Substancial", "Moderado"];

/** Seção 06 — só R ≥ 9 (Moderado, Substancial, Intolerável) e relatos sigilosos. */
export function linhasPlano(inv: InventarioCalculado): LinhaPlano[] {
  const out: LinhaPlano[] = inv.linhasRelato.map(({ perigo }) => ({
    ges: "Todos os setores (sigilo)",
    perigo,
    medidas:
      perigo === "Eventos violentos ou traumáticos"
        ? [
            "Verificar o relato em campo, com sigilo, sem perguntar quem respondeu",
            "Rever situações de ameaça ou agressão (atendimento, trabalho isolado) e o acolhimento de quem foi exposto",
          ]
        : [
            "Divulgar o canal de denúncia e conferir se a equipe confia nele",
            "Verificar o relato em campo, com sigilo, sem perguntar quem respondeu",
          ],
    prazo: "Imediato (até 30 dias)",
    nivelTexto: "Relato no questionário",
    nivel: null,
    relato: true,
  }));
  inv.gesInventario
    .flatMap((g) => (g.perigos ?? []).filter((l) => l.plano).map((l) => ({ g, l })))
    .sort(
      (a, b) =>
        ORDEM_NIVEL.indexOf(a.l.nivel) - ORDEM_NIVEL.indexOf(b.l.nivel) ||
        b.l.r - a.l.r ||
        b.g.n - a.g.n,
    )
    .forEach(({ g, l }) => {
      const dom = l.itens[0]?.item.dominio ?? "";
      const acoes = ordenarMedidasOrganizacionaisPrimeiro(
        getRecomendacoesPorFaixa(dom, l.nivel.toUpperCase() as Nivel5),
      );
      out.push({
        ges: formatLabelGes(g.label),
        perigo: l.perigo,
        medidas: acoes.length
          ? acoes.slice(0, 2).map((a) => a.titulo)
          : ["Verificar condições de trabalho e controles em campo"],
        prazo: PRAZO[l.nivel],
        nivelTexto: `${l.nivel}\nR = ${l.r}`,
        nivel: l.nivel,
        relato: false,
      });
    });
  return out;
}

export const NOTA_PLANO =
  "Só entram riscos com P × S igual ou maior que 9 (Moderado, Substancial ou Intolerável). Trivial e Tolerável ficam em monitoramento. " +
  "Medidas na organização do trabalho vêm antes das individuais (Guia MTE, p. 15). A empresa define responsável, " +
  "cronograma, forma de acompanhamento e aferição de resultado (NR-01, 1.5.5.2.2).";

export const SEM_ACAO_OBRIGATORIA =
  "Nenhum risco com P × S igual ou maior que 9 nesta avaliação: não há ação obrigatória no plano. Manter o monitoramento e reavaliar no ciclo do PGR.";

/** Avisos abaixo do plano: domínios não medidos e GES com menos de 3 respostas. */
export function avisosPlano(data: AepDataset, inv: InventarioCalculado): string[] {
  const out: string[] = [];
  const naoMedidos = dominiosNaoMedidos(data);
  if (naoMedidos.length) {
    out.push(
      `Lembrete: ${naoMedidos.join(", ")} não foi medido nesta coleta. Verificar esse(s) domínio(s) em campo (observação e conversa com a equipe) e incluir no plano o que for identificado.`,
    );
  }
  const semNota = inv.gesInventario.filter((g) => !g.perigos);
  if (semNota.length) {
    out.push(
      `Avaliar em campo (menos de 3 respostas, sem nota por sigilo): ${semNota
        .map((g) => formatLabelGes(g.label).replace(/\n/g, " "))
        .join("; ")}. Observar a atividade e ouvir a equipe toda.`,
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// Células das tabelas impressas (seções 05 e 06). A AEP e o "Inventário PGR"
// exportado usam estas mesmas colunas, então os dois PDFs não divergem.
// ---------------------------------------------------------------------------

export const CABECALHO_INVENTARIO = [
  "(e) GES / Setor",
  "(a)(b) Processo, ambiente e atividade real",
  "(c)(h) Perigo (Guia MTE) e fonte / indício",
  "(d) Possíveis agravos",
  "(e) Expostos",
  "(f) Medidas existentes",
  "(g) Exposição (dur. / freq. / intens.)",
  "(i) P × S / Nível",
] as const;

export function celulasInventario(l: LinhaInventario): string[] {
  return [
    l.ges,
    l.processo,
    `${l.perigo}\n${l.fonte}`,
    l.agravos,
    l.expostos,
    l.medidas,
    l.exposicao,
    l.pxs,
  ];
}

export const A_DEFINIR_EMPRESA = "A definir com a empresa";

export const CABECALHO_PLANO = [
  "GES",
  "Perigo",
  "Medidas sugeridas",
  "Prazo máximo",
  "Nível",
  "Responsável",
  "Acompanhamento",
  "Aferição de eficácia",
] as const;

/** Responsável, acompanhamento e aferição são da empresa (NR-01, 1.5.5.2.2). */
export function celulasPlano(l: LinhaPlano): string[] {
  return [
    l.ges,
    l.perigo,
    l.medidas.map((m) => "• " + m).join("\n"),
    l.prazo,
    l.nivelTexto,
    A_DEFINIR_EMPRESA,
    A_DEFINIR_EMPRESA,
    A_DEFINIR_EMPRESA,
  ];
}
