// =====================================================================
// AEP — AVALIAÇÃO ERGONÔMICA PRELIMINAR
// FOCO: RISCOS PSICOSSOCIAIS (NR-01 / NR-17)
// Estrutura técnico-legal premium — 13 seções
// Lógica: COPSOQBR → Agente/Situação → Perigo → Consequência (Guia MTE) →
//          Prob × Sev → Nível → Inventário PGR → Plano de Ação
// =====================================================================

import { carregarJsPdf } from "@/lib/pdf-loader";
import { toast } from "sonner";
import { NOTA_MEDIDAS_COLETIVAS, getRecomendacoesPorFaixa } from "@/lib/recomendacoes";
import { textoContagemRelatorio } from "@/lib/versoes-respostas";
import {
  type AepDataset,
  type LinhaFator,
  type NivelRisco,
  type Nivel5,
  classificarRisco,
  nivel5FromValor,
  NIVEL5_COR,
  NIVEL5_FILL,
  NIVEL5_FAIXA,
  mteParaDim,
  mteParaDimensao,
  MTE_MAPA,
  assertAgrupamentoGesAplicado,
  gesAvaliacaoQualitativa,
  suprimirSubgruposFuncoes,
  rotuloProbabilidade,
  classificacaoProvisoria,
  ROTULO_DEMAIS_SETORES,
  dominiosDoInstrumentoPorFator,
  textoClassificacaoProvisoria,
  linhasInventarioDoGes,
  dominiosNaoMedidos,
  nivel4From5,
} from "./aep-data";
import { AGRAVOS, type Perigo } from "@/lib/aep-catalogo";
import {
  perigosDoGrupo,
  DIRETRIZ,
  PRAZO,
  P_ROTULO,
  fmtPct,
  nivelDoRisco,
  vaiParaPlano,
  type Nivel,
} from "@/lib/aep-calculo";

async function urlToDataUrl(url: string): Promise<string> {
  const blob = await fetch(url).then((r) => r.blob());
  return await new Promise<string>((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result as string);
    fr.onerror = reject;
    fr.readAsDataURL(blob);
  });
}

