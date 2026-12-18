import { LIKERT_FREQ, LIKERT_GRAU } from "@/lib/copsoq";
import { carregarJsPdf } from "@/lib/pdf-loader";

import { agruparDimsPorVersao } from "@/lib/questionario-versoes";

export type DimensaoExport = {
  id: string;
  slug: string;
  titulo: string;
  descricao?: string | null;
  ordem: number;
  ativo: boolean;
  versao_id?: string | null;
};

export type PerguntaExport = {
  id: string;
  dimensao_id: string;
  codigo: string;
  texto: string;
  escala: "freq" | "grau" | "custom";
  reverse: boolean;
  ordem: number;
  ativo: boolean;
};

export type OpcaoExport = {
  pergunta_id: string;
  valor: number;
  rotulo: string;
  ordem: number;
};

export type VersaoExport = {
  id: string;
  codigo: string;
  nome: string;
  vigente: boolean;
};

export type LinhaExportacaoPergunta = {
  versao: string;
  /** A versão é a que o link público entrega. */
  emUso: boolean;
  dimensaoOrdem: number;
  dimensao: string;
  slug: string;
  dimensaoAtiva: boolean;
  ordem: number;
  codigo: string;
  texto: string;
  escalaTipo: string;
  opcoesTexto: string;
  invertida: boolean;
  ativa: boolean;
};

const ESCALA_LABEL: Record<PerguntaExport["escala"], string> = {
  freq: "Frequência",
  grau: "Grau / Intensidade",
  custom: "Personalizada",
};

function formatarOpcoes(escala: PerguntaExport["escala"], customOpcs: OpcaoExport[]): string {
  if (escala === "freq") {
    return LIKERT_FREQ.map((o) => `${o.value}=${o.label}`).join(" | ");
  }
  if (escala === "grau") {
    return LIKERT_GRAU.map((o) => `${o.value}=${o.label}`).join(" | ");
  }
  const ord = [...customOpcs].sort((a, b) => a.ordem - b.ordem);
  return ord.length > 0 ? ord.map((o) => `${o.valor}=${o.rotulo}`).join(" | ") : "—";
}

export function montarLinhasQuestionario(
  dims: DimensaoExport[],
  pergs: PerguntaExport[],
  opcs: OpcaoExport[],
  versoes: VersaoExport[] = [],
): LinhaExportacaoPergunta[] {
  const versaoMap = new Map(versoes.map((v) => [v.id, v]));
  const opcsPorPerg = new Map<string, OpcaoExport[]>();
  opcs.forEach((o) => {
    const arr = opcsPorPerg.get(o.pergunta_id) ?? [];
    arr.push(o);
    opcsPorPerg.set(o.pergunta_id, arr);
  });

  // Versão em uso primeiro; as antigas depois, sem intercalar.
  const grupos = agruparDimsPorVersao(dims, versoes);
  const linhas: LinhaExportacaoPergunta[] = [];

  grupos.forEach(({ dims: dimsGrupo, emUso }) =>
    dimsGrupo.forEach((d) => {
      const v = d.versao_id ? versaoMap.get(d.versao_id) : undefined;
      const versaoLabel = v
        ? `${v.codigo}${v.vigente ? " (vigente)" : ""}`
        : d.versao_id
          ? d.versao_id
          : "Sem versão";
      const pergsDim = pergs
        .filter((p) => p.dimensao_id === d.id)
        .sort((a, b) => a.ordem - b.ordem);

      pergsDim.forEach((p) => {
        linhas.push({
          versao: versaoLabel,
          emUso,
          dimensaoOrdem: d.ordem,
          dimensao: d.titulo,
          slug: d.slug,
          dimensaoAtiva: d.ativo,
          ordem: p.ordem,
          codigo: p.codigo,
          texto: p.texto,
          escalaTipo: ESCALA_LABEL[p.escala] ?? p.escala,
          opcoesTexto: formatarOpcoes(p.escala, opcsPorPerg.get(p.id) ?? []),
          invertida: p.reverse,
          ativa: p.ativo,
        });
      });
    }),
  );

  return linhas;
}

/** A pergunta aparece hoje para quem abre o link. */
export function noLink(l: Pick<LinhaExportacaoPergunta, "emUso" | "ativa" | "dimensaoAtiva">) {
  return l.emUso && l.ativa && l.dimensaoAtiva;
}

