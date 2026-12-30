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
  nivelDoRisco,
  perigosDoGrupo,
  relatosOfensivos,
  semPerigosOfensivos,
  type LinhaPerigo,
  type Nivel,
} from "@/lib/aep-calculo";
import {
  avaliacaoDoGes,
  valorPorChaveGes,
  type AvaliacoesCampo,
  type PerigoCampo,
} from "@/lib/avaliacao-campo";
import {
  GES_CHAVE_RELATO,
  chaveAcaoPlano,
  medidasComoLista,
  type AcoesPlano,
  type StatusPlano,
} from "@/lib/plano-acao";
import { getRecomendacoesPorFaixa } from "@/lib/recomendacoes";
import {
  acoesPlanoDoPerigo,
  medidasExistentesImprimiveis,
  processoImprimivel,
  textoPareceMedida,
  tituloAcaoSemManter,
} from "@/lib/medidas-aep";
import {
  type AepDataset,
  type GesInventario,
  type Nivel5,
  ROTULO_DEMAIS_SETORES,
  dominiosNaoMedidos,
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
  const v = valorPorChaveGes(efetivo, label);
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
  avaliacoes?: AvaliacoesCampo,
): { colunas: Array<readonly [string, string]>; linhas: LinhaResultadoGes[] } {
  const colunas = COLUNAS_DOMINIO.filter(([id]) =>
    data.estatisticaQuestionario.some((l) => l.dominios?.some((d) => d.dominio === id)),
  );
  const funcoesDoGes = (label: string): string => {
    const g = data.gesInventario.find((x) => x.label === label);
    if (!g) return "—";
    // Igual ao painel: o setor já aparece com o próprio N, então esconder a
    // função não protegia ninguém. Lista cada função com a quantidade.
    return listarFuncoesDoGes(g.funcoes).join("\n") || "—";
  };
  const linhas = data.estatisticaQuestionario.map((l): LinhaResultadoGes => {
    const agrupado = l.label.startsWith(`${ROTULO_DEMAIS_SETORES}:`);
    // Efetivo é o nº de trabalhadores do GES (cadastro), não de respostas.
    const deCampo = avaliacaoDoGes(avaliacoes, l.label)?.expostos;
    const nEfetivo =
      typeof deCampo === "number" && Number.isFinite(deCampo) && deCampo > 0
        ? deCampo
        : efetivoDoGes(l.label, efetivoPorGes);
    const efetivo = agrupado ? CELULA_AUSENTE : String(nEfetivo ?? CELULA_AUSENTE);
    if (!l.dominios) {
      return {
        label: l.label,
        rotulo: formatLabelGes(l.label),
        funcoes: "Omitidas por sigilo",
        efetivo,
        respostas: "< 3",
        valores: colunas.map(() => "sigilo"),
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
        // Ofensivos sai com percentual, como os outros temas (decisão do
        // responsável técnico, dez/2026).
        const d = l.dominios!.find((x) => x.dominio === id);
        return d ? fmtPct(d.criticidade) : "n/a";
      }),
      sigilo: false,
      agrupado,
    };
  });
  return { colunas, linhas };
}

/** Célula sem dado de campo: traço, nunca "[Preencher]". */
export const CELULA_AUSENTE = "—";

export const NOTA_TABELA_RESULTADO =
  "Valores = criticidade média do domínio. 0% = nenhum risco percebido na escala; 100% = máximo da escala. " +
  "n/a = domínio não medido nesta versão.";

/** Funções do GES com a quantidade, sem repetição e da maior para a menor. */
export function listarFuncoesDoGes(funcoes: { funcao: string | null; n: number }[]): string[] {
  const mapa = new Map<string, number>();
  for (const f of funcoes) {
    const k = String(f.funcao ?? "")
      .replace(/[,;\s]+$/g, "")
      .trim();
    if (!k) continue;
    mapa.set(k, (mapa.get(k) ?? 0) + f.n);
  }
  return [...mapa]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"))
    .map(([funcao, n]) => `${funcao} (${n})`);
}

/** Fórmulas da seção 02, em ASCII (o × do Helvetica saía corrompido no PDF). */
export const TEXTO_FORMULA_CRITICIDADE =
  "Criticidade direta = ((média - 1) / 4) x 100; invertida = ((5 - média) / 4) x 100. " +
  "0% = nenhum risco percebido na escala; 100% = máximo da escala.";

