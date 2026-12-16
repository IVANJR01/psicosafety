import { carregarJsPdf } from "@/lib/pdf-loader";
import type { Empresa, Resposta } from "./storage";
import type { Dimension } from "./copsoq";
import {
  exigirVersaoUnica,
  mensagemVersaoUnica,
  textoContagemRelatorio,
  type ContagemVersoes,
} from "./versoes-respostas";
import {
  aggregateDimensions,
  aggregateBySetor,
  criticidadeFromScorePct,
  NOTA_TRIAGEM_PRELIMINAR,
  type SetorRow,
} from "./empresa-stats";
import type { DimAggResumo, ResumoGerencialEmpresa } from "./empresa-resumo-server";
import { gesAvaliacaoQualitativa } from "./exports/aep-data";
import {
  classifyRisco,
  dominioDescritivo,
  motivoSemClassificacao,
  rotuloSemClassificacao,
} from "./risco-matriz";
import type { RegistroAvaliacaoOcupacional } from "./avaliacao-ocupacional-server";

const hexParaRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

type PgrRenderInput = {
  empresa: { codigo: string; nome: string };
  periodoColeta: string;
  coletaFim: string | null;
  totalRespondentes: number | null;
  ocultarTotalCapa: boolean;
  nomeVersao: string;
  contagem?: ContagemVersoes | null;
  aggs: DimAggResumo[];
  setoresVisiveis: SetorRow[];
  temSetorSigilo: boolean;
  avaliacoesCampo?: RegistroAvaliacaoOcupacional[];
};