function createProbabilityAxisPng(widthPt: number, heightPt: number): string | null {
  if (typeof document === "undefined") return null;

  const scale = 4;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(widthPt * scale);
  canvas.height = Math.round(heightPt * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#e5e7eb";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = "#0f172a";
  ctx.font = `${11 * scale}px Helvetica, Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("PROBABILIDADE", 0, 0);
  ctx.restore();

  return canvas.toDataURL("image/png");
}

// ---- Paleta executiva ----
const PRIMARY: [number, number, number] = [15, 23, 42]; // #0F172A
const ACCENT: [number, number, number] = [37, 99, 235]; // #2563EB
const SOFT_BG: [number, number, number] = [243, 244, 246];

const NIVEL_COR: Record<NivelRisco, [number, number, number]> = {
  Baixo: [22, 163, 74],
  Médio: [202, 138, 4],
  Alto: [234, 88, 12],
  Crítico: [220, 38, 38],
};
const NIVEL_FILL: Record<NivelRisco, [number, number, number]> = {
  Baixo: [220, 252, 231],
  Médio: [254, 249, 195],
  Alto: [255, 237, 213],
  Crítico: [254, 226, 226],
};

const NIVEL_PRIORIDADE: Record<NivelRisco, string> = {
  Crítico: "1ª — Imediata",
  Alto: "2ª — Alta",
  Médio: "3ª — Média",
  Baixo: "4ª — Monitorar",
};

const NIVEL_CONTROLE: Record<NivelRisco, string> = {
  Crítico: "Intolerável — ações imediatas",
  Alto: "Substancial — controle necessário",
  Médio: "Moderado — controle adicional",
  Baixo: "Tolerável — monitoramento",
};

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

const NIVEL_PRAZO: Record<NivelRisco, string> = {
  Crítico: "Imediato (até 30 dias)",
  Alto: "Curto prazo (até 90 dias)",
  Médio: "Médio prazo (até 180 dias)",
  Baixo: "Monitoramento (até 12 meses)",
};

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
      ["CNPJ", e?.cnpj ?? "—"],
      ["CNAE", (e as any)?.cnae ?? "—"],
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
      head: [["GES / Setores", "Funções", "Resp.", ...domCols.map(([, t]) => t)]],
      body: data.estatisticaQuestionario.map((l) => {
        const agrupado = l.label.startsWith(`${ROTULO_DEMAIS_SETORES}:`);
        if (!l.dominios) {
          return [
            formatLabelGes(l.label),
            "Omitidas por sigilo",
            "< 3",
            ...domCols.map(() => "sigilo"),
          ];
        }
        return [
          formatLabelGes(l.label),
          agrupado ? "Omitidas por sigilo" : funcoesDoGes(l.label),
          String(l.n),
          ...domCols.map(([id]) => {
            const d = l.dominios!.find((x) => x.dominio === id);
            return d ? fmtPct(d.criticidade) : "n/a";
          }),
        ];
      }),
      headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 7.5, halign: "center" },
      styles: { fontSize: 7.5, cellPadding: 3, valign: "middle", overflow: "linebreak" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { fontStyle: "bold", cellWidth: 125 },
        1: { cellWidth: 105 },
        2: { halign: "center", cellWidth: 30 },
        ...Object.fromEntries(
          domCols.map((_, i) => [
            i + 3,
            { cellWidth: (pageW - margin * 2 - 260) / domCols.length },
          ]),
        ),
      },
      didParseCell: (h) => {
        if (h.column.index >= 3) h.cell.styles.halign = "center";
      },
      margin: { left: margin, right: margin },
    });
    y = (doc as any).lastAutoTable.finalY + 6;
    paragraph(
      "Valores = criticidade média do domínio (0% = sem risco percebido; 100% = máximo). " +
        "n/a = domínio não medido nesta versão. Funções e quantidades com até 3 respostas são omitidas por sigilo.",
      8,
    );

    // ============== 04. CRITÉRIOS (MATRIZ 5×5) ==============
    sectionTitle("Critérios de Avaliação", { samePageIfFits: 330 });
    {
      const cores: Record<
        string,
        { fill: [number, number, number]; txt: [number, number, number] }
      > = {
        Trivial: { fill: NIVEL5_FILL.TRIVIAL, txt: NIVEL5_COR.TRIVIAL },
        Tolerável: { fill: NIVEL5_FILL["TOLERÁVEL"], txt: NIVEL5_COR["TOLERÁVEL"] },
        Moderado: { fill: NIVEL5_FILL.MODERADO, txt: NIVEL5_COR.MODERADO },
        Substancial: { fill: NIVEL5_FILL.SUBSTANCIAL, txt: NIVEL5_COR.SUBSTANCIAL },
        Intolerável: { fill: NIVEL5_FILL["INTOLERÁVEL"], txt: NIVEL5_COR["INTOLERÁVEL"] },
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
    const gesInventario = data.gesInventario.map((g) =>
      g.perigos && opts.ajustesP?.[g.label]
        ? { ...g, perigos: perigosDoGrupo(g.respostas, dimsAplicadas, opts.ajustesP[g.label]) }
        : g,
    );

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
      for (const g of gesInventario) {
        // O nº de respostas fica só na seção 03 (não repetir aqui).
        const grupo = formatLabelGes(g.label) + (g.perigos ? "" : "\nMenos de 3 respostas");
        if (!g.perigos) {
          invBody.push([
            grupo,
            "Perigos a identificar em campo",
            "Sem nota por sigilo (menos de 3 respostas)",
            "A definir em campo",
            "A verificar em campo",
            "Avaliar em campo (sigilo)",
          ]);
          continue;
        }
        g.perigos.forEach((l, i) => {
          const fonte = l.itens
            .map((it) => `${it.item.indicio}: ${fmtPct(it.criticidade)}`)
            .join("\n");
          invBody.push([
            i === 0 ? grupo : "",
            l.perigo,
            `Organização do trabalho — ${fonte}`,
            l.agravos,
            "A verificar em campo",
            `P${l.p} × S${l.s} = ${l.r}\n${l.nivel.toUpperCase()}` +
              (l.ajustado
                ? `\n(P ajustado em campo; questionário: P${l.pQuestionario})`
                : "\n(P provisório)"),
          ]);
        });
      }
      if (data.relatoOfensivo) {
        // Nota geral da empresa (só GES com 3+ respostas, para não expor os
        // pequenos por subtração). Por setor indicaria de onde veio o relato.
        const publicaveis = gesInventario.filter((g) => g.perigos).flatMap((g) => g.respostas);
        const notaGeral = perigosDoGrupo(
          publicaveis,
          data.fatoresGerais.map((f) => f.dim),
        ).find((l) => l.perigo === "Assédio de qualquer natureza no trabalho");
        invBody.push([
          "Todos os setores\n(setor não informado por sigilo)",
          "Assédio de qualquer natureza no trabalho",
          notaGeral
            ? `Nota geral do questionário: ${fmtPct(notaGeral.criticidade)}. Houve relato.`
            : "Houve relato no questionário",
          AGRAVOS["Assédio de qualquer natureza no trabalho"],
          "A verificar em campo",
          (notaGeral
            ? `P${notaGeral.p} × S${notaGeral.s} = ${notaGeral.r}\n${notaGeral.nivel.toUpperCase()}\n`
            : "") + "+ VERIFICAÇÃO SIGILOSA do relato",
        ]);
      }
      autoTable(doc, {
        startY: y,
        head: [
          [
            "(a)(b)(e) GES / grupo exposto",
            "(c) Perigo (Guia MTE)",
            "(c)(g)(h) Fonte e resultado por item",
            "(d) Possíveis agravos",
            "(f) Medidas existentes",
            "(i) P × S",
          ],
        ],
        body: invBody,
        headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 7.5, valign: "middle" },
        styles: { fontSize: 7.2, cellPadding: 3, valign: "top", overflow: "linebreak" },
        columnStyles: {
          0: { cellWidth: 120, fontStyle: "bold" },
          1: { cellWidth: 125 },
          2: { cellWidth: 175 },
          3: { cellWidth: 135 },
          4: { cellWidth: 85 },
          5: { cellWidth: 120 },
        },
        didParseCell: (h) => {
          if (h.section === "body" && h.column.index === 5) {
            const t = String(h.cell.raw ?? "").toUpperCase();
            const n5 = (
              ["INTOLERÁVEL", "SUBSTANCIAL", "MODERADO", "TOLERÁVEL", "TRIVIAL"] as Nivel5[]
            ).find((k) => t.includes(k));
            if (n5) {
              h.cell.styles.fillColor = NIVEL5_FILL[n5];
              h.cell.styles.textColor = NIVEL5_COR[n5];
              h.cell.styles.fontStyle = "bold";
            }
          }
        },
        rowPageBreak: "avoid",
        margin: { left: margin, right: margin, top: margin + 20 },
      });
    }

    // ============== 06. PLANO DE AÇÃO (só R ≥ 9) ==============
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
      if (data.relatoOfensivo) {
        linhasPlano.push([
          "Todos os setores (sigilo)",
          "Assédio de qualquer natureza no trabalho",
          "• Divulgar o canal de denúncia e conferir se a equipe confia nele\n• Verificar o relato em campo, com sigilo, sem perguntar quem respondeu",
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
              "Como conferir",
            ],
          ],
          // Responsável e aferição são da empresa (NR-01, 1.5.5.2.2): indicação
          // para preencher, não texto inventado.
          body: linhasPlano.map((l) => [
            ...l,
            "A definir com a empresa",
            "A definir com a empresa",
          ]),
          headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8 },
          styles: { fontSize: 7.8, cellPadding: 3.5, valign: "top", overflow: "linebreak" },
          columnStyles: {
            0: { cellWidth: 62, fontStyle: "bold" },
            1: { cellWidth: 70 },
            2: { cellWidth: 116 },
            3: { cellWidth: 52 },
            4: { cellWidth: 63 },
            5: {
              cellWidth: 76,
              textColor: [110, 110, 110],
              fontStyle: "italic",
              minCellHeight: 34,
            },
            6: { cellWidth: 76, textColor: [110, 110, 110], fontStyle: "italic" },
          },
          didParseCell: (h) => {
            if (h.section === "body" && h.column.index === 4) {
              const t = String(h.cell.raw ?? "").toUpperCase();
              const n5 = (["INTOLERÁVEL", "SUBSTANCIAL", "MODERADO"] as Nivel5[]).find((k) =>
                t.includes(k),
              );
              if (n5) {
                h.cell.styles.fillColor = NIVEL5_FILL[n5];
                h.cell.styles.textColor = NIVEL5_COR[n5];
                h.cell.styles.fontStyle = "bold";
              }
            }
          },
          rowPageBreak: "avoid",
          margin: { left: margin, right: margin },
        });
        y = (doc as any).lastAutoTable.finalY + 10;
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
      ensure(110);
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
      doc.text(respNome === "—" ? "Responsável Técnico" : respNome, cx1, y + 14, {
        align: "center",
      });
      const razaoEmp = String((e as any)?.razao_social ?? e?.nome ?? data.empresaNome);
      doc.text(doc.splitTextToSize(razaoEmp, larg), cx2, y + 14, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      rgb([60, 60, 60]);
      const l2 =
        [respForm, respReg].filter(Boolean).join(" — ") || "Formação / Registro Profissional";
      doc.text(doc.splitTextToSize(l2, larg), cx1, y + 27, { align: "center" });
      doc.text("Responsável técnico — elaboração", cx1, y + 40, { align: "center" });
      doc.text("Nome e cargo do representante", cx2, y + 40, { align: "center" });
      doc.text("Empresa — ciência e recebimento", cx2, y + 52, { align: "center" });
      y += 64;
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

    void classificarRisco;
    void ({} as LinhaFator);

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

// Helper de coloração de coluna por nível
function colorirNivel(colIdx: number, _ord: boolean = false) {
  return (h: any) => {
    if (h.section === "body" && h.column.index === colIdx) {
      const raw = String(h.cell.raw ?? "").toUpperCase();
      const map: Record<string, NivelRisco> = {
        BAIXO: "Baixo",
        MÉDIO: "Médio",
        ALTO: "Alto",
        CRÍTICO: "Crítico",
      };
      let lvl: NivelRisco | undefined = map[raw];
      if (!lvl) {
        // Nomenclatura PGR 5x5 → cor equivalente do nível psicossocial 4
        if (raw.includes("INTOLER")) lvl = "Crítico";
        else if (raw.includes("SUBSTANC")) lvl = "Alto";
        else if (raw.includes("MODERAD")) lvl = "Médio";
        else if (raw.includes("TOLER") || raw.includes("TRIVIAL")) lvl = "Baixo";
        else if (raw.includes("IMEDIATA") || raw.includes("CRÍTIC")) lvl = "Crítico";
        else if (raw.includes("ALTA")) lvl = "Alto";
        else if (raw.includes("MÉDIA")) lvl = "Médio";
        else if (raw.includes("MONITORAR") || raw.includes("BAIX")) lvl = "Baixo";
      }
      if (lvl) {
        h.cell.styles.fillColor = NIVEL_FILL[lvl];
        h.cell.styles.textColor = NIVEL_COR[lvl];
      }
    }
  };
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

// jsPDF.splitTextToSize quebra apenas em espaços normais (" "), nunca dentro
// de uma palavra — desde que cada palavra individual caiba na largura da
// coluna. NBSP-juntar todas as palavras de uma frase forma um único token
// gigante que NÃO cabe, forçando o fallback char-level (quebra no meio).
// Por isso aqui apenas normalizamos o whitespace e devolvemos a string como
// está: quebra ocorre entre palavras, depois de vírgulas, barras e travessões.
function protectWords(s: string): string {
  if (!s) return "—";
  return s.replace(/\s+/g, " ").trim();
}

// Formata "GES 08 — ALMOXARIFADO" em duas linhas, quebrando APENAS entre
// nomes de setores — nunca no meio de uma palavra. Espaços internos do nome
// do setor viram NBSP (\u00A0) para impedir que o autoTable quebre palavras
// como "PACK EXPEDIÇÃO" no meio. O separador " / " entre setores permanece
// como espaço normal — é o único ponto válido de quebra de linha.
//   "GES 05 — PACK / EXPEDIÇÃO / SEPARAÇÃO"  →  "GES 05 —\nPACK / EXPEDIÇÃO / SEPARAÇÃO"
function formatLabelGes(label: string): string {
  if (!label) return "—";
  // Grupo dos GES com menos de 3 respostas: um GES por linha.
  if (label.startsWith(`${ROTULO_DEMAIS_SETORES}:`)) {
    const partes = label.slice(ROTULO_DEMAIS_SETORES.length + 1).split(";");
    return [ROTULO_DEMAIS_SETORES + ":", ...partes.map((p) => p.trim())].join("\n");
  }
  const m = label.match(/^(GES\s*\d+)\s*[—\-–]\s*(.+)$/i);
  if (!m) {
    // Sem prefixo GES — ainda assim protege espaços internos
    return (label || "—").replace(/\s+/g, "\u00A0");
  }
  const prefixo = m[1].toUpperCase().replace(/\s+/g, "\u00A0") + "\u00A0—";
  const setores = m[2]
    .split(/\s*[/,]\s*/)
    .map((s) => s.trim().replace(/\s+/g, "\u00A0"))
    .filter(Boolean);
  if (setores.length === 0) return prefixo;
  return `${prefixo}\n${setores.join(" / ")}`;
}
