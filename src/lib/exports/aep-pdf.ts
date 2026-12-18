// =====================================================================
// AEP — AVALIAÇÃO ERGONÔMICA PRELIMINAR
// FOCO: RISCOS PSICOSSOCIAIS (NR-01 / NR-17)
// Estrutura técnico-legal premium — 13 seções
// Lógica: COPSOQBR → Agente/Situação → Perigo → Consequência (Guia MTE) →
//          Prob × Sev → Nível → Inventário PGR → Plano de Ação
// =====================================================================

import { carregarJsPdf } from "@/lib/pdf-loader";
import { toast } from "sonner";
import { getRecomendacoesPorFaixa } from "@/lib/recomendacoes";
import {
  type AepDataset,
  type Nivel5,
  NIVEL5_TEXTO,
  NIVEL5_FILL,
  assertAgrupamentoGesAplicado,
  suprimirSubgruposFuncoes,
  ROTULO_DEMAIS_SETORES,
  dominiosNaoMedidos,
} from "./aep-data";
import { AGRAVOS, type Perigo } from "@/lib/aep-catalogo";
import {
  perigosDoGrupo,
  relatosOfensivos,
  semPerigosOfensivos,
  DIRETRIZ,
  PRAZO,
  P_ROTULO,
  fmtPct,
  nivelDoRisco,
  vaiParaPlano,
  type Nivel,
} from "@/lib/aep-calculo";

// ---- Paleta executiva ----
const PRIMARY: [number, number, number] = [15, 23, 42]; // #0F172A
const ACCENT: [number, number, number] = [37, 99, 235]; // #2563EB
const SOFT_BG: [number, number, number] = [243, 244, 246];

