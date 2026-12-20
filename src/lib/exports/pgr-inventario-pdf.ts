// =====================================================================
// INVENTÁRIO PGR (exportação da aba "Inventário PGR", modo técnico SST)
// Mesmas linhas da AEP — seções 05 (inventário) e 06 (plano, só R ≥ 9) —
// vindas de `aep-conteudo`. Nada de cálculo próprio aqui: só diagramação.
// =====================================================================
import { carregarJsPdf } from "@/lib/pdf-loader";
import { type AepDataset, type Nivel5, NIVEL5_FILL, NIVEL5_TEXTO } from "./aep-data";
import type { AvaliacoesCampo } from "@/lib/avaliacao-campo";
import type { AcoesPlano } from "@/lib/plano-acao";
import { desenharInventarioSecao05 } from "./inventario-secao05-pdf";
import {
  type InventarioCalculado,
  avisosPlano,
  ajustesImprimiveis,
  blocosInventario,
  CABECALHO_PLANO,
  celulasPlano,
  formatLabelGes,
  linhasPlano,
  NOTA_DORT_NR17,
  NOTA_PLANO,
  SEM_ACAO_OBRIGATORIA,
  textoPdfSeguro,
} from "./aep-conteudo";

const PRIMARY: [number, number, number] = [15, 23, 42];
const ACCENT: [number, number, number] = [37, 99, 235];
const NIVEIS: Nivel5[] = ["INTOLERÁVEL", "SUBSTANCIAL", "MODERADO", "TOLERÁVEL", "TRIVIAL"];

function corNivel(raw: unknown): Nivel5 | undefined {
  const t = String(raw ?? "").toUpperCase();
  return NIVEIS.find((k) => t.includes(k));
}

export type OpcoesInventarioPgr = {
  efetivoPorGes?: Record<string, number>;
  avaliacaoCampo?: AvaliacoesCampo;
  acoesPlano?: AcoesPlano;
  /** Só para teste: não chama `doc.save`. */
  salvar?: boolean;
};