/** "No link: PSICOSAFETY-2026-01 (23 perguntas). Fora do link: interno-v1 (32)." */
export function resumoVersoes(linhas: LinhaExportacaoPergunta[]): string {
  const emLink = linhas.filter(noLink);
  const versaoEmUso = linhas.find((l) => l.emUso)?.versao.replace(" (vigente)", "");
  const fora = new Map<string, number>();
  for (const l of linhas.filter((x) => !x.emUso)) fora.set(l.versao, (fora.get(l.versao) ?? 0) + 1);
  const foraTxt = [...fora].map(([v, n]) => `${v} (${n})`).join(", ");
  return (
    `No link: ${versaoEmUso ?? "nenhuma versão vigente"} (${emLink.length} perguntas).` +
    (foraTxt ? ` Fora do link, guardadas para ler respostas antigas: ${foraTxt}.` : "")
  );
}

function escapeCsvCell(value: string): string {
  const s = String(value ?? "");
  if (/[;"\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function gerarCsvQuestionario(linhas: LinhaExportacaoPergunta[]): string {
  const cabecalho = [
    "Versão",
    "Ordem Dimensão",
    "Dimensão",
    "Slug",
    "Dimensão Ativa",
    "Ordem Pergunta",
    "Código",
    "Texto da Pergunta",
    "Escala",
    "Opções / Valores",
    "Invertida (alto = bom)",
    "Pergunta Ativa",
    "Aparece no link",
  ];
  const corpo = linhas.map((l) =>
    [
      l.versao,
      String(l.dimensaoOrdem),
      l.dimensao,
      l.slug,
      l.dimensaoAtiva ? "Sim" : "Não",
      String(l.ordem),
      l.codigo,
      l.texto,
      l.escalaTipo,
      l.opcoesTexto,
      l.invertida ? "Sim" : "Não",
      l.ativa ? "Sim" : "Não",
      noLink(l) ? "Sim" : "Não",
    ]
      .map(escapeCsvCell)
      .join(";"),
  );
  return "\uFEFF" + [cabecalho.map(escapeCsvCell).join(";"), ...corpo].join("\r\n") + "\r\n";
}

export function baixarCsvQuestionario(
  dims: DimensaoExport[],
  pergs: PerguntaExport[],
  opcs: OpcaoExport[],
  versoes: VersaoExport[] = [],
  fileName = "questionario-perguntas.csv",
): void {
  const linhas = montarLinhasQuestionario(dims, pergs, opcs, versoes);
  const csv = gerarCsvQuestionario(linhas);
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export async function gerarPdfQuestionario(
  dims: DimensaoExport[],
  pergs: PerguntaExport[],
  opcs: OpcaoExport[],
  versoes: VersaoExport[] = [],
  fileName = "questionario-perguntas.pdf",
): Promise<void> {
  const linhas = montarLinhasQuestionario(dims, pergs, opcs, versoes);
  const { jsPDF, autoTable } = await carregarJsPdf();
  const doc = new jsPDF({ unit: "pt", format: "a4", orientation: "landscape" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 36;

  doc.setFillColor(27, 73, 101);
  doc.rect(margin, 28, pageW - margin * 2, 46, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("PSICOSAFETY — BANCO DE PERGUNTAS DO QUESTIONÁRIO", margin + 14, 48);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text(resumoVersoes(linhas), margin + 14, 63);

  autoTable(doc, {
    startY: 86,
    head: [
      [
        "Versão",
        "Dimensão",
        "Cód.",
        "Texto da Pergunta",
        "Escala e Opções",
        "Invertida",
        "No link",
      ],
    ],
    body: linhas.map((l) => [
      l.versao,
      `${l.dimensaoOrdem}. ${l.dimensao}`,
      l.codigo,
      l.texto,
      `${l.escalaTipo}\n${l.opcoesTexto}`,
      l.invertida ? "Sim" : "Não",
      noLink(l) ? "Sim" : "Não",
    ]),
    headStyles: {
      fillColor: [37, 99, 235],
      textColor: 255,
      fontSize: 8,
      halign: "center",
      valign: "middle",
    },
    styles: {
      fontSize: 7.5,
      cellPadding: 3.5,
      valign: "top",
      overflow: "linebreak",
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 68 },
      1: { cellWidth: 112, fontStyle: "bold" },
      2: { cellWidth: 38, halign: "center", fontStyle: "bold" },
      3: { cellWidth: 230 },
      4: { cellWidth: 230 },
      5: { cellWidth: 46, halign: "center" },
      6: { cellWidth: 46, halign: "center" },
    },
    margin: { left: margin, right: margin, bottom: 32 },
  });

  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(110, 110, 110);
    doc.text("PSICOSAFETY • Exportação técnica do questionário", margin, pageH - 16);
    doc.text(`Página ${i} de ${totalPages}`, pageW - margin, pageH - 16, { align: "right" });
  }

  doc.save(fileName);
}
