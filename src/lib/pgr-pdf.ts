import { carregarJsPdf } from "@/lib/pdf-loader";
import type { Empresa, Resposta } from "./storage";
import type { Dimension } from "./copsoq";
import {
  exigirVersaoUnica,
  mensagemVersaoUnica,
  textoContagemRelatorio,
  type ContagemVersoes,
} from "./versoes-respostas";
import { aggregateDimensions, aggregateBySetor, riscoDaDimensao } from "./empresa-stats";
import { gesAvaliacaoQualitativa } from "./exports/aep-data";
import { rotuloSemClassificacao } from "./risco-matriz";

const hexParaRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

const RISCO_COLOR: Record<string, [number, number, number]> = {
  TRIVIAL: [134, 239, 172],
  TOLERÁVEL: [34, 197, 94],
  MODERADO: [234, 179, 8],
  SUBSTANCIAL: [249, 115, 22],
  INTOLERÁVEL: [220, 38, 38],
};

/**
 * `respostas` precisam ser todas de UMA versão do questionário, e `dimensoes`
 * é a estrutura dessa versão. O PDF recusa recorte com versão mista ou sem
 * versão: pontuá-lo exigiria presumir a que pergunta cada código se referia.
 */
export async function gerarPgrPdf(
  empresa: Empresa,
  respostas: Resposta[],
  dimensoes: Dimension[],
  nomeVersao: string,
  /** Contagem do recorte, para informar as respostas não pontuadas. */
  contagem?: ContagemVersoes,
) {
  const recorte = exigirVersaoUnica(respostas);
  if (!recorte.ok) throw new Error(mensagemVersaoUnica(recorte));
  if (dimensoes.length === 0) throw new Error("Estrutura da versão do questionário não carregada.");
  const { jsPDF, autoTable } = await carregarJsPdf();
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  // Datas do relatório vêm da coleta (primeira e última resposta), não do dia
  // da exportação: exportar o mesmo PGR duas vezes dá o mesmo documento.
  const tempos = respostas
    .map((r) => new Date(r.criadoEm).getTime())
    .filter((t) => Number.isFinite(t));
  const fmt = (t: number) => new Date(t).toLocaleDateString("pt-BR");
  const coletaIni = tempos.length ? fmt(Math.min(...tempos)) : null;
  const coletaFim = tempos.length ? fmt(Math.max(...tempos)) : null;
  const periodoColeta =
    coletaIni && coletaFim
      ? coletaIni === coletaFim
        ? coletaIni
        : `${coletaIni} a ${coletaFim}`
      : "Não informado";

  // CAPA
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 60, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10);
  doc.text("PROGRAMA DE GERENCIAMENTO DE RISCOS — NR-01", 15, 20);
  doc.setFontSize(22);
  doc.setFont("helvetica", "bold");
  doc.text("Inventário de Riscos Psicossociais", 15, 35);
  doc.setFontSize(11);
  doc.setFont("helvetica", "normal");
  doc.text("Conforme Portaria MTE nº 1.419/2024 e NR-17", 15, 45);

  const setoresAll = aggregateBySetor(respostas, dimensoes);
  const setoresSigilosos = setoresAll.filter((s) => gesAvaliacaoQualitativa(s.n));
  const setoresVisiveis = setoresAll.filter((s) => !gesAvaliacaoQualitativa(s.n));
  const ocultarTotalCapa = setoresSigilosos.length > 0 && setoresVisiveis.length > 0;

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(13);
  doc.setFont("helvetica", "bold");
  doc.text(empresa.nome, 15, 78);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Código da empresa: ${empresa.codigo}`, 15, 85);
  doc.text(`Período da coleta: ${periodoColeta}`, 15, 91);
  doc.text(
    `Total de respondentes: ${ocultarTotalCapa ? "Omitido por sigilo (setores < 3 respostas)" : respostas.length}`,
    15,
    97,
  );
  doc.text(`Versão do questionário: ${nomeVersao}`, 15, 103);
  // As quatro contagens (existentes, com versão, sem versão e utilizadas)
  // aparecem sempre, também com uma versão só: respostas históricas e de
  // outras versões ficam fora da pontuação, e a capa diz quantas.
  let yMetod = 110;
  if (contagem) {
    doc.setFontSize(8.5);
    const txtContagem = ocultarTotalCapa
      ? "Respostas: Recorte restrito à versão vigente (contagens totais suprimidas para impedir reconstrução de setores com < 3 respostas)."
      : `Respostas: ${textoContagemRelatorio(contagem)}`;
    const nota = doc.splitTextToSize(txtContagem, pageW - 30);
    doc.text(nota, 15, 109);
    yMetod = 109 + nota.length * 4 + 3;
    doc.setFontSize(10);
  }

  doc.setFillColor(241, 245, 249);
  doc.rect(15, yMetod, pageW - 30, 40, "F");
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text("Metodologia", 20, yMetod + 8);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const metod = doc.splitTextToSize(
    "Avaliação com questionário psicossocial próprio, estruturado sobre os domínios do COPSOQ III (Copenhagen Psychosocial Questionnaire) — não é a versão validada do instrumento —, com classificação de risco pela matriz Probabilidade × Severidade da NR-01 (item 1.5.4). A probabilidade é derivada da frequência observada (0–100%) e a severidade é a gravidade intrínseca do agravo à saúde por dimensão psicossocial.",
    pageW - 40,
  );
  doc.text(metod, 20, yMetod + 14);

  // RESUMO POR DIMENSÃO
  doc.addPage();
  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text("1. Resumo por Dimensão Psicossocial", 15, 20);

  const aggs = aggregateDimensions(respostas, dimensoes);
  autoTable(doc, {
    startY: 26,
    // Saiu a coluna "Severidade" (faixa do percentual: Baixo/Moderado/Alto/
    // Crítico). Ela ficava ao lado de "Sev." (severidade da matriz) com outro
    // significado; o relatório usa uma escala só, a P×S.
    head: [["Dimensão", "Score", "Prob.", "Sev.", "Risco (PxS)", "Classificação"]],
    body: aggs.map((a) => [
      a.dim.title,
      a.n > 0 ? `${a.score}%` : "—",
      a.n > 0 && a.sev !== null ? String(a.prob) : "—",
      a.sev === null ? "—" : String(a.sev),
      a.n > 0 && a.sev !== null ? String(a.risco.nivel) : "—",
      a.n === 0 ? "Sem dados" : a.sev === null ? rotuloSemClassificacao(a.dim) : a.risco.label,
    ]),
    headStyles: { fillColor: [15, 23, 42], textColor: 255 },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === 5) {
        const c = RISCO_COLOR[String(data.cell.raw)];
        if (c) {
          data.cell.styles.fillColor = c;
          data.cell.styles.textColor = 255;
          data.cell.styles.fontStyle = "bold";
        }
      }
    },
  });

  // POR SETOR (omite setores com < 3 respostas para preservar sigilo individual)
  if (setoresAll.length) {
    doc.addPage();
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text("2. Heatmap por GES / Setores", 15, 20);

    let ySecaoSetor = 26;
    if (setoresVisiveis.length > 0) {
      const dimTitles = aggs.map((a) => a.dim.title);
      autoTable(doc, {
        startY: ySecaoSetor,
        head: [["Setor", "n", ...dimTitles]],
        body: setoresVisiveis.map((s) => [
          s.setor,
          String(s.n),
          ...s.porDim.map((d) => (d.n > 0 ? `${d.score}%` : "—")),
        ]),
        headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 7 },
        bodyStyles: { fontSize: 8 },
        columnStyles: { 0: { cellWidth: 35, fontStyle: "bold" } },
        didParseCell: (data) => {
          if (data.section === "body" && data.column.index >= 2) {
            const v = parseInt(String(data.cell.raw).replace("%", ""), 10);
            const dim = aggs[data.column.index - 2]?.dim;
            if (!Number.isNaN(v) && dim) {
              // Mesma classificação P×S da tabela 1 e do plano de ação.
              const r = riscoDaDimensao(dim, v);
              data.cell.styles.fillColor = hexParaRgb(r.color);
              data.cell.styles.textColor = hexParaRgb(r.texto);
              data.cell.styles.fontStyle = "bold";
              data.cell.styles.halign = "center";
            }
          }
        },
      });
      const yLeg = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
      doc.setFontSize(8);
      doc.setFont("helvetica", "normal");
      doc.text(
        "Cores: classificação P×S (probabilidade pelo percentual × severidade da dimensão), a mesma da tabela 1.",
        15,
        yLeg,
      );
      ySecaoSetor = yLeg + 7;
    }

    if (setoresSigilosos.length > 0) {
      doc.setFontSize(8.5);
      doc.setFont("helvetica", "bold");
      doc.text("Setores / GES em avaliação qualitativa (< 3 respostas — sigilo)", 15, ySecaoSetor);
      doc.setFont("helvetica", "normal");
      const notaSigilo = doc.splitTextToSize(
        `Os setores ${setoresSigilosos.map((s) => s.setor).join(", ")} possuem menos de 3 respostas válidas no recorte. Seus resultados quantitativos e contagens individuais foram suprimidos para impedir identificação dos participantes e devem ser avaliados qualitativamente em campo (observação da atividade e escuta protegida).`,
        pageW - 30,
      );
      doc.text(notaSigilo, 15, ySecaoSetor + 5);
    }
  }

  // PLANO DE AÇÃO
  doc.addPage();
  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text("3. Plano de Ação (recomendado)", 15, 20);

  const acoes: string[][] = [];
  aggs.forEach((a) => {
    // Plano só para perigos enquadrados: Saúde e bem-estar (descritivo) e
    // domínio não mapeado não geram linha.
    if (a.n === 0 || a.sev === null) return;
    let prazo = "Monitorar (até 1 ano)";
    if (a.risco.label === "INTOLERÁVEL") prazo = "Ação imediata (até 30 dias)";
    else if (a.risco.label === "SUBSTANCIAL") prazo = "Plano em até 90 dias";
    else if (a.risco.label === "MODERADO") prazo = "Plano em até 180 dias";
    acoes.push([a.dim.title, a.risco.label, prazo, "RH / SESMT"]);
  });

  autoTable(doc, {
    startY: 26,
    head: [["Dimensão", "Classificação", "Prazo", "Responsável"]],
    body: acoes,
    headStyles: { fillColor: [15, 23, 42], textColor: 255 },
  });

  // Rodapé em todas as páginas
  const total = (doc as any).internal.pages.length - 1;
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(
      `${empresa.nome} — PGR Riscos Psicossociais — coleta ${periodoColeta}`,
      15,
      doc.internal.pageSize.getHeight() - 8,
    );
    doc.text(`Página ${i} de ${total}`, pageW - 15, doc.internal.pageSize.getHeight() - 8, {
      align: "right",
    });
  }

  doc.save(
    `PGR-Psicossocial-${empresa.codigo}${coletaFim ? `-coleta-ate-${coletaFim.replaceAll("/", "-")}` : ""}.pdf`,
  );
}