/**
 * Medidas de apoio individual (acolhimento, PAE) vão para o fim da lista: o
 * Guia MTE (p. 15) dá preferência às intervenções que modificam a organização
 * do trabalho.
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

/** "37791119000130" → "37.791.119/0001-30". Outros formatos ficam como vieram. */
export function formatarCnpj(v: string | null | undefined): string {
  const t = String(v ?? "").trim();
  if (!/^\d{14}$/.test(t)) return t || "—";
  return t.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

/** "1412603" → "1412-6/03" (subclasse CNAE). Outros formatos ficam como vieram. */
export function formatarCnae(v: string | null | undefined): string {
  const t = String(v ?? "").trim();
  if (!/^\d{7}$/.test(t)) return t || "—";
  return t.replace(/^(\d{4})(\d)(\d{2})$/, "$1-$2/$3");
}

/** Efetivo do GES (trabalhadores, não respostas), ou `null` se não informado. */
function efetivoDoGes(label: string, efetivo?: Record<string, number>): number | null {
  const v = efetivo?.[label];
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

export type AepPdfOptions = {
  incluirGraficos?: boolean;
  incluirPlanoAcao?: boolean;
  incluirAnexos?: boolean;
  logoEmpresaDataUrl?: string | null;
  /** true (padrão) = mostra somente GES avaliados; false = inclui GES sem avaliação */
  somenteAvaliados?: boolean;
  /** Recebe o nome da etapa atual; usado para diagnóstico de erro na UI */
  onStep?: (step: string) => void;
  /** Quando true, propaga o erro em vez de apenas exibir toast (default false p/ compat) */
  throwOnError?: boolean;
  /** Se presente, marca o PDF como Reavaliação Setorial Complementar */
  contextoReavaliacao?: {
    campanhaOriginal: string;
    motivo: string;
    setoresEscopo: string[];
    respostasValidas: number;
  };
  /**
   * P ajustado em campo pelo responsável técnico, por GES (rótulo) e perigo.
   * Só vale para esta exportação; não é gravado no banco.
   */
  ajustesP?: Record<string, Partial<Record<Perigo, number>>>;
  /**
   * Justificativa de cada P ajustado (mesmas chaves de `ajustesP`). Obrigatória:
   * sem ela o PDF não é gerado. Sai impressa na seção 05 (rastreabilidade,
   * NR-01, 1.5.7.3.3).
   */
  justificativasP?: Record<string, Partial<Record<Perigo, string>>>;
  /**
   * Efetivo total por GES (rótulo do GES → nº de trabalhadores). O cadastro de
   * setores ainda não guarda esse número: sem ele, o PDF imprime "[Preencher]".
   */
  efetivoPorGes?: Record<string, number>;
  /** Controles cadastrados por chave "setorId|dominio" (tipo 'existente'). */
  controlesMap?: Map<
    string,
    Array<{
      description: string;
      validated: boolean;
      validated_at: string | null;
      status: string;
    }>
  >;
};

export async function gerarRelatorioAEPpdf(data: AepDataset, opts: AepPdfOptions = {}) {
  const step = (s: string) => {
    try {
      opts.onStep?.(s);
    } catch {}
    try {
      console.log("[AEP-PDF] etapa:", s);
    } catch {}
  };
  try {
    step("init: validar dataset");
    assertAgrupamentoGesAplicado(data);
    const incluirPlanoAcao = opts.incluirPlanoAcao ?? true;
    const incluirAnexos = opts.incluirAnexos ?? true;
    const somenteAvaliados = opts.somenteAvaliados ?? true;

    const { jsPDF, autoTable } = await carregarJsPdf();
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const margin = 40;
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    let y = margin;

    const rgb = (c: [number, number, number]) => doc.setTextColor(c[0], c[1], c[2]);
    const fillRgb = (c: [number, number, number]) => doc.setFillColor(c[0], c[1], c[2]);
    const ensure = (h: number) => {
      if (y + h > pageH - 60) {
        doc.addPage();
        y = margin + 30;
      }
    };

    let secCount = 0;
    const sectionTitle = (titulo: string, opts?: { samePageIfFits?: number }) => {
      step(`seção: ${titulo}`);

      // Por padrão cada capítulo principal inicia em nova página.
      // Se samePageIfFits for informado e couber na página atual, mantém na mesma página.
      if (secCount > 0) {
        const fits = opts?.samePageIfFits && y + opts.samePageIfFits <= pageH - 60;
        if (!fits) {
          doc.addPage();
          y = margin + 30;
        }
      }
      secCount += 1;
      const num = String(secCount).padStart(2, "0");
      fillRgb(ACCENT);
      doc.roundedRect(margin, y, 38, 28, 4, 4, "F");
      rgb([255, 255, 255]);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text(num, margin + 19, y + 19, { align: "center" });
      rgb(PRIMARY);
      doc.setFontSize(13);
      doc.setFont("helvetica", "bold");
      doc.text(titulo.toUpperCase(), margin + 48, y + 19);
      doc.setDrawColor(ACCENT[0], ACCENT[1], ACCENT[2]);
      doc.setLineWidth(0.6);
      doc.line(margin, y + 32, pageW - margin, y + 32);
      doc.setLineWidth(0.2);
      rgb([30, 30, 30]);
      doc.setFont("helvetica", "normal");
      y += 46;
    };

    const subTitle = (txt: string) => {
      ensure(24);
      rgb(PRIMARY);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10.5);
      doc.text(txt, margin, y);
      y += 14;
      rgb([40, 40, 40]);
      doc.setFont("helvetica", "normal");
    };

    const paragraph = (text: string, size = 10) => {
      ensure(20);
      doc.setFontSize(size);
      rgb([40, 40, 40]);
      doc.setFont("helvetica", "normal");
      const lines = doc.splitTextToSize(text, pageW - margin * 2);
      lines.forEach((ln: string) => {
        ensure(size + 4);
        doc.text(ln, margin, y);
        y += size + 4;
      });
      y += 4;
    };

    const bullets = (items: string[]) => items.forEach((i) => paragraph("• " + i));

    const callout = (text: string, color: [number, number, number] = ACCENT) => {
      ensure(40);
      doc.setFontSize(9.5);
      const lines = doc.splitTextToSize(text, pageW - margin * 2 - 20);
      const h = 14 + lines.length * 13;
      fillRgb(color);
      doc.setGState(new (doc as any).GState({ opacity: 0.08 }));
      doc.rect(margin, y, pageW - margin * 2, h, "F");
      doc.setGState(new (doc as any).GState({ opacity: 1 }));
      doc.setDrawColor(color[0], color[1], color[2]);
      doc.setLineWidth(2.5);
      doc.line(margin, y, margin, y + h);
      doc.setLineWidth(0.2);
      rgb([40, 40, 40]);
      doc.setFont("helvetica", "normal");
      doc.text(lines, margin + 12, y + 16);
      y += h + 10;
    };

    // ============== CAPA ==============
    // Página de rosto técnica: fundo branco, texto PRETO. A capa anterior era
    // um PNG comercial (slogans, blocos de benefícios do sistema e um QR
    // estático — o mesmo em todos os relatórios — sob "Documento auditável").
    // Aqui fica só o que identifica o documento: de quem é, o que é, sob quais
    // normas e quando foi elaborado.
    //
    // Sem o subtítulo "(INVENTÁRIO DE RISCOS PSICOSSOCIAIS)": a AEP SUBSIDIA o
    // inventário do PGR, não é o inventário. Os dois nomes na capa misturavam
    // documentos distintos.
    {
      const e0 = data.empresa;
      const razao = String((e0 as any)?.razao_social ?? e0?.nome ?? data.empresaNome ?? "").trim();

      const PRETO: [number, number, number] = [0, 0, 0];
      const centro = pageW / 2;

      // Empresa, no alto.
      rgb(PRETO);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text(razao.toUpperCase(), centro, 118, {
        align: "center",
        maxWidth: pageW - margin * 2,
      } as any);

      // O que é o documento, no centro óptico da página.
      doc.setFontSize(46);
      doc.text("AEP", centro, 372, { align: "center" });
      doc.setFontSize(14);
      doc.text("AVALIAÇÃO ERGONÔMICA PRELIMINAR", centro, 404, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(11);
      doc.text("Fatores de Riscos Psicossociais Relacionados ao Trabalho", centro, 424, {
        align: "center",
      });

      // Capa só com empresa, título e subtítulo: período e versão ficam na seção 01.

      // Sem bloco de identificação no pé. CNPJ, responsável técnico, formação,
      // registro, cargo e as datas são a seção 01 (Dados da Empresa), na página
      // seguinte; a base normativa está no rodapé de toda página e na seção 03.
      // Repeti-los na capa só duplicava — e obrigava a manter dois lugares em
      // dia com a mesma informação.
      if (data.rascunho) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        rgb([120, 120, 120]);
        doc.text("RASCUNHO — DEMONSTRAÇÃO COM DADOS FICTÍCIOS", centro, pageH - 64, {
          align: "center",
        });
      }
    }

    // ============== 01. IDENTIFICAÇÃO ==============
    doc.addPage();
    y = margin + 10;
    sectionTitle("Identificação da Empresa");
    const e = data.empresa;
    const perColeta =
      data.periodo.inicio || data.periodo.fim
        ? { inicio: data.periodo.inicio, fim: data.periodo.fim }
        : data.coleta;
    const dataColeta =
      perColeta.inicio || perColeta.fim
        ? perColeta.inicio === perColeta.fim
          ? (perColeta.inicio ?? "—")
          : `${perColeta.inicio ?? "—"} a ${perColeta.fim ?? "—"}`
        : "Não informado";
    const rt = data.responsavelTec;
    const respNome = (rt?.nome || data.responsavelTecnico || "").trim() || "—";
    const respForm = (rt?.formacao || (e as any)?.resp_formacao || "").trim();
    const respReg = (rt?.registro || (e as any)?.resp_registro || "").trim();
    const respCargo = (rt?.cargo || (e as any)?.responsavel_cargo || "")
      .trim()
      .replace(/Segurnça/gi, "Segurança")
      .replace(/Seguranca/g, "Segurança");
    const temSigilo = data.gesInventario.some((g) => g.perigos === null);
    const linhasEmpresa: string[][] = [
      ["Razão social", String((e as any)?.razao_social ?? e?.nome ?? data.empresaNome)],
      ["CNPJ", formatarCnpj(e?.cnpj)],
      ["CNAE", formatarCnae((e as any)?.cnae)],
      ["Endereço", String((e as any)?.endereco ?? "").trim() || "—"],
      ["Período da coleta", dataColeta],
      ["Versão do questionário", data.versaoQuestionario?.nome ?? "—"],
      [
        "Respostas válidas",
        temSigilo ? "Omitido (há GES com menos de 3 respostas)" : String(data.totalRespostas),
      ],
      ["Responsável técnico", respNome],
      ["Formação / registro", [respForm, respReg].filter(Boolean).join(" — ") || "—"],
      ["Cargo", respCargo || "—"],
    ].filter((l) => l[0] === "Responsável técnico" || l[1] !== "—");
    autoTable(doc, {
      startY: y,
      body: linhasEmpresa,
      theme: "plain",
      styles: { fontSize: 9.5, cellPadding: 5, valign: "top" },
      columnStyles: {
        0: { cellWidth: 170, fontStyle: "bold", textColor: PRIMARY, fillColor: SOFT_BG },
        1: { textColor: [40, 40, 40] },
      },
      margin: { left: margin, right: margin },
    });
    y = (doc as any).lastAutoTable.finalY + 14;

    // Domínio sem nenhuma resposta: quem lê só a primeira página precisa saber
    // que o inventário não cobre esse risco.
    const naoMedidos = dominiosNaoMedidos(data);
    if (naoMedidos.length) {
      callout(
        `ATENÇÃO — não medido nesta coleta: ${naoMedidos.join(", ")}. A ausência no inventário não significa ausência de risco.`,
        [180, 83, 9],
      );
    }

    if (opts.contextoReavaliacao) {
      const ctx = opts.contextoReavaliacao;
      callout(
        `Reavaliação setorial complementar da campanha "${ctx.campanhaOriginal}"` +
          (ctx.setoresEscopo.length ? `, só nos GES: ${ctx.setoresEscopo.join("; ")}` : "") +
          ". Não substitui a avaliação geral anterior.",
        ACCENT,
      );
    }

    // ============== 02. METODOLOGIA E SIGILO ==============
    sectionTitle("Metodologia e Preservação de Sigilo", { samePageIfFits: 230 });
    bullets([
      "Questionário anônimo, escala de 1 a 5, sobre fatores de risco da organização do trabalho (perigos). " +
        "Cada pergunta está ligada a um perigo do Guia MTE (2025).",
      "Criticidade: direta = (média - 1) / 4 × 100; invertida = (5 - média) / 4 × 100. " +
        "P vem da criticidade (seção 04) e é provisório: o responsável técnico confirma ou ajusta em campo " +
        "pelas exigências da atividade e pelos controles existentes (NR-01, 1.5.4.4.5.3).",
      "S é fixa por perigo; quando um perigo reúne itens de S diferentes, vale a maior (NR-01, 1.5.4.4.4.1). Resultado R = P × S.",
      "Sintomas de saúde, satisfação geral e canal de denúncia não entram no risco: medem efeito ou proteção, não perigo." +
        (data.itensForaDoRisco > 0
          ? ` Nesta versão, ${data.itensForaDoRisco} pergunta(s) ficaram fora do cálculo por isso.`
          : ""),
      'Sigilo (Guia MTE, p. 10): na tabela estatística (seção 03), GES com menos de 3 respostas são somados em "Demais setores agrupados". ' +
        "No inventário (seção 05) cada GES tem linha própria; quando tem menos de 3 respostas, fica sem nota e é avaliado em campo.",
    ]);

    // ============== 03. GES E RESULTADO DO QUESTIONÁRIO ==============
    sectionTitle("Caracterização dos GES e Resultado do Questionário", { samePageIfFits: 200 });
    const domCols = (
      [
        ["demandas", "Demandas"],
        ["organizacao", "Organiz."],
        ["relacoes", "Relações"],
        ["interface", "Trab.-vida"],
        ["ofensivos", "Ofensivos"],
      ] as const
    ).filter(([id]) =>
      data.estatisticaQuestionario.some((l) => l.dominios?.some((d) => d.dominio === id)),
    );
    const funcoesDoGes = (label: string): string => {
      const g = data.gesInventario.find((x) => x.label === label);
      if (!g || g.n < 3) return "Omitidas por sigilo";
      const sup = suprimirSubgruposFuncoes(g.funcoes);
      return sup.linhasExibicao.join("\n") || "—";
    };
    autoTable(doc, {
      startY: y,
      head: [["GES / Setores", "Funções", "Efetivo total", "Resp.", ...domCols.map(([, t]) => t)]],
      body: data.estatisticaQuestionario.map((l) => {
        const agrupado = l.label.startsWith(`${ROTULO_DEMAIS_SETORES}:`);
        // Efetivo é o nº de trabalhadores do GES (cadastro), não de respostas.
        const efetivo = agrupado
          ? "[Preencher]"
          : String(efetivoDoGes(l.label, opts.efetivoPorGes) ?? "[Preencher]");
        if (!l.dominios) {
          return [
            formatLabelGes(l.label),
            "Omitidas por sigilo",
            efetivo,
            "< 3",
            ...domCols.map(() => "sigilo"),
          ];
        }
        return [
          formatLabelGes(l.label),
          agrupado ? "Omitidas por sigilo" : funcoesDoGes(l.label),
          efetivo,
          String(l.n),
          ...domCols.map(([id]) => {
            // Com relato, o % de ofensivos por GES mostraria de onde ele veio.
            if (id === "ofensivos" && data.relatoOfensivo) return "sigilo";
            const d = l.dominios!.find((x) => x.dominio === id);
            return d ? fmtPct(d.criticidade) : "n/a";
          }),
        ];
      }),
      headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 7.5, halign: "center" },
      styles: { fontSize: 7.5, cellPadding: 3, valign: "middle", overflow: "linebreak" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { fontStyle: "bold", cellWidth: 112 },
        1: { cellWidth: 95 },
        2: { halign: "center", cellWidth: 48 },
        3: { halign: "center", cellWidth: 30 },
        ...Object.fromEntries(
          domCols.map((_, i) => [
            i + 4,
            { cellWidth: (pageW - margin * 2 - 285) / domCols.length },
          ]),
        ),
      },
      didParseCell: (h) => {
        if (h.column.index >= 2) h.cell.styles.halign = "center";
      },
      margin: { left: margin, right: margin },
      // Linha de GES não se divide entre páginas (nome cortado no meio).
      rowPageBreak: "avoid",
    });
    y = (doc as any).lastAutoTable.finalY + 6;
    paragraph(
      "Valores = criticidade média do domínio (0% = sem risco percebido; 100% = máximo). " +
        "n/a = domínio não medido nesta versão. Funções e quantidades com até 3 respostas são omitidas por sigilo." +
        (data.relatoOfensivo
          ? " Ofensivos: houve relato no questionário; o percentual por GES não é informado, por sigilo (ver seção 05)."
          : ""),
      8,
    );
    {
      // Descritivos, da empresa toda (consolidado que já exclui os GES pequenos
      // isolados) e só com 3+ respostas: não entram no risco nem identificam GES.
      const ind: string[] = [];
      const saude = data.fatoresGerais.find((f) => f.dim.id === "saude");
      if (saude && saude.n >= 3) ind.push(`Saúde e bem-estar: criticidade ${saude.scorePct}%`);
      for (const i of data.indicadoresComplementares ?? []) {
        if (i.n < 3) continue;
        ind.push(
          i.tipo === "satisfacao"
            ? `Insatisfação geral: ${i.percentual}%`
            : `Canal seguro favorável: ${i.percentual}%`,
        );
      }
      if (ind.length) {
        paragraph(
          `Indicadores complementares (descritivos, empresa toda; não entram no cálculo de risco): ${ind.join(" · ")}.`,
          8,
        );
      }
    }

    // ============== 04. CRITÉRIOS (MATRIZ 5×5) ==============
    sectionTitle("Critérios de Avaliação", { samePageIfFits: 330 });
    {
      const cores: Record<
        string,
        { fill: [number, number, number]; txt: [number, number, number] }
      > = {
        Trivial: { fill: NIVEL5_FILL.TRIVIAL, txt: NIVEL5_TEXTO.TRIVIAL },
        Tolerável: { fill: NIVEL5_FILL["TOLERÁVEL"], txt: NIVEL5_TEXTO["TOLERÁVEL"] },
        Moderado: { fill: NIVEL5_FILL.MODERADO, txt: NIVEL5_TEXTO.MODERADO },
        Substancial: { fill: NIVEL5_FILL.SUBSTANCIAL, txt: NIVEL5_TEXTO.SUBSTANCIAL },
        Intolerável: { fill: NIVEL5_FILL["INTOLERÁVEL"], txt: NIVEL5_TEXTO["INTOLERÁVEL"] },
      };
      autoTable(doc, {
        startY: y,
        head: [["P \\ S", "S1", "S2", "S3", "S4", "S5"]],
        body: [5, 4, 3, 2, 1].map((p) => [
          `P${p} — ${P_ROTULO[p]}`,
          ...[1, 2, 3, 4, 5].map((s) => String(p * s)),
        ]),
        headStyles: { fillColor: PRIMARY, textColor: 255, fontSize: 8, halign: "center" },
        styles: { fontSize: 8, cellPadding: 3, halign: "center" },
        columnStyles: { 0: { halign: "left", fontStyle: "bold", cellWidth: 130 } },
        didParseCell: (h) => {
          if (h.section === "body" && h.column.index >= 1) {
            const c = cores[nivelDoRisco(Number(h.cell.raw))];
            h.cell.styles.fillColor = c.fill;
            h.cell.styles.textColor = c.txt;
            h.cell.styles.fontStyle = "bold";
          }
        },
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 8;
      autoTable(doc, {
        startY: y,
        head: [["R = P × S", "Nível", "Plano de ação", "Prazo máximo"]],
        body: (
          [
            ["1 a 3", "Trivial"],
            ["4 a 8", "Tolerável"],
            ["9 a 12", "Moderado"],
            ["13 a 15", "Substancial"],
            ["16 a 25", "Intolerável"],
          ] as const
        ).map(([faixa, n]) => [
          faixa,
          n,
          vaiParaPlano(n === "Trivial" ? 1 : n === "Tolerável" ? 4 : 9)
            ? `SIM — ${DIRETRIZ[n].toLowerCase()}`
            : `NÃO — ${DIRETRIZ[n].toLowerCase()}`,
          PRAZO[n],
        ]),
        headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8 },
        styles: { fontSize: 8, cellPadding: 3 },
        columnStyles: {
          0: { cellWidth: 60, halign: "center" },
          1: { cellWidth: 75, fontStyle: "bold" },
        },
        didParseCell: (h) => {
          if (h.section === "body" && h.column.index === 1) {
            const c = cores[String(h.cell.raw)];
            if (c) {
              h.cell.styles.fillColor = c.fill;
              h.cell.styles.textColor = c.txt;
            }
          }
        },
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 6;
      paragraph(
        "P (criticidade): 0–20% P1 · 21–40% P2 · 41–60% P3 · 61–80% P4 · 81–100% P5. " +
          "Mais trabalhadores expostos antecipam o prazo (NR-01, 1.5.5.2.1.1).",
        8,
      );
      paragraph(
        "S: 3 = estresse ocupacional; 4 = transtornos psicológicos / DORT; 5 = adoecimento ou lesão grave.",
        8,
      );
    }

    // P ajustado em campo (se houver) recalcula R, nível e plano.
    const dimsAplicadas = data.fatoresGerais.map((f) => f.dim);
    const gesInventario = data.gesInventario.map((g) => {
      if (!g.perigos || !opts.ajustesP?.[g.label]) return g;
      const recalculado = perigosDoGrupo(g.respostas, dimsAplicadas, opts.ajustesP[g.label]);
      return {
        ...g,
        perigos: data.relatoOfensivo ? semPerigosOfensivos(recalculado) : recalculado,
      };
    });
    // Todo P ajustado precisa de justificativa (NR-01, 1.5.7.3.3).
    const ajustesFeitos = gesInventario.flatMap((g) =>
      (g.perigos ?? [])
        .filter((l) => l.ajustado)
        .map((l) => ({
          g,
          l,
          justificativa: (opts.justificativasP?.[g.label]?.[l.perigo] ?? "").trim(),
        })),
    );
    const semJustificativa = ajustesFeitos.filter((a) => !a.justificativa);
    if (semJustificativa.length) {
      throw new Error(
        `P ajustado em campo sem justificativa: ${semJustificativa
          .map((a) => `${a.g.label} — ${a.l.perigo}`)
          .join("; ")}`,
      );
    }
    // Relato de assédio e de eventos violentos: uma linha cada, da empresa
    // toda, sem setor. A nota geral usa só GES com 3+ respostas (protege os
    // pequenos por subtração) e só é impressa quando o relato também aparece
    // nesses GES: senão, "nota 0% e houve relato" apontaria um GES pequeno.
    const publicaveis = gesInventario.filter((g) => g.perigos).flatMap((g) => g.respostas);
    const relatosPublicaveis = relatosOfensivos(publicaveis, dimsAplicadas);
    const linhasRelato = data.relatosOfensivos.map((perigo) => {
      const nota = relatosPublicaveis.includes(perigo)
        ? perigosDoGrupo(publicaveis, dimsAplicadas).find((l) => l.perigo === perigo)
        : undefined;
      return { perigo, nota };
    });

    // ============== 05. INVENTÁRIO (paisagem) ==============
    doc.addPage("a4", "landscape");
    {
      const lW = doc.internal.pageSize.getWidth();
      y = margin + 10;
      secCount += 1;
      const num = String(secCount).padStart(2, "0");
      fillRgb(ACCENT);
      doc.roundedRect(margin, y, 38, 28, 4, 4, "F");
      rgb([255, 255, 255]);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text(num, margin + 19, y + 19, { align: "center" });
      rgb(PRIMARY);
      doc.text("INVENTÁRIO DE RISCOS PSICOSSOCIAIS POR SETOR", margin + 48, y + 19);
      doc.setDrawColor(ACCENT[0], ACCENT[1], ACCENT[2]);
      doc.line(margin, y + 32, lW - margin, y + 32);
      y += 44;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      rgb([60, 60, 60]);
      doc.text(
        doc.splitTextToSize(
          "Conteúdo mínimo da NR-01, 1.5.7.3.2: (a) processos e ambientes, (b) atividades, (c) perigo e fonte, (d) agravos, " +
            "(e) grupo exposto, (f) medidas existentes, (g) exposição, (h) resultado da AEP e (i) avaliação P × S. " +
            "Itens a, b, f e g são confirmados em campo pelo responsável técnico.",
          lW - margin * 2,
        ),
        margin,
        y,
      );
      y += 24;
      const invBody: any[] = [];
      // GES de cada linha: o nome só vai na primeira linha do grupo, e quando o
      // grupo continua na página seguinte ela começaria sem dizer de qual GES é.
      const gesDaLinha: string[] = [];
      let paginaInv = 0;
      const CAMPO_PROCESSO = "[Descrever em campo]";
      const CAMPO_MEDIDAS = '[Informar controles ou "Nenhuma"]';
      const CAMPO_EXPOSICAO = "[Confirmar em campo]";
      // Efetivo do GES (trabalhadores), nunca o nº de respostas.
      const expostos = (label: string) =>
        `total: ${efetivoDoGes(label, opts.efetivoPorGes) ?? "[X]"}`;
      for (const g of gesInventario) {
        // O nº de respostas fica só na seção 03 (não repetir aqui).
        const grupo = formatLabelGes(g.label) + (g.perigos ? "" : "\nMenos de 3 respostas");
        if (!g.perigos) {
          invBody.push([
            grupo,
            CAMPO_PROCESSO,
            "Perigos a identificar em campo\nSem nota por sigilo (menos de 3 respostas)",
            "A definir em campo",
            expostos(g.label),
            CAMPO_MEDIDAS,
            CAMPO_EXPOSICAO,
            "Avaliar em campo (sigilo)",
          ]);
          continue;
        }
        g.perigos.forEach((l, i) => {
          gesDaLinha[invBody.length] = formatLabelGes(g.label).split("\n")[0];
          const fonte = l.itens
            .map((it) => `${it.item.indicio}: ${fmtPct(it.criticidade)}`)
            .join("\n");
          invBody.push([
            i === 0 ? grupo : "",
            i === 0 ? CAMPO_PROCESSO : "",
            `${l.perigo}\nFonte: organização do trabalho — ${fonte}`,
            l.agravos,
            i === 0 ? expostos(g.label) : "",
            CAMPO_MEDIDAS,
            CAMPO_EXPOSICAO,
            `P${l.p} × S${l.s} = ${l.r}\n${l.nivel.toUpperCase()}` +
              (l.ajustado
                ? `\n(P ajustado em campo; questionário: P${l.pQuestionario}; justificativa abaixo)`
                : "\n(P provisório)"),
          ]);
        });
      }
      for (const { perigo, nota } of linhasRelato) {
        invBody.push([
          "Todos os setores\n(setor não informado por sigilo)",
          CAMPO_PROCESSO,
          `${perigo}\n` +
            (nota
              ? `Nota geral do questionário: ${fmtPct(nota.criticidade)}. Houve relato.`
              : "Houve relato no questionário (setor e nota não informados por sigilo)"),
          AGRAVOS[perigo],
          "Todos os trabalhadores",
          CAMPO_MEDIDAS,
          CAMPO_EXPOSICAO,
          (nota
            ? `P${nota.p} × S${nota.s} = ${nota.r}\n${nota.nivel.toUpperCase()}\n`
            : "Classificar em campo\n") + "+ VERIFICAÇÃO SIGILOSA do relato",
        ]);
      }
      autoTable(doc, {
        startY: y,
        head: [
          [
            "(e) GES / Setor",
            "(a)(b) Processo, ambiente e atividade real",
            "(c)(h) Perigo (Guia MTE) e fonte / indício",
            "(d) Possíveis agravos",
            "(e) Expostos",
            "(f) Medidas existentes",
            "(g) Exposição (dur. / freq. / intens.)",
            "(i) P × S / Nível",
          ],
        ],
        body: invBody,
        headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 7.5, valign: "middle" },
        styles: { fontSize: 7.2, cellPadding: 3, valign: "top", overflow: "linebreak" },
        willDrawCell: (h) => {
          if (h.section !== "body" || h.column.index !== 0) return;
          const pag = (h as any).pageNumber as number;
          if (pag !== paginaInv) {
            paginaInv = pag;
            const cont = gesDaLinha[h.row.index];
            if (cont && !String(h.cell.raw ?? "").trim()) h.cell.text = [`${cont} (cont.)`];
          }
        },
        columnStyles: {
          0: { cellWidth: 88, fontStyle: "bold" },
          1: { cellWidth: 80, textColor: [110, 110, 110], fontStyle: "italic" },
          2: { cellWidth: 168 },
          3: { cellWidth: 70 },
          4: { cellWidth: 56 },
          5: { cellWidth: 82, textColor: [110, 110, 110], fontStyle: "italic" },
          6: { cellWidth: 82, textColor: [110, 110, 110], fontStyle: "italic" },
          7: { cellWidth: 136 },
        },
        didParseCell: (h) => {
          if (h.section === "body" && h.column.index === 7) {
            const t = String(h.cell.raw ?? "").toUpperCase();
            const n5 = (
              ["INTOLERÁVEL", "SUBSTANCIAL", "MODERADO", "TOLERÁVEL", "TRIVIAL"] as Nivel5[]
            ).find((k) => t.includes(k));
            if (n5) {
              h.cell.styles.fillColor = NIVEL5_FILL[n5];
              h.cell.styles.textColor = NIVEL5_TEXTO[n5];
              h.cell.styles.fontStyle = "bold";
            }
          }
        },
        rowPageBreak: "avoid",
        margin: { left: margin, right: margin, top: margin + 20 },
      });
      {
        const nota = doc.splitTextToSize(
          "O potencial físico de DORT e as demais áreas da NR-17 (mobiliário, cargas, máquinas/ferramentas e conforto ambiental) devem ser avaliados na parte física da NR-17 no PGR.",
          lW - margin * 2,
        );
        let yNota = (doc as any).lastAutoTable.finalY + 12;
        if (yNota + nota.length * 10 > doc.internal.pageSize.getHeight() - 45) {
          doc.addPage("a4", "landscape");
          yNota = margin + 30;
        }
        doc.setFont("helvetica", "italic");
        doc.setFontSize(8);
        rgb([60, 60, 60]);
        doc.text(nota, margin, yNota);
        doc.setFont("helvetica", "normal");
        (doc as any).lastAutoTable.finalY = yNota + nota.length * 10;
      }
      if (ajustesFeitos.length) {
        autoTable(doc, {
          startY: (doc as any).lastAutoTable.finalY + 12,
          head: [
            [
              "GES",
              "Perigo",
              "P do questionário",
              "P em campo",
              "Justificativa do responsável técnico (NR-01, 1.5.7.3.3)",
            ],
          ],
          body: ajustesFeitos.map(({ g, l, justificativa }) => [
            formatLabelGes(g.label),
            l.perigo,
            `P${l.pQuestionario}`,
            `P${l.p} (R = ${l.r}, ${l.nivel})`,
            justificativa,
          ]),
          headStyles: { fillColor: PRIMARY, textColor: 255, fontSize: 7.5 },
          styles: { fontSize: 7.2, cellPadding: 3, valign: "top", overflow: "linebreak" },
          columnStyles: {
            0: { cellWidth: 120, fontStyle: "bold" },
            1: { cellWidth: 125 },
            2: { cellWidth: 60, halign: "center" },
            3: { cellWidth: 95 },
          },
          rowPageBreak: "avoid",
          margin: { left: margin, right: margin, top: margin + 20 },
        });
      }
    }

    // ============== 06. PLANO DE AÇÃO (só R ≥ 9) ==============
    if (incluirPlanoAcao) {
      doc.addPage("a4", "portrait");
      y = margin + 10;
      sectionTitle("Plano de Ação", { samePageIfFits: 1 });
      paragraph(
        "Só entram riscos com P × S igual ou maior que 9 (Moderado, Substancial ou Intolerável). Trivial e Tolerável ficam em monitoramento. " +
          "Medidas na organização do trabalho vêm antes das individuais (Guia MTE, p. 15). A empresa define responsável, " +
          "cronograma, forma de acompanhamento e aferição de resultado (NR-01, 1.5.5.2.2).",
        9,
      );
      {
        const ordemNivel: Nivel[] = ["Intolerável", "Substancial", "Moderado"];
        const linhasPlano: any[] = [];
        for (const { perigo } of linhasRelato) {
          linhasPlano.push([
            "Todos os setores (sigilo)",
            perigo,
            perigo === "Eventos violentos ou traumáticos"
              ? "• Verificar o relato em campo, com sigilo, sem perguntar quem respondeu\n• Rever situações de ameaça ou agressão (atendimento, trabalho isolado) e o acolhimento de quem foi exposto"
              : "• Divulgar o canal de denúncia e conferir se a equipe confia nele\n• Verificar o relato em campo, com sigilo, sem perguntar quem respondeu",
            "Imediato (até 30 dias)",
            "Relato no questionário",
          ]);
        }
        const itensPlano = gesInventario.flatMap((g) =>
          (g.perigos ?? []).filter((l) => l.plano).map((l) => ({ g, l })),
        );
        itensPlano
          .sort(
            (a, b) =>
              ordemNivel.indexOf(a.l.nivel) - ordemNivel.indexOf(b.l.nivel) ||
              b.l.r - a.l.r ||
              b.g.n - a.g.n,
          )
          .forEach(({ g, l }) => {
            const dom = l.itens[0]?.item.dominio ?? "";
            const acoes = ordenarMedidasOrganizacionaisPrimeiro(
              getRecomendacoesPorFaixa(dom, l.nivel.toUpperCase() as Nivel5),
            );
            linhasPlano.push([
              formatLabelGes(g.label),
              l.perigo,
              acoes.length
                ? acoes
                    .slice(0, 2)
                    .map((a) => "• " + a.titulo)
                    .join("\n")
                : "• Verificar condições de trabalho e controles em campo",
              PRAZO[l.nivel],
              `${l.nivel}\nR = ${l.r}`,
            ]);
          });
        if (linhasPlano.length === 0) {
          callout(
            "Nenhum risco com P × S igual ou maior que 9 nesta avaliação: não há ação obrigatória no plano. Manter o monitoramento e reavaliar no ciclo do PGR.",
            ACCENT,
          );
        } else {
          autoTable(doc, {
            startY: y,
            head: [
              [
                "GES",
                "Perigo",
                "Medidas sugeridas",
                "Prazo máximo",
                "Nível",
                "Responsável",
                "Acompanhamento",
                "Aferição de eficácia",
              ],
            ],
            // Responsável e aferição são da empresa (NR-01, 1.5.5.2.2): indicação
            // para preencher, não texto inventado.
            body: linhasPlano.map((l) => [
              ...l,
              "A definir com a empresa",
              "A definir com a empresa",
              "A definir com a empresa",
            ]),
            headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8 },
            styles: { fontSize: 7.8, cellPadding: 3.5, valign: "top", overflow: "linebreak" },
            columnStyles: {
              // Soma 515 pt (A4 retrato menos margens). "Acompanhamento" em
              // negrito 8 pt ocupa ~70 pt: abaixo de 78 a palavra quebra no meio.
              0: { cellWidth: 70, fontStyle: "bold" },
              1: { cellWidth: 66 },
              2: { cellWidth: 92 },
              3: { cellWidth: 44 },
              4: { cellWidth: 50 },
              5: {
                cellWidth: 56,
                textColor: [110, 110, 110],
                fontStyle: "italic",
                minCellHeight: 34,
              },
              6: { cellWidth: 78, textColor: [110, 110, 110], fontStyle: "italic" },
              7: { cellWidth: 59, textColor: [110, 110, 110], fontStyle: "italic" },
            },
            didParseCell: (h) => {
              if (h.section === "body" && h.column.index === 4) {
                const t = String(h.cell.raw ?? "").toUpperCase();
                const n5 = (["INTOLERÁVEL", "SUBSTANCIAL", "MODERADO"] as Nivel5[]).find((k) =>
                  t.includes(k),
                );
                if (n5) {
                  h.cell.styles.fillColor = NIVEL5_FILL[n5];
                  h.cell.styles.textColor = NIVEL5_TEXTO[n5];
                  h.cell.styles.fontStyle = "bold";
                }
              }
            },
            rowPageBreak: "avoid",
            margin: { left: margin, right: margin },
          });
          y = (doc as any).lastAutoTable.finalY + 10;
        }
        const naoMedidosPlano = dominiosNaoMedidos(data);
        if (naoMedidosPlano.length) {
          paragraph(
            `Lembrete: ${naoMedidosPlano.join(", ")} não foi medido nesta coleta. Verificar esse(s) domínio(s) em campo (observação e conversa com a equipe) e incluir no plano o que for identificado.`,
            8.5,
          );
        }
        const semNotaGes = gesInventario.filter((g) => !g.perigos);
        if (semNotaGes.length) {
          paragraph(
            `Avaliar em campo (menos de 3 respostas, sem nota por sigilo): ${semNotaGes
              .map((g) => formatLabelGes(g.label).replace(/\n/g, " "))
              .join("; ")}. Observar a atividade e ouvir a equipe toda.`,
            8.5,
          );
        }
      }
    } else {
      // Sem plano: o encerramento volta ao retrato, fora da página do inventário.
      doc.addPage("a4", "portrait");
      y = margin + 10;
    }

    // ============== 07. ENCERRAMENTO, ASSINATURAS E GUARDA ==============
    sectionTitle("Encerramento, Assinaturas e Guarda", { samePageIfFits: 280 });
    paragraph(
      "Esta AEP (NR-17, 17.3.1) subsidia o Inventário de Riscos e o Plano de Ação do PGR (NR-01, 1.5.7.3.2 e 1.5.5.2). " +
        "As classificações são provisórias até a confirmação em campo pelo responsável técnico, com participação dos " +
        "trabalhadores (NR-17, 17.3.8). A avaliação deve ser revista em até 2 anos, ou antes nos casos do subitem 1.5.4.4.6 da NR-01.",
      9,
    );
    paragraph(
      "Guarda: manter este documento e o histórico de atualizações por no mínimo 20 anos (NR-01, 1.5.7.3.3), disponível aos trabalhadores, sindicatos e à Inspeção do Trabalho (NR-01, 1.5.7.2.1).",
      9,
    );
    {
      ensure(140);
      y += 14;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      rgb([40, 40, 40]);
      doc.text("Local e data: ________________________, ____/____/20__", margin, y);
      y += 40;
      const larg = (pageW - margin * 2 - 40) / 2;
      const cx1 = margin + larg / 2;
      const cx2 = pageW - margin - larg / 2;
      doc.setDrawColor(80);
      doc.setLineWidth(0.6);
      doc.line(margin, y, margin + larg, y);
      doc.line(pageW - margin - larg, y, pageW - margin, y);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      rgb(PRIMARY);
      // Nomes longos quebram dentro da largura da linha de assinatura, e o que
      // vem abaixo desce junto (antes o nome passava da linha e da margem).
      const nomeResp = doc.splitTextToSize(
        respNome === "—" ? "Responsável Técnico" : respNome,
        larg,
      ) as string[];
      const razaoEmp = String((e as any)?.razao_social ?? e?.nome ?? data.empresaNome);
      const razaoLinhas = doc.splitTextToSize(razaoEmp, larg) as string[];
      doc.text(nomeResp, cx1, y + 14, { align: "center" });
      doc.text(razaoLinhas, cx2, y + 14, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      rgb([60, 60, 60]);
      const l2 =
        [respForm, respReg].filter(Boolean).join(" — ") || "Formação / Registro Profissional";
      const l2Linhas = doc.splitTextToSize(l2, larg) as string[];
      const y1 = y + 14 + nomeResp.length * 11.5;
      doc.text(l2Linhas, cx1, y1, { align: "center" });
      doc.text("Responsável técnico — elaboração", cx1, y1 + l2Linhas.length * 10.5 + 2, {
        align: "center",
      });
      const y2 = y + 14 + razaoLinhas.length * 11.5;
      doc.text("Nome e cargo do representante", cx2, y2 + 2, { align: "center" });
      doc.text("Empresa — ciência e recebimento", cx2, y2 + 14, { align: "center" });
      y = Math.max(y1 + l2Linhas.length * 10.5 + 14, y2 + 26);
    }

    // ============== Remoção de páginas vazias ==============
    // Detecta páginas sem conteúdo desenhado (criadas por overflow de tabelas
    // ou transições) e as remove ANTES de pintar cabeçalho/rodapé, para que
    // o relatório nunca exiba uma página com apenas o rodapé.
    {
      const internalPages: any[] = (doc as any).internal.pages;
      // internal.pages[0] é placeholder; páginas reais começam em 1
      for (let p = internalPages.length - 1; p >= 2; p--) {
        const ops = internalPages[p];
        const streamLen = Array.isArray(ops) ? ops.join("").length : 0;
        // Página verdadeiramente vazia tem stream muito curto (< 120 chars).
        // Páginas com tabela/título têm milhares de chars.
        if (streamLen < 120) {
          (doc as any).deletePage(p);
        }
      }
    }

    // ============== Cabeçalho/rodapé ==============
    const pages = doc.getNumberOfPages();

    for (let p = 2; p <= pages; p++) {
      doc.setPage(p);
      // Dimensões DA PÁGINA: a seção 07 é em paisagem, e com as medidas do
      // retrato o cabeçalho saía cortado e o rodapé caía fora da página.
      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();
      fillRgb(PRIMARY);
      doc.rect(0, 0, pageW, 18, "F");
      rgb([255, 255, 255]);
      doc.setFontSize(8);
      doc.setFont("helvetica", "bold");
      doc.text("AEP — AVALIAÇÃO ERGONÔMICA PRELIMINAR  •  RISCOS PSICOSSOCIAIS", margin, 12);
      doc.setFont("helvetica", "normal");
      doc.text(truncate(data.empresaNome, 50), pageW - margin, 12, { align: "right" });
      doc.setDrawColor(220);
      doc.setLineWidth(0.4);
      doc.line(margin, pageH - 30, pageW - margin, pageH - 30);
      rgb([110, 110, 110]);
      doc.setFontSize(8);
      doc.text("PSICOSAFETY  •  NR-01 / NR-17 / Guia MTE", margin, pageH - 16);
      doc.text(`Página ${p} de ${pages}`, pageW - margin, pageH - 16, { align: "right" });

      // Marca d'água "RASCUNHO" quando emitido em modo prévia
      if (data.rascunho) {
        const curPageW = doc.internal.pageSize.getWidth();
        const curPageH = doc.internal.pageSize.getHeight();
        doc.setGState(new (doc as any).GState({ opacity: 0.06 }));
        doc.setFont("helvetica", "bold");
        doc.setFontSize(70);
        doc.setTextColor(220, 38, 38);
        doc.text("RASCUNHO", curPageW / 2, curPageH / 2, { align: "center", angle: 30 });
        doc.setFontSize(14);
        doc.text("NÃO VÁLIDO PARA FISCALIZAÇÃO", curPageW / 2, curPageH / 2 + 50, {
          align: "center",
          angle: 30,
        });
        doc.setGState(new (doc as any).GState({ opacity: 1 }));
        doc.setTextColor(40, 40, 40);
      }
    }

    step("salvando arquivo");
    const fileName = `AEP-PSICOSAFETY-${slug(data.empresaNome)}.pdf`;
    doc.save(fileName);
    toast.success("Relatório AEP gerado com sucesso");
  } catch (err: any) {
    console.error("[AEP-PDF] falha interna:", err);
    if (opts.throwOnError) throw err;
    toast.error("Falha ao gerar PDF: " + (err?.message ?? String(err)), { duration: 10000 });
  }
}

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}
function slug(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // tira o acento solto: "metalúrgica" virava "metalu-rgica"
    .replace(/[^\w]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

// Formata "GES 08 — ALMOXARIFADO" em duas linhas: o código numa, os setores
// na outra. Os espaços dos nomes ficam NORMAIS: antes viravam NBSP para "não
// quebrar palavra", mas um nome longo sem ponto de quebra fazia o autoTable
// cortar letra a letra ("Preve|ntiva", "Recurs|os"). As larguras das colunas
// são medidas para caber a palavra mais longa usual (~62 pt em negrito 7,8).
function formatLabelGes(label: string): string {
  if (!label) return "—";
  // Grupo dos GES com menos de 3 respostas: um GES por linha.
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
