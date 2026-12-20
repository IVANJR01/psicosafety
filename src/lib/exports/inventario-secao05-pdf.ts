import type { jsPDF } from "jspdf";
import { NIVEL5_FILL, NIVEL5_TEXTO, type Nivel5 } from "./aep-data";
import {
  CABECALHO_INVENTARIO,
  CABECALHO_SETOR_INVENTARIO,
  MARCA_P_AJUSTADO,
  NOTA_P_PROVISORIO,
  PENDENTE_CAMPO_SIGILO,
  SUBTITULO_INVENTARIO,
  TITULO_VERIFICACAO_SIGILOSA,
  celulaNivel,
  celulaP,
  celulaS,
  type InventarioSecao05,
  type PerigoInventario,
} from "./aep-conteudo";

const ACCENT: [number, number, number] = [37, 99, 235];
const PRIMARY: [number, number, number] = [15, 23, 42];
const NIVEIS: Nivel5[] = ["INTOLERÁVEL", "SUBSTANCIAL", "MODERADO", "TOLERÁVEL", "TRIVIAL"];

type AutoTable = (doc: jsPDF, options: Record<string, unknown>) => void;

function corNivel(raw: unknown): Nivel5 | undefined {
  const t = String(raw ?? "").toUpperCase();
  return NIVEIS.find((k) => t.includes(k));
}

function finalY(doc: jsPDF): number {
  return (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
}

function garantirEspaco(doc: jsPDF, y: number, margem: number, minimo: number): number {
  if (y + minimo <= doc.internal.pageSize.getHeight() - 48) return y;
  doc.addPage("a4", "landscape");
  return margem + 16;
}

function corFundoCelula(fill: unknown): [number, number, number] {
  if (Array.isArray(fill) && fill.length >= 3) {
    return [Number(fill[0]), Number(fill[1]), Number(fill[2])];
  }
  return [255, 255, 255];
}

function linhasPerigo(perigos: PerigoInventario[], pendente: boolean): string[][] {
  if (pendente) return [[PENDENTE_CAMPO_SIGILO, "—", "—", "—", "—", "—", "—"]];
  return perigos.map((p) => [
    p.fonte ? `${p.perigo}\n${p.fonte}` : p.perigo,
    p.agravos,
    p.medidas,
    p.exposicao,
    celulaP(p),
    celulaS(p),
    celulaNivel(p),
  ]);
}

/** Mesma quebra do desenho: o autoTable reserva a altura do título longo (ex.: difícil comunicação). */
function linhasPerigoFonte(doc: jsPDF, bruto: string, maxW: number): { perigo: string[]; fonte: string[] } {
  const quebra = bruto.indexOf("\n");
  const titulo = quebra < 0 ? bruto : bruto.slice(0, quebra);
  const resto = quebra < 0 ? "" : bruto.slice(quebra + 1);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  const perigo = doc.splitTextToSize(titulo, Math.max(24, maxW)) as string[];
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  const fonte = resto ? (doc.splitTextToSize(resto, Math.max(24, maxW)) as string[]) : [];
  return { perigo, fonte };
}

function tabelaRiscos(
  doc: jsPDF,
  autoTable: AutoTable,
  body: string[][],
  startY: number,
  margin: number,
  continuacao?: string,
) {
  const largura = doc.internal.pageSize.getWidth() - margin * 2;
  autoTable(doc, {
    startY,
    head: [[...CABECALHO_INVENTARIO]],
    body,
    showHead: "everyPage",
    headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8, valign: "middle", halign: "center" },
    styles: { fontSize: 8, cellPadding: 4, valign: "top", overflow: "linebreak" },
    columnStyles: {
      0: { cellWidth: largura * 0.27, halign: "left" },
      1: { cellWidth: largura * 0.15, halign: "left" },
      2: { cellWidth: largura * 0.15, halign: "left" },
      3: { cellWidth: largura * 0.12, halign: "left" },
      4: { cellWidth: largura * 0.11, halign: "center", valign: "top" },
      5: { cellWidth: largura * 0.06, halign: "center", valign: "top" },
      6: { cellWidth: largura * 0.14, halign: "center", valign: "top" },
    },
    didParseCell: (h: {
      section: string;
      column: { index: number };
      cell: {
        raw: unknown;
        text?: string[];
        width?: number;
        styles: {
          fillColor?: unknown;
          textColor?: unknown;
          fontStyle?: string;
          fontSize?: number;
          halign?: string;
        };
      };
    }) => {
      if (h.section === "head" && h.column.index < 4) {
        h.cell.styles.halign = "left";
        return;
      }
      if (h.section !== "body") return;
      if (h.column.index === 4 && String(h.cell.raw ?? "").includes(MARCA_P_AJUSTADO)) {
        h.cell.styles.fontSize = 7;
      }
      if (h.column.index === 0 && String(h.cell.raw ?? "").includes("\n")) {
        const w = Number(h.cell.width) || largura * 0.27;
        const maxW = Math.max(24, w - 8);
        const { perigo, fonte } = linhasPerigoFonte(doc, String(h.cell.raw ?? ""), maxW);
        h.cell.text = [...perigo, ...fonte];
        // Altura fica com o texto; a cor some para o didDrawCell não duplicar.
        const fundo = corFundoCelula(h.cell.styles.fillColor);
        h.cell.styles.textColor = fundo;
      }
      if (h.column.index !== 6) return;
      const n5 = corNivel(h.cell.raw);
      if (!n5) return;
      h.cell.styles.fillColor = NIVEL5_FILL[n5];
      h.cell.styles.textColor = NIVEL5_TEXTO[n5];
      h.cell.styles.fontStyle = "bold";
    },
    didDrawCell: (h: {
      section: string;
      column: { index: number };
      cell: {
        raw: unknown;
        x: number;
        y: number;
        width: number;
        height: number;
        padding: (n: string) => number;
        styles: { fillColor?: number[] | string };
      };
    }) => {
      if (h.section !== "body" || h.column.index !== 0) return;
      const bruto = String(h.cell.raw ?? "");
      const quebra = bruto.indexOf("\n");
      if (quebra < 0) return;
      const fundo = corFundoCelula(h.cell.styles.fillColor);
      doc.setFillColor(fundo[0], fundo[1], fundo[2]);
      const pad = 4;
      doc.rect(h.cell.x + 0.4, h.cell.y + 0.4, h.cell.width - 0.8, h.cell.height - 0.8, "F");
      const maxW = Math.max(24, h.cell.width - pad * 2);
      const { perigo, fonte } = linhasPerigoFonte(doc, bruto, maxW);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      let y = h.cell.y + pad + 7;
      doc.text(perigo, h.cell.x + pad, y);
      y += perigo.length * 9;
      if (fonte.length) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(100, 100, 100);
        doc.text(fonte, h.cell.x + pad, y);
      }
    },
    didDrawPage: continuacao
      ? (h: { pageNumber: number }) => {
          if (h.pageNumber < 2) return;
          doc.setFont("helvetica", "italic");
          doc.setFontSize(8);
          doc.setTextColor(90, 90, 90);
          doc.text(`Continuação — ${continuacao}`, margin, margin + 8);
        }
      : undefined,
    rowPageBreak: "avoid",
    margin: { left: margin, right: margin, top: margin + 22, bottom: 36 },
  });
}