export const FAIXAS_P: ReadonlyArray<readonly [string, string]> = [
  ["0% a 20%", "P1 — Rara"],
  ["21% a 40%", "P2 — Pouco provável"],
  ["41% a 60%", "P3 — Possível"],
  ["61% a 80%", "P4 — Provável"],
  ["81% a 100%", "P5 — Muito provável"],
];

export const CABECALHO_FAIXAS_P = ["Faixa de criticidade", "P"] as const;

/** Fuso da data de emissão da AEP (não o da coleta). */
export const TZ_EMISSAO_AEP = "America/Fortaleza";

/** Cópia em branco — só quando o técnico pede impressão para assinar à mão. */
export const LOCAL_E_DATA_ASSINATURA = "Local e data: ________________________, ____/____/________";

const LOCAL_ASSINATURA_EM_BRANCO = "________________________";

type CadastroLocalAssinatura = {
  cidade?: string | null;
  estado?: string | null;
  endereco?: string | null;
} | null;

function normalizarUf(estado?: string | null): string {
  const t = String(estado ?? "").trim();
  if (!t) return "";
  return /^[A-Za-z]{2}$/.test(t) ? t.toUpperCase() : t;
}

/** "Rua X, Centro, Fortaleza - CE" → "Fortaleza/CE". */
function localDoEndereco(endereco?: string | null): string {
  const t = String(endereco ?? "").trim();
  if (!t) return "";
  const m = t.match(/([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ .']+?)\s*[-–/,]\s*([A-Za-z]{2})\s*$/);
  if (!m) return "";
  return `${m[1].trim()}/${m[2].toUpperCase()}`;
}

/**
 * Cidade/UF do cadastro da empresa. Sem cidade, tenta o município no fim do
 * endereço (o “município configurado”). Não inventa local.
 */
export function formatarLocalAssinaturaAep(empresa?: CadastroLocalAssinatura): string {
  const cidade = String(empresa?.cidade ?? "").trim();
  const uf = normalizarUf(empresa?.estado);
  if (cidade && uf) return `${cidade}/${uf}`;
  if (cidade) return cidade;
  return localDoEndereco(empresa?.endereco);
}

/** Interpreta ISO, `DD/MM/AAAA` ou Date; senão, agora. */
export function dataEmissaoAep(quando?: Date | string | null): Date {
  if (quando instanceof Date && !Number.isNaN(quando.getTime())) return quando;
  const t = String(quando ?? "").trim();
  if (t) {
    const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
    if (br) return new Date(`${br[3]}-${br[2]}-${br[1]}T12:00:00-03:00`);
    const d = new Date(t);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

/** `DD/MM/AAAA` em `America/Fortaleza`, `pt-BR`. */
export function formatarDataEmissaoAep(quando: Date | string | null = new Date()): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: TZ_EMISSAO_AEP,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(dataEmissaoAep(quando));
}

/**
 * Linha do encerramento. Padrão: `<Cidade/UF>, DD/MM/AAAA`. Sem município no
 * cadastro, o local fica sublinhado e a data de emissão entra mesmo assim.
 */
export function linhaLocalEDataAssinatura(
  empresa?: CadastroLocalAssinatura,
  opts?: { emBranco?: boolean; agora?: Date | string | null },
): string {
  if (opts?.emBranco) return LOCAL_E_DATA_ASSINATURA;
  const local = formatarLocalAssinaturaAep(empresa) || LOCAL_ASSINATURA_EM_BRANCO;
  return `Local e data: ${local}, ${formatarDataEmissaoAep(opts?.agora ?? new Date())}`;
}

/**
 * Helvetica/WinAnsi do jsPDF não tem × nem alguns traços: viravam lixo (`rR=`, `Tc`).
 */
export function textoPdfSeguro(s: string): string {
  return s
    .replace(/\u00d7/g, "x")
    .replace(/\u2715/g, "x")
    .replace(/\u22c5/g, "x")
    .replace(/[\u2012\u2013\u2014\u2212]/g, "-")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

const JUSTIFICATIVA_GENERICA =
  /^(medidas?|ajust(e|ado)|verificad[oa]|verificando|vericado)\s+em\s+campo\.?$/i;
const JUSTIFICATIVA_CORROMPIDA = /rR\s*=|\bTc\b/;

/** Justificativa completa o bastante para ir ao PDF (não genérica nem truncada). */
export function justificativaImprimivel(texto: string): boolean {
  const t = texto.replace(/\s+/g, " ").trim();
  if (t.length < 24) return false;
  if (JUSTIFICATIVA_GENERICA.test(t)) return false;
  if (JUSTIFICATIVA_CORROMPIDA.test(t)) return false;
  return true;
}

/** Exposição: só duração/frequência/jornada. Número isolado (R vazando) e medidas saem. */
export function exposicaoImprimivel(texto: string | null | undefined, r?: number | null): string {
  const t = (texto ?? "").replace(/\s+/g, " ").trim();
  if (!t) return CELULA_AUSENTE;
  if (/^\d+([.,]\d+)?$/.test(t)) return CELULA_AUSENTE;
  if (r != null && t === String(r)) return CELULA_AUSENTE;
  if (textoPareceMedida(t)) return CELULA_AUSENTE;
  return t;
}

export function notaTabelaResultado(data: AepDataset): string {
  return (
    NOTA_TABELA_RESULTADO +
    " Ofensivos: comportamento ofensivo só é constatado quando o percentual chega a 50% (empresa ou GES); abaixo disso, segue a faixa de P da seção 04."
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
    const pDoGes = valorPorChaveGes(ajustesP, g.label);
    if (!g.perigos || !pDoGes) return g;
    const recalculado = perigosDoGrupo(g.respostas, dims, pDoGes);
    return {
      ...g,
      perigos: semPerigosOfensivos(recalculado),
    };
  });
  const ajustesFeitos = gesInventario.flatMap((g) =>
    (g.perigos ?? [])
      .filter((l) => l.ajustado)
      .map((l) => ({
        g,
        l,
        justificativa: (valorPorChaveGes(justificativasP, g.label)?.[l.perigo] ?? "").trim(),
      })),
  );
  // Relato de assédio e de eventos violentos: uma linha cada, da empresa toda,
  // sem setor. A nota geral usa só GES com 3+ respostas (protege os pequenos
  // por subtração) e só aparece quando o relato também está nesses GES: senão,
  // "nota 0% e houve relato" apontaria um GES pequeno.
  const respostasEmpresa = gesInventario.flatMap((g) => g.respostas);
  const relatosEmpresa = relatosOfensivos(respostasEmpresa, dims);
  const linhasRelato = data.relatosOfensivos.map((perigo) => ({
    perigo,
    nota: relatosEmpresa.includes(perigo)
      ? perigosDoGrupo(respostasEmpresa, dims).find((l) => l.perigo === perigo)
      : undefined,
  }));
  return { gesInventario, ajustesFeitos, linhasRelato };
}

/** Só ajustes com justificativa completa — genérico/truncado/corrompido fica de fora. */
export function ajustesImprimiveis(ajustes: AjusteFeito[]): AjusteFeito[] {
  return ajustes.filter((a) => justificativaImprimivel(a.justificativa));
}

export type PendenciaEmissao = {
  tipo: "efetivo" | "processo_expostos" | "assinatura" | "justificativa";
  detalhe: string;
  /** Setor (ou "Empresa") a que a pendência pertence, para agrupar na tela. */
  grupo?: string;
  /** O que falta, em poucas palavras ("efetivo total", "expostos"…). */
  item?: string;
};

export type GrupoPendencias = { grupo: string; resumo: string };

/**
 * Junta as pendências por setor: uma linha "GES 01 — X: efetivo total, expostos"
 * em vez de uma linha por campo. Justificativas de P viram uma contagem.
 */
export function agruparPendencias(pendencias: PendenciaEmissao[]): GrupoPendencias[] {
  const ordem: string[] = [];
  const porGrupo = new Map<string, { itens: string[]; justificativas: number }>();
  for (const p of pendencias) {
    const g = p.grupo ?? "Outros";
    if (!porGrupo.has(g)) {
      porGrupo.set(g, { itens: [], justificativas: 0 });
      ordem.push(g);
    }
    const e = porGrupo.get(g)!;
    if (p.tipo === "justificativa") e.justificativas += 1;
    else {
      const item = p.item ?? p.detalhe;
      if (!e.itens.includes(item)) e.itens.push(item);
    }
  }
  return ordem.map((grupo) => {
    const e = porGrupo.get(grupo)!;
    const partes = [...e.itens];
    if (e.justificativas)
      partes.push(
        `justificativa do P ajustado (${e.justificativas} ${e.justificativas === 1 ? "perigo" : "perigos"})`,
      );
    return { grupo, resumo: partes.join(", ") };
  });
}

/** O que ainda falta preencher antes de emitir a AEP (não bloqueia o PDF). */
export function pendenciasEmissaoAep(
  data: AepDataset,
  inv: InventarioCalculado,
  efetivoPorGes?: Record<string, number>,
  avaliacoes: AvaliacoesCampo = {},
): PendenciaEmissao[] {
  const out: PendenciaEmissao[] = [];
  const visto = new Set<string>();
  const push = (tipo: PendenciaEmissao["tipo"], detalhe: string, grupo?: string, item?: string) => {
    if (visto.has(detalhe)) return;
    visto.add(detalhe);
    out.push({ tipo, detalhe, grupo, item });
  };
  const limpo = (t: string) => t.replace(/\s+/g, " ").trim();
  // Efetivo e expostos são opcionais: sem eles o PDF mostra "—" e não é pendência.
  const blocos = blocosInventario(inv, efetivoPorGes, avaliacoes);
  for (const s of blocos.setores) {
    if (!s.processo || s.processo === CELULA_AUSENTE) {
      push("processo_expostos", `Processo: ${s.setor}`, limpo(s.setor), "processo");
    }
  }
  for (const a of inv.ajustesFeitos) {
    if (!justificativaImprimivel(a.justificativa)) {
      push(
        "justificativa",
        `Justificativa de P incompleta: ${formatLabelGes(a.g.label).replace(/\n/g, " ")} — ${a.l.perigo}`,
        limpo(formatLabelGes(a.g.label)),
      );
    }
  }
  if (!formatarLocalAssinaturaAep(data.empresa)) {
    push(
      "assinatura",
      "Cidade/UF da empresa (cadastro) para o local de assinatura",
      "Empresa",
      "cidade/UF no cadastro (local da assinatura)",
    );
  }
  return out;
}

export const PENDENTE_CAMPO_SIGILO = "Pendente de avaliação em campo (sigilo — n < 3)";
export const TITULO_VERIFICACAO_SIGILOSA =
  "Verificação sigilosa — Comportamentos ofensivos (empresa toda)";
export const SUBTITULO_INVENTARIO = "NR-01, 1.5.7.3.2";

/** Uma vez só, fora das células: o P do questionário ainda não foi confirmado em campo. */
export const NOTA_P_PROVISORIO =
  "O P do questionário é provisório até confirmação em campo (NR-01, 1.5.4.4.5.3).";

export const MARCA_P_AJUSTADO = "ajustado";

export type PerigoInventario = {
  perigo: string;
  fonte: string;
  agravos: string;
  medidas: string;
  exposicao: string;
  /** P de 1 a 5. Nulo quando o relato ainda não tem nota publicável. */
  p: number | null;
  /** S de 1 a 5. Nulo quando o relato ainda não tem nota publicável. */
  s: number | null;
  nivel: Nivel | null;
  /** P do questionário foi trocado pelo responsável técnico. */
  ajustado: boolean;
  /** Texto fora do badge, usado só na verificação sigilosa. */
  observacao: string;
  /** P do questionário, para o diálogo de ajuste em campo. */
  pQuestionario: number | null;
  /** Perigo observado só em campo, fora do questionário. */
  origemCampo: boolean;
};

export type BlocoSetorInventario = {
  label: string;
  setor: string;
  expostos: string;
  processo: string;
  pendente: boolean;
  perigos: PerigoInventario[];
};

export type InventarioSecao05 = {
  setores: BlocoSetorInventario[];
  relatos: PerigoInventario[];
};

const traco = (v: string | null | undefined) => (v && v.trim() ? v.trim() : "—");

function fonteDoQuestionario(l: LinhaPerigo): string {
  const porIndicio = new Map<string, number>();
  for (const it of l.itens) {
    const atual = porIndicio.get(it.item.indicio);
    if (atual == null || it.criticidade > atual) porIndicio.set(it.item.indicio, it.criticidade);
  }
  return [...porIndicio.entries()].map(([indicio, pct]) => `${indicio} ${fmtPct(pct)}`).join("; ");
}

function linhaCampo(p: PerigoCampo, gesChave?: string): PerigoInventario {
  const r = p.p * p.s;
  return {
    perigo: p.perigo,
    fonte: p.fonte.trim(),
    agravos: AGRAVOS[p.perigo],
    medidas: medidasExistentesImprimiveis(p.medidas, gesChave, p.perigo),
    exposicao: exposicaoImprimivel(p.exposicao, r),
    p: p.p,
    s: p.s,
    nivel: nivelDoRisco(r),
    ajustado: false,
    observacao: "",
    pQuestionario: p.p,
    origemCampo: true,
  };
}

export function celulaP(l: Pick<PerigoInventario, "p" | "ajustado">): string {
  if (l.p == null) return "—";
  return l.ajustado ? `${l.p}\n${MARCA_P_AJUSTADO}` : String(l.p);
}

export function celulaS(l: Pick<PerigoInventario, "s">): string {
  return l.s == null ? "—" : String(l.s);
}

/** Badge só com o nome do nível. A observação sigilosa fica numa linha à parte. */
export function celulaNivel(l: Pick<PerigoInventario, "nivel" | "observacao">): string {
  const nivel = l.nivel ?? (l.observacao ? "" : "—");
  return [nivel, l.observacao].filter(Boolean).join("\n") || "—";
}

/** Seção 05 — um bloco por setor; relatos sigilosos ficam fora da lista de setores. */
export function blocosInventario(
  inv: InventarioCalculado,
  efetivoPorGes?: Record<string, number>,
  avaliacoes: AvaliacoesCampo = {},
): InventarioSecao05 {
  const setores = inv.gesInventario.map((g): BlocoSetorInventario => {
    const campo = avaliacaoDoGes(avaliacoes, g.label);
    const efetivo = campo?.expostos ?? efetivoDoGes(g.label, efetivoPorGes);
    const processo = traco(processoImprimivel(campo?.processo, g.label));
    const expostos = efetivo != null ? String(efetivo) : "—";
    const setor = formatLabelGes(g.label).replace(/\n/g, " ");

    if (!g.perigos) {
      const perigos = (campo?.perigos ?? []).map((p) => linhaCampo(p, g.label));
      return {
        label: g.label,
        setor,
        expostos,
        processo,
        pendente: perigos.length === 0,
        perigos,
      };
    }

    const porPerigo = new Map((campo?.perigos ?? []).map((p) => [p.perigo, p]));
    const perigos: PerigoInventario[] = g.perigos.map((l) => {
      const extra = porPerigo.get(l.perigo);
      porPerigo.delete(l.perigo);
      const detalhe = campo?.ajustesP?.[l.perigo];
      return {
        perigo: l.perigo,
        fonte: extra?.fonte.trim() || fonteDoQuestionario(l),
        agravos: l.agravos,
        medidas: medidasExistentesImprimiveis(
          extra?.medidas || detalhe?.medidas,
          g.label,
          l.perigo,
        ),
        exposicao: exposicaoImprimivel(
          extra?.exposicao || detalhe?.exposicao || campo?.exposicao,
          l.r,
        ),
        p: l.p,
        s: l.s,
        nivel: l.nivel,
        ajustado: l.ajustado,
        observacao: "",
        pQuestionario: l.pQuestionario,
        origemCampo: false,
      };
    });
    if (campo) {
      for (const extra of porPerigo.values()) perigos.push(linhaCampo(extra, g.label));
    }
    return {
      label: g.label,
      setor,
      expostos,
      processo,
      pendente: false,
      perigos,
    };
  });

  const relatos = inv.linhasRelato.map(({ perigo, nota }): PerigoInventario => ({
    perigo,
    fonte: nota
      ? `Nota geral do questionário: ${fmtPct(nota.criticidade)}. Houve relato.`
      : "Houve relato no questionário (setor e nota não informados por sigilo)",
    agravos: AGRAVOS[perigo],
    medidas: "—",
    exposicao: "—",
    p: nota?.p ?? null,
    s: nota?.s ?? null,
    nivel: nota?.nivel ?? null,
    ajustado: false,
    observacao: nota
      ? "VERIFICAÇÃO SIGILOSA do relato"
      : "Classificar em campo\nVERIFICAÇÃO SIGILOSA do relato",
    pQuestionario: nota?.pQuestionario ?? null,
    origemCampo: false,
  }));

  return { setores, relatos };
}

/** Visão em linhas, para testes e para quem ainda lê o inventário linha a linha. */
export type LinhaInventario = {
  gesCurto: string;
  primeira: boolean;
  ges: string;
  processo: string;
  perigo: string;
  fonte: string;
  agravos: string;
  expostos: string;
  medidas: string;
  exposicao: string;
  p: number | null;
  s: number | null;
  nivel: Nivel | null;
  ajustado: boolean;
  observacao: string;
  tipo: "perigo" | "sigilo" | "relato";
};

export function linhasInventario(
  inv: InventarioCalculado,
  efetivoPorGes?: Record<string, number>,
  avaliacoes: AvaliacoesCampo = {},
): LinhaInventario[] {
  const blocos = blocosInventario(inv, efetivoPorGes, avaliacoes);
  const out: LinhaInventario[] = [];
  for (const s of blocos.setores) {
    if (s.pendente) {
      out.push({
        gesCurto: s.setor,
        primeira: true,
        ges: s.setor,
        processo: s.processo,
        perigo: PENDENTE_CAMPO_SIGILO,
        fonte: "",
        agravos: "—",
        expostos: s.expostos,
        medidas: "—",
        exposicao: "—",
        p: null,
        s: null,
        nivel: null,
        ajustado: false,
        observacao: "",
        tipo: "sigilo",
      });
      continue;
    }
    s.perigos.forEach((p, i) => {
      out.push({
        gesCurto: s.setor,
        primeira: i === 0,
        ges: i === 0 ? s.setor : "",
        processo: i === 0 ? s.processo : "",
        perigo: p.perigo,
        fonte: p.fonte,
        agravos: p.agravos,
        expostos: i === 0 ? s.expostos : "",
        medidas: p.medidas,
        exposicao: p.exposicao,
        p: p.p,
        s: p.s,
        nivel: p.nivel,
        ajustado: p.ajustado,
        observacao: p.observacao,
        tipo: "perigo",
      });
    });
  }
  for (const r of blocos.relatos) {
    out.push({
      gesCurto: TITULO_VERIFICACAO_SIGILOSA,
      primeira: true,
      ges: TITULO_VERIFICACAO_SIGILOSA,
      processo: "—",
      perigo: r.perigo,
      fonte: r.fonte,
      agravos: r.agravos,
      expostos: "—",
      medidas: r.medidas,
      exposicao: r.exposicao,
      p: r.p,
      s: r.s,
      nivel: r.nivel,
      ajustado: r.ajustado,
      observacao: r.observacao,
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
  /** Chave crua do GES (ou relato sigiloso), para gravar o plano. */
  gesChave: string;
  perigo: string;
  medidas: string[];
  prazo: string;
  /** "Moderado\nR = 12" ou "Relato no questionário". */
  nivelTexto: string;
  nivel: Nivel | null;
  relato: boolean;
  responsavel: string;
  acompanhamento: string;
  afericao: string;
  status: StatusPlano;
};

const ORDEM_NIVEL: Nivel[] = ["Intolerável", "Substancial", "Moderado"];

function mesclarAcaoPlano(linha: LinhaPlano, acoes: AcoesPlano): LinhaPlano {
  const salvo = acoes[chaveAcaoPlano(linha.gesChave, linha.perigo)];
  if (!salvo) return linha;
  const medidas = medidasComoLista(salvo.medidas);
  return {
    ...linha,
    medidas: medidas.length ? medidas : linha.medidas,
    prazo: salvo.prazo || linha.prazo,
    responsavel: salvo.responsavel,
    acompanhamento: salvo.acompanhamento,
    afericao: salvo.afericao,
    status: salvo.status,
  };
}

/** Seção 06 — só R ≥ 9 (Moderado, Substancial, Intolerável), inclusive no relato sigiloso. */
export function linhasPlano(inv: InventarioCalculado, acoes: AcoesPlano = {}): LinhaPlano[] {
  const out: LinhaPlano[] = inv.linhasRelato
    .filter(({ nota }) => nota != null && nota.r >= 9)
    .map(({ perigo }) => ({
      ges: "Todos os setores (sigilo)",
      gesChave: GES_CHAVE_RELATO,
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
      responsavel: "",
      acompanhamento: "",
      afericao: "",
      status: "pendente" as const,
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
      const doModelo = acoesPlanoDoPerigo(l.perigo, g.label);
      const sugeridas = ordenarMedidasOrganizacionaisPrimeiro(
        getRecomendacoesPorFaixa(dom, l.nivel.toUpperCase() as Nivel5),
      )
        .map((a) => a.titulo)
        .filter(tituloAcaoSemManter);
      out.push({
        ges: formatLabelGes(g.label),
        gesChave: g.label,
        perigo: l.perigo,
        medidas: doModelo?.length
          ? doModelo
          : sugeridas.length
            ? sugeridas.slice(0, 2)
            : ["Revisar condições de trabalho e controles em campo"],
        prazo: PRAZO[l.nivel],
        nivelTexto: `${l.nivel}\nR = ${l.r}`,
        nivel: l.nivel,
        relato: false,
        responsavel: "",
        acompanhamento: "",
        afericao: "",
        status: "pendente",
      });
    });
  return out.map((l) => mesclarAcaoPlano(l, acoes));
}

export const NOTA_PLANO =
  "Só entram riscos com P × S igual ou maior que 9 (Moderado, Substancial ou Intolerável). Trivial e Tolerável ficam em monitoramento. " +
  "Medidas na organização do trabalho vêm antes das individuais (Guia MTE, p. 15). A empresa define responsável, " +
  "cronograma, forma de acompanhamento e aferição de resultado (NR-01, 1.5.5.2.2).";

export const SEM_ACAO_OBRIGATORIA =
  "Nenhum risco com P × S igual ou maior que 9 nesta avaliação: não há ação obrigatória no plano. Manter o monitoramento e reavaliar no ciclo do PGR.";

/** Avisos abaixo do plano: domínios que a coleta não mediu. */
export function avisosPlano(data: AepDataset, _inv: InventarioCalculado): string[] {
  const out: string[] = [];
  const naoMedidos = dominiosNaoMedidos(data);
  if (naoMedidos.length) {
    out.push(
      `Lembrete: ${naoMedidos.join(", ")} não foi medido nesta coleta. Verificar esse(s) domínio(s) em campo (observação e conversa com a equipe) e incluir no plano o que for identificado.`,
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// Células das tabelas impressas (seções 05 e 06). A AEP e o "Inventário PGR"
// exportado usam estas mesmas colunas, então os dois PDFs não divergem.
// ---------------------------------------------------------------------------

export const CABECALHO_SETOR_INVENTARIO = ["Setor", "Processo, ambiente ou atividade"] as const;

export const CABECALHO_INVENTARIO = [
  "Perigo e fonte",
  "Agravos",
  "Medidas existentes",
  "Exposição",
  "P",
  "S",
  "Nível",
] as const;

export function celulasInventario(l: LinhaInventario): string[] {
  return [l.perigo, l.agravos, l.medidas, l.exposicao, celulaP(l), celulaS(l), celulaNivel(l)];
}

export const A_DEFINIR_EMPRESA = "A definir com a empresa";

export const CABECALHO_PLANO = [
  "GES",
  "Perigo",
  "Medidas propostas",
  "Prazo máximo",
  "Nível",
  "Responsável",
  "Acompanhamento",
  "Aferição de eficácia",
] as const;

const preenchidoOuPadrao = (v: string) => (v.trim() ? v.trim() : A_DEFINIR_EMPRESA);

/** Responsável, acompanhamento e aferição: o que a empresa salvou, ou o aviso para preencher. */
export function celulasPlano(l: LinhaPlano): string[] {
  return [
    l.ges,
    l.perigo,
    l.medidas.map((m) => "• " + m).join("\n"),
    l.prazo,
    l.nivelTexto,
    preenchidoOuPadrao(l.responsavel),
    preenchidoOuPadrao(l.acompanhamento),
    preenchidoOuPadrao(l.afericao),
  ];
}