async function renderPgrPdfDocument(input: PgrRenderInput) {
  const {
    empresa,
    periodoColeta,
    coletaFim,
    totalRespondentes,
    ocultarTotalCapa,
    nomeVersao,
    contagem,
    aggs,
    setoresVisiveis,
    temSetorSigilo,
    avaliacoesCampo,
  } = input;

  if (aggs.length === 0) {
    throw new Error("Estrutura da versão do questionário não carregada.");
  }

  const { jsPDF, autoTable } = await carregarJsPdf();
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();

  // CAPA
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 60, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10);
  doc.text("PROGRAMA DE GERENCIAMENTO DE RISCOS — NR-01", 15, 20);
  doc.setFontSize(22);
  doc.setFont("helvetica", "bold");
  doc.text("Subsídios Preliminares ao PGR — Riscos Psicossociais", 15, 35);
  doc.setFontSize(11);
  doc.setFont("helvetica", "normal");
  doc.text("Conforme Portaria MTE nº 1.419/2024 e NR-17", 15, 45);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(13);
  doc.setFont("helvetica", "bold");
  doc.text(empresa.nome, 15, 78);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Código da empresa: ${empresa.codigo}`, 15, 85);
  doc.text(`Período da coleta: ${periodoColeta}`, 15, 91);
  doc.text(
    `Total de respondentes: ${
      ocultarTotalCapa || totalRespondentes === null
        ? "Omitido por sigilo (setores < 3 respostas)"
        : totalRespondentes
    }`,
    15,
    97,
  );
  doc.text(`Versão do questionário: ${nomeVersao}`, 15, 103);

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
    "Avaliação preliminar por questionário psicossocial próprio, estruturado sobre os domínios do COPSOQ III (triagem de criticidade: 0–49% BAIXO · 50–79% MÉDIO · 80–100% ALTO). A probabilidade ocupacional (P), a severidade confirmada (S) e a classificação P×S da NR-01 (item 1.5.4) dependem de verificação em campo das exigências reais da atividade, controles existentes e confirmação dos perigos.",
    pageW - 40,
  );
  doc.text(metod, 20, yMetod + 14);

  // RESUMO POR DIMENSÃO (triagem preliminar — sem P×S definitivo)
  doc.addPage();
  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text("1. Resumo por Domínio Psicossocial (Triagem)", 15, 20);

  autoTable(doc, {
    startY: 26,
    head: [
      ["Domínio do instrumento", "Criticidade", "Triagem Psicos.", "P / S Ocupacional", "Classificação P×S"],
    ],
    body: aggs.map((a) => {
      const ehDescritivo = dominioDescritivo(a.dimId);
      const triagemTxt =
        a.n === 0
          ? "Sem dados"
          : ehDescritivo
            ? `${a.criticidade.label} (descritivo)`
            : a.criticidade.label;
      const psTxt =
        a.n === 0
          ? "—"
          : a.sevReferencia === null
            ? a.semClassificacaoRotulo
            : `P e S a definir em campo (ref. met.: S${a.sevReferencia} — não atribuído)`;
      const classifTxt =
        a.n === 0
          ? "Sem dados"
          : a.sevReferencia === null
            ? a.semClassificacaoRotulo
            : "Pendente de avaliação em campo";
      return [a.dimTitle, a.n > 0 ? `${a.score}%` : "—", triagemTxt, psTxt, classifTxt];
    }),
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8 },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === 2) {
        const agg = aggs[data.row.index];
        if (agg && agg.n > 0) {
          data.cell.styles.fillColor = hexParaRgb(agg.criticidade.color);
          data.cell.styles.textColor = hexParaRgb(agg.criticidade.texto);
          data.cell.styles.fontStyle = "bold";
          data.cell.styles.halign = "center";
        }
      }
    },
  });
  const yNotaTabela1 = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  doc.text(
    doc.splitTextToSize(
      `${NOTA_TRIAGEM_PRELIMINAR} As referências metodológicas de severidade (ex.: ref. met.: S4) ilustram apenas o parâmetro teórico do catálogo e não constituem severidade atribuída à empresa antes da confirmação do perigo em campo.`,
      pageW - 30,
    ),
    15,
    yNotaTabela1,
  );

  // POR SETOR (omite setores com < 3 respostas e seus nomes no documento gerencial)
  if (setoresVisiveis.length > 0 || temSetorSigilo) {
    doc.addPage();
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text("2. Heatmap por GES / Setores (Triagem)", 15, 20);

    let ySecaoSetor = 26;
    if (setoresVisiveis.length > 0) {
      const dimTitles = aggs.map((a) => a.dimTitle);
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
            if (!Number.isNaN(v)) {
              const c = criticidadeFromScorePct(v);
              data.cell.styles.fillColor = hexParaRgb(c.color);
              data.cell.styles.textColor = hexParaRgb(c.texto);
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
        "Cores: faixas preliminares de criticidade do questionário (0–49% BAIXO · 50–79% MÉDIO · 80–100% ALTO). P×S pendente em campo.",
        15,
        yLeg,
      );
      ySecaoSetor = yLeg + 7;
    }

    if (temSetorSigilo) {
      doc.setFontSize(8.5);
      doc.setFont("helvetica", "bold");
      doc.text("Setores / GES protegidos por sigilo (< 3 respostas)", 15, ySecaoSetor);
      doc.setFont("helvetica", "normal");
      const notaSigilo = doc.splitTextToSize(
        "Existem setores/GES com menos de 3 respostas válidas no recorte. Seus nomes, quantidades e resultados quantitativos foram omitidos neste documento gerencial para preservar o sigilo individual; o encaminhamento técnico para avaliação qualitativa em campo (observação da atividade e escuta protegida) deve ser conduzido pelo responsável de SST.",
        pageW - 30,
      );
      doc.text(notaSigilo, 15, ySecaoSetor + 5);
    }
  }

  // RECOMENDAÇÕES PRELIMINARES (sem prazos automáticos de 30/90/180 dias ou 1 ano)
  doc.addPage();
  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text("3. Recomendações Preliminares para Verificação em Campo", 15, 20);
  doc.setFontSize(8.5);
  doc.setFont("helvetica", "normal");
  const notaPlano = doc.splitTextToSize(
    "As recomendações abaixo orientam a verificação em campo e não substituem o Plano de Ação formal do PGR (NR-01 item 1.5.5.2). Prazos definitivos, responsáveis e medidas preventivas devem ser estabelecidos somente após avaliação ocupacional de probabilidade, severidade e controles existentes.",
    pageW - 30,
  );
  doc.text(notaPlano, 15, 26);

  const acoes: string[][] = [];
  aggs.forEach((a) => {
    if (a.n === 0 || a.sevReferencia === null) return;
    acoes.push([
      a.dimTitle,
      `${a.score}% — ${a.criticidade.label}`,
      "Avaliar exigências reais da atividade, controles existentes e escuta protegida para confirmar P e S em campo.",
      "Definir no PGR após avaliação em campo (RH / SESMT)",
    ]);
  });

  autoTable(doc, {
    startY: 26 + notaPlano.length * 4 + 4,
    head: [
      [
        "Domínio / Fator a verificar",
        "Indício do questionário",
        "Verificação recomendada em campo",
        "Prazo e Responsável",
      ],
    ],
    body: acoes,
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8 },
  });

  // Rodapé em todas as páginas
  if (avaliacoesCampo && avaliacoesCampo.length > 0) {
    doc.addPage();
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text("Avaliação Ocupacional Confirmada em Campo (Matriz P×S)", 15, 20);
    autoTable(doc, {
      startY: 26,
      head: [["Setor", "Perigo", "P", "S", "P×S", "Classificação", "Medidas"]],
      body: avaliacoesCampo.map((av) => {
        const r = classifyRisco(av.prob, av.sev);
        const medidasResumo =
          av.medidasRecomendadas && av.medidasRecomendadas.length > 0
            ? av.medidasRecomendadas.join("; ")
            : av.decisaoTecnica || av.controlesExistentes || "—";
        const detalhe = [
          medidasResumo,
          av.evidencias?.length ? `Evid.: ${av.evidencias.join(", ")}` : "",
          av.justificativa ? `Justif.: ${av.justificativa.slice(0, 120)}` : "",
        ]
          .filter(Boolean)
          .join(" · ");
        return [
          av.setorNome || av.ges,
          av.perigo,
          `P${av.prob}`,
          `S${av.sev}`,
          String(av.prob * av.sev),
          r.label,
          detalhe,
        ];
      }),
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 7.5 },
      bodyStyles: { fontSize: 7.5 },
      columnStyles: {
        2: { halign: "center" },
        3: { halign: "center" },
        4: { halign: "center", fontStyle: "bold" },
        5: { halign: "center", fontStyle: "bold" },
      },
    });
  }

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

/**
 * Gera o PDF de subsídios ao PGR diretamente do resumo agregado do servidor
 * (`ResumoGerencialEmpresa`), sem expor registros individuais ao navegador.
 */
export async function gerarPgrPdfGerencial(resumo: ResumoGerencialEmpresa) {
  if (!resumo.versaoId || resumo.aggGeral.length === 0) {
    throw new Error("Não há respostas com versão identificada para gerar o relatório.");
  }
  const ini = resumo.periodoColeta.inicio;
  const fim = resumo.periodoColeta.fim;
  const periodoColeta =
    ini && fim ? (ini === fim ? ini : `${ini} a ${fim}`) : "Não informado";

  await renderPgrPdfDocument({
    empresa: resumo.empresa,
    periodoColeta,
    coletaFim: fim ?? null,
    totalRespondentes: resumo.totalRespondentes,
    ocultarTotalCapa: resumo.ocultarTotalRespondentes,
    nomeVersao: resumo.versaoNome,
    contagem: resumo.contagem,
    aggs: resumo.aggGeral,
    setoresVisiveis: resumo.setoresColetivos,
    temSetorSigilo: resumo.temSetorSigilo,
  });
}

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
  opts?: { perfilTecnico?: boolean; avaliacoesCampo?: RegistroAvaliacaoOcupacional[] },
) {
  const recorte = exigirVersaoUnica(respostas);
  if (!recorte.ok) throw new Error(mensagemVersaoUnica(recorte));
  if (dimensoes.length === 0) throw new Error("Estrutura da versão do questionário não carregada.");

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

  const setoresAll = aggregateBySetor(respostas, dimensoes);
  const perfilTecnico = Boolean(opts?.perfilTecnico);
  const setoresSigilosos = setoresAll.filter((s) => gesAvaliacaoQualitativa(s.n));
  const setoresVisiveis = perfilTecnico
    ? setoresAll
    : setoresAll.filter((s) => !gesAvaliacaoQualitativa(s.n));
  const ocultarTotalCapa = !perfilTecnico && setoresSigilosos.length > 0 && setoresVisiveis.length > 0;
  const temSetorSigilo = !perfilTecnico && setoresSigilosos.length > 0;
  const setoresVisiveisSet = new Set(setoresVisiveis.map((s) => s.setor));
  const respostasPublicaveis = temSetorSigilo
    ? respostas.filter((r) => setoresVisiveisSet.has(r.setor || "(sem setor)"))
    : respostas;
  const rawAggs = aggregateDimensions(respostasPublicaveis, dimensoes);

  await renderPgrPdfDocument({
    empresa,
    periodoColeta,
    coletaFim,
    totalRespondentes: temSetorSigilo ? null : respostas.length,
    ocultarTotalCapa,
    nomeVersao,
    contagem: temSetorSigilo ? null : contagem,
    aggs: rawAggs.map((a) => ({
      dimId: a.dim.id,
      dimTitle: a.dim.title,
      dimDescription: a.dim.description,
      score: a.score,
      n: a.n,
      criticidade: a.criticidade,
      probPreliminar: a.probPreliminar,
      sevReferencia: a.sevReferencia,
      classificacaoOcupacionalConfirmada: false,
      semClassificacaoMotivo: motivoSemClassificacao(a.dim),
      semClassificacaoRotulo: rotuloSemClassificacao(a.dim),
    })),
    setoresVisiveis,
    temSetorSigilo,
    avaliacoesCampo: opts?.avaliacoesCampo,
  });
}