/** Desenha a seção 05 em blocos por setor. Devolve o Y final. */
export function desenharInventarioSecao05(
  doc: jsPDF,
  autoTable: AutoTable,
  inventario: InventarioSecao05,
  startY: number,
  margin: number,
): number {
  let y = startY;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(90, 90, 90);
  doc.text(SUBTITULO_INVENTARIO, margin, y);
  y += 11;
  const nota = doc.splitTextToSize(
    NOTA_P_PROVISORIO,
    doc.internal.pageSize.getWidth() - margin * 2,
  ) as string[];
  doc.setFontSize(7.5);
  doc.text(nota, margin, y);
  y += nota.length * 10 + 4;

  const largura = doc.internal.pageSize.getWidth() - margin * 2;
  for (const setor of inventario.setores) {
    // Cabeçalho do GES + thead + ao menos uma linha de risco na mesma página.
    y = garantirEspaco(doc, y, margin, 128);
    autoTable(doc, {
      startY: y,
      head: [[...CABECALHO_SETOR_INVENTARIO]],
      body: [[setor.setor, setor.expostos, setor.processo]],
      showHead: "everyPage",
      headStyles: { fillColor: PRIMARY, textColor: 255, fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 4, valign: "middle", overflow: "linebreak" },
      columnStyles: {
        0: { cellWidth: largura * 0.34, fontStyle: "bold" },
        1: { cellWidth: largura * 0.14 },
        2: { cellWidth: largura * 0.52 },
      },
      rowPageBreak: "avoid",
      margin: { left: margin, right: margin, top: margin + 22, bottom: 36 },
    });
    tabelaRiscos(
      doc,
      autoTable,
      linhasPerigo(setor.perigos, setor.pendente),
      finalY(doc),
      margin,
      setor.setor,
    );
    y = finalY(doc) + 10;
  }

  if (inventario.relatos.length) {
    y = garantirEspaco(doc, y, margin, 64);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.text(TITULO_VERIFICACAO_SIGILOSA, margin, y);
    y += 8;
    tabelaRiscos(doc, autoTable, linhasPerigo(inventario.relatos, false), y, margin);
    y = finalY(doc) + 8;
  }
  return y;
}