export async function gerarInventarioPgrPdf(
  data: AepDataset,
  inv: InventarioCalculado,
  opts: OpcoesInventarioPgr = {},
) {
  const { jsPDF, autoTable } = await carregarJsPdf();
  const doc = new jsPDF({ unit: "pt", format: "a4", orientation: "landscape" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const margin = 40;
  const ultimaY = () =>
    (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  const ini = data.coleta?.inicio;
  const fim = data.coleta?.fim;
  const periodo = ini && fim ? (ini === fim ? ini : `${ini} a ${fim}`) : "Não informado";

  // Cabeçalho
  doc.setFillColor(...PRIMARY);
  doc.rect(0, 0, W, 64, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("INVENTÁRIO DE RISCOS PSICOSSOCIAIS — PGR", margin, 30);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text("Avaliação P × S da AEP (Guia MTE)", margin, 48);
  doc.setTextColor(...PRIMARY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(doc.splitTextToSize(data.empresaNome, W - margin * 2)[0], margin, 88);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(60, 60, 60);
  const intro = doc.splitTextToSize(
    `Período da coleta: ${periodo}. Mesmos blocos da seção 05 da AEP.`,
    W - margin * 2,
  );
  doc.text(intro, margin, 104);

  const semJustificativa = inv.ajustesFeitos.filter((a) => !a.justificativa);
  if (semJustificativa.length) {
    throw new Error(
      `P ajustado em campo sem justificativa: ${semJustificativa
        .map((a) => `${a.g.label} — ${a.l.perigo}`)
        .join("; ")}`,
    );
  }

  desenharInventarioSecao05(
    doc,
    autoTable as never,
    blocosInventario(inv, opts.efetivoPorGes, opts.avaliacaoCampo),
    104 + intro.length * 11 + 6,
    margin,
  );
  let y = ultimaY() + 12;
  const paragrafo = (texto: string, fonte = 8, estilo: "normal" | "italic" = "normal") => {
    const linhas = doc.splitTextToSize(texto, W - margin * 2);
    if (y + linhas.length * (fonte + 2) > H - 45) {
      doc.addPage("a4", "landscape");
      y = margin + 10;
    }
    doc.setFont("helvetica", estilo);
    doc.setFontSize(fonte);
    doc.setTextColor(60, 60, 60);
    doc.text(linhas, margin, y);
    y += linhas.length * (fonte + 2) + 6;
  };
  paragrafo(NOTA_DORT_NR17, 8, "italic");

  const ajustesOk = ajustesImprimiveis(inv.ajustesFeitos);
  if (ajustesOk.length) {
    if (y + 40 > H - 45) {
      doc.addPage("a4", "landscape");
      y = margin + 10;
    }
    autoTable(doc, {
      startY: y,
      head: [
        [
          "GES",
          "Perigo",
          "P do questionário",
          "P em campo",
          "R",
          "Nível",
          "Justificativa do responsável técnico (NR-01, 1.5.7.3.3)",
        ],
      ],
      body: ajustesOk.map(({ g, l, justificativa }) => [
        textoPdfSeguro(formatLabelGes(g.label)),
        textoPdfSeguro(l.perigo),
        `P${l.pQuestionario}`,
        `P${l.p}`,
        String(l.r),
        l.nivel,
        textoPdfSeguro(justificativa),
      ]),
      headStyles: { fillColor: PRIMARY, textColor: 255, fontSize: 7.5 },
      styles: { fontSize: 7.2, cellPadding: 3, valign: "top", overflow: "linebreak" },
      columnStyles: {
        0: { cellWidth: 110, fontStyle: "bold" },
        1: { cellWidth: 150 },
        2: { cellWidth: 58, halign: "center" },
        3: { cellWidth: 52, halign: "center" },
        4: { cellWidth: 28, halign: "center" },
        5: { cellWidth: 70, halign: "center" },
      },
      showHead: "everyPage",
      rowPageBreak: "avoid",
      margin: { left: margin, right: margin, top: margin, bottom: 40 },
    });
    y = ultimaY() + 12;
  }

  // Plano de ação (só R ≥ 9)
  doc.addPage("a4", "landscape");
  y = margin + 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(...PRIMARY);
  doc.text("PLANO DE AÇÃO (NR-01, 1.5.5.2) — riscos com P × S igual ou maior que 9", margin, y);
  y += 16;
  paragrafo(NOTA_PLANO, 8.5);
  const plano = linhasPlano(inv, opts.acoesPlano).map(celulasPlano);
  if (plano.length === 0) {
    paragrafo(SEM_ACAO_OBRIGATORIA, 9);
  } else {
    autoTable(doc, {
      startY: y,
      head: [[...CABECALHO_PLANO]],
      body: plano,
      headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8 },
      styles: { fontSize: 7.8, cellPadding: 3.5, valign: "top", overflow: "linebreak" },
      columnStyles: {
        0: { cellWidth: 100, fontStyle: "bold" },
        1: { cellWidth: 110 },
        2: { cellWidth: 170 },
        3: { cellWidth: 70 },
        4: { cellWidth: 70 },
        5: { cellWidth: 80, textColor: [110, 110, 110], fontStyle: "italic" },
        6: { cellWidth: 80, textColor: [110, 110, 110], fontStyle: "italic" },
        7: { cellWidth: 82, textColor: [110, 110, 110], fontStyle: "italic" },
      },
      didParseCell: (h) => {
        if (h.section === "body" && h.column.index === 4) {
          const n5 = corNivel(h.cell.raw);
          if (n5) {
            h.cell.styles.fillColor = NIVEL5_FILL[n5];
            h.cell.styles.textColor = NIVEL5_TEXTO[n5];
            h.cell.styles.fontStyle = "bold";
          }
        }
      },
      rowPageBreak: "avoid",
      margin: { left: margin, right: margin, top: margin, bottom: 40 },
    });
    y = ultimaY() + 12;
  }
  for (const aviso of avisosPlano(data, inv)) paragrafo(aviso, 8.5);

  // Rodapé
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(120, 120, 120);
    doc.text("PSICOSAFETY • Inventário PGR — riscos psicossociais", margin, H - 18);
    doc.text(`Página ${i} de ${total}`, W - margin, H - 18, { align: "right" });
  }

  if (opts.salvar !== false) {
    const nome = data.empresaNome.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
    doc.save(`Inventario-PGR-${nome || "empresa"}.pdf`);
  }
  return doc;
}
