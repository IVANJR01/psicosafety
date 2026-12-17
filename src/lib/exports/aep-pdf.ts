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
import { DIMENSIONS } from "@/lib/copsoq";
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
  ITENS_INTERFACE_SOBRECARGA,
  MTE_MAPA,
  assertAgrupamentoGesAplicado,
  gesAvaliacaoQualitativa,
  suprimirSubgruposFuncoes,
  notaAmostraReduzida,
  rotuloProbabilidade,
  classificacaoProvisoria,
  conteudoMinimoInventario,
  dominiosDoInstrumentoPorFator,
  NAO_CONTEMPLADO,
  textoClassificacaoProvisoria,
  NOTA_SEPARACAO_P_S,
  NOTA_DORT,
} from "./aep-data";
import { ESCALA_SEVERIDADE, faixasProbabilidade } from "@/lib/risco-matriz";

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
    // Página de cada seção (para o sumário) e posição das linhas do sumário.
    const paginaDaSecao: Record<number, number> = {};
    const linhasSumarioY: number[] = [];
    let paginaSumario = 0;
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
      paginaDaSecao[secCount] = doc.getNumberOfPages();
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

      // Período da coleta e versão do questionário: identificam QUAL avaliação
      // é esta (sem data de emissão, que mudaria a cada exportação).
      const per =
        data.periodo.inicio || data.periodo.fim
          ? { inicio: data.periodo.inicio, fim: data.periodo.fim }
          : data.coleta;
      const perTxt =
        per.inicio || per.fim
          ? per.inicio === per.fim
            ? (per.inicio ?? "")
            : `${per.inicio ?? "—"} a ${per.fim ?? "—"}`
          : "";
      doc.setFontSize(10);
      rgb([70, 70, 70]);
      let yCapa = 470;
      if (perTxt) {
        doc.text(`Coleta das respostas: ${perTxt}`, centro, yCapa, { align: "center" });
        yCapa += 15;
      }
      if (data.versaoQuestionario?.nome) {
        doc.text(`Questionário: ${data.versaoQuestionario.nome}`, centro, yCapa, {
          align: "center",
        });
      }

      // Sem bloco de identificação no pé. CNPJ, responsável técnico, formação,
      // registro, cargo e as datas são a seção 01 (Dados da Empresa), na página
      // seguinte; a base normativa está no rodapé de toda página e no Anexo III.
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

    // ============== 01. DADOS DA EMPRESA ==============
    doc.addPage();
    y = margin + 10;
    fillRgb(PRIMARY);
    doc.roundedRect(margin, y, pageW - margin * 2, 56, 8, 8, "F");
    rgb([255, 255, 255]);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("RELATÓRIO TÉCNICO AEP — RISCOS PSICOSSOCIAIS", margin + 16, y + 22);
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    rgb([191, 219, 254]);
    doc.text(
      "Avaliação Ergonômica Preliminar  •  Conforme NR-01, NR-17 e Guia MTE",
      margin + 16,
      y + 40,
    );
    y += 70;

    sectionTitle("Dados da Empresa");
    const e = data.empresa;
    const setoresLista =
      data.setores.length > 0 ? data.setores.map((s) => s.label).join(", ") : "—";
    // DUAS datas distintas, e elas quase nunca coincidem:
    //
    //   coleta  — quando os trabalhadores responderam (fato, vindo das
    //             próprias respostas do recorte)
    //   emissão — quando este PDF foi gerado
    //
    // Antes existia só "Data da Avaliação", alimentada pelo período da
    // campanha — que só é preenchido ao exportar com campanha de escopo
    // selecionado. Em qualquer outro recorte caía em `emitidoEm`, e uma coleta
    // feita meses antes era impressa com a data de hoje. Um documento que
    // declara ter avaliado a empresa no dia em que foi impresso não se sustenta
    // numa fiscalização.
    //
    // A campanha, quando existe, continua tendo precedência: ela é o período
    // oficialmente pactuado. Sem ela, vale o intervalo real das respostas.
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

    const gesCadStr = data.gesCadastrados.length
      ? data.gesCadastrados.map((g) => `• ${g.label}`).join("\n")
      : "—";
    const gesRepFormatados = new Set(
      data.setores
        .filter((s) => !gesAvaliacaoQualitativa(s.n))
        .map((s) =>
          (s.ges
            ? `GES ${String(s.ges)
                .replace(/^ges\s*/i, "")
                .trim()
                .padStart(2, "0")}`
            : s.label
          ).toUpperCase(),
        ),
    );
    const gesAvaVisiveis = data.gesAvaliados.filter((g) =>
      gesRepFormatados.has(g.gesFormatado.toUpperCase()),
    );
    const gesPequenosNomes = data.setores
      .filter((s) => gesAvaliacaoQualitativa(s.n))
      .map((s) => formatLabelGes(s.label).replace(/\n/g, " "));
    const temGesSigiloP2 =
      gesPequenosNomes.length > 0 || data.gesAvaliados.length > gesAvaVisiveis.length;
    const gesAvaStr = gesAvaVisiveis.length
      ? [
          ...gesAvaVisiveis.map((g) => `• ${g.label}`),
          ...(gesPequenosNomes.length > 0
            ? [
                `• Em avaliação qualitativa (< 3 resp. — resultados individuais omitidos por sigilo): ${gesPequenosNomes.join("; ")}`,
              ]
            : []),
        ].join("\n")
      : gesPequenosNomes.length > 0
        ? `• Em avaliação qualitativa (< 3 resp. — resultados individuais omitidos por sigilo): ${gesPequenosNomes.join("; ")}`
        : "—";
    const gesSemStr = data.gesSemAvaliacao.length
      ? data.gesSemAvaliacao.map((g) => `• ${g.label}`).join("\n")
      : "Nenhum — todos os GES cadastrados foram avaliados";

    const rt = data.responsavelTec;
    const respNome = (rt?.nome || data.responsavelTecnico || "").trim() || "—";
    const respForm = (rt?.formacao || (e as any)?.resp_formacao || "").trim() || "—";
    const respReg = (rt?.registro || (e as any)?.resp_registro || "").trim() || "—";
    const fixTypos = (s: string) =>
      s.replace(/Segurnça/gi, "Segurança").replace(/Seguranca/g, "Segurança");
    const respCargo = fixTypos((rt?.cargo || (e as any)?.responsavel_cargo || "").trim()) || "—";

    const totCad = data.gesCadastrados.length;
    const totAva = data.gesAvaliados.length;
    const totSem = data.gesSemAvaliacao.length;
    const tt = data.totaisTrabalhadores ?? {};
    const trabCad = tt.cadastrados ?? (e as any)?.num_trabalhadores ?? "—";
    const trabAbr = tt.abrangidos ?? data.totalRespostas;

    const linhasEmpresa: any[] = [
      ["Razão Social", (e as any)?.razao_social ?? e?.nome ?? data.empresaNome],
      ["Nome Fantasia", e?.nome ?? "—"],
      ["CNPJ", e?.cnpj ?? "—"],
      ["CNAE", (e as any)?.cnae ?? "—"],
    ];
    if (String((e as any)?.endereco ?? "").trim() !== "") {
      linhasEmpresa.push(["Endereço", String((e as any).endereco).trim()]);
    }
    if (String((e as any)?.grau_risco ?? "").trim() !== "") {
      linhasEmpresa.push(["Grau de Risco", String((e as any).grau_risco).trim()]);
    }
    // Trabalhadores cadastrados: só mostra se houver valor real
    if (trabCad !== "—" && trabCad != null && String(trabCad).trim() !== "") {
      linhasEmpresa.push(["Trabalhadores cadastrados na empresa", String(trabCad)]);
    }
    linhasEmpresa.push([
      "Trabalhadores participantes / respondentes válidos",
      temGesSigiloP2
        ? "Omitido para preservação do sigilo de grupos < 3 resp."
        : String(data.totalRespostas),
    ]);
    const vq = data.versaoQuestionario;
    if (vq) {
      linhasEmpresa.push(["Versão do questionário avaliada", vq.nome]);
      linhasEmpresa.push([
        "Respostas do recorte",
        temGesSigiloP2
          ? "Totais omitidos para preservação do sigilo de grupos < 3 resp."
          : textoContagemRelatorio(vq.contagem),
      ]);
    }
    if (!somenteAvaliados) {
      linhasEmpresa.push(["Trabalhadores abrangidos pelos GES avaliados", String(trabAbr)]);
      linhasEmpresa.push([`GES cadastrados no sistema (${totCad})`, gesCadStr]);
    }
    linhasEmpresa.push([
      temGesSigiloP2
        ? `GES com amostra representativa (${gesAvaVisiveis.length})`
        : `GES avaliados neste relatório (${totAva})`,
      gesAvaStr,
    ]);
    if (!somenteAvaliados) {
      linhasEmpresa.push([`GES sem avaliação neste ciclo (${totSem})`, gesSemStr]);
    }
    linhasEmpresa.push(["Data da avaliação (coleta das respostas)", dataColeta]);
    // "Data de emissão" saiu: era a data do clique em exportar, e cada exportação
    // do mesmo relatório saía com uma data diferente. A data que identifica o
    // relatório é a da coleta (linha acima); a do documento é a da assinatura.
    linhasEmpresa.push(["Responsável Técnico", respNome]);
    linhasEmpresa.push(["Formação", respForm]);
    linhasEmpresa.push(["Registro Profissional", respReg]);
    linhasEmpresa.push(["Cargo", respCargo]);

    autoTable(doc, {
      startY: y,
      body: linhasEmpresa,
      theme: "plain",
      styles: { fontSize: 10, cellPadding: 6, valign: "top" },
      columnStyles: {
        0: { cellWidth: 200, fontStyle: "bold", textColor: PRIMARY, fillColor: SOFT_BG },
        1: { textColor: [40, 40, 40] },
      },
      margin: { left: margin, right: margin },
    });
    y = (doc as any).lastAutoTable.finalY + 20;

    // ============== 02. SUMÁRIO ==============
    sectionTitle("Sumário");
    // Espelha as seções realmente emitidas, na ordem em que `sectionTitle` as
    // numera. Ao acrescentar ou remover uma seção, esta lista tem de ser
    // atualizada junto — ela é fixa, não se monta sozinha.
    const sumario = [
      ["01", "Dados da Empresa"],
      ["02", "Sumário"],
      ["03", "Introdução"],
      ["04", "Metodologia Aplicada"],
      ["05", "Caracterização dos GES / Setores / Funções Avaliadas"],
      ["06", "Resultado da Avaliação do Questionário Psicossocial"],
      ["07", "Conclusões e Recomendações Preliminares"],
      ["08", "Classificação e Avaliação dos Riscos Psicossociais"],
      ["09", "Inventário Preliminar de Riscos e Subsídios ao PGR"],
      ["10", "Plano de Ação Preliminar"],
      ["11", "Conclusão Técnica"],
      ["12", "Anexos"],
    ];
    paginaSumario = doc.getNumberOfPages();
    autoTable(doc, {
      startY: y,
      body: sumario,
      theme: "plain",
      didDrawCell: (d: any) => {
        if (d.section === "body" && d.column.index === 1)
          linhasSumarioY[d.row.index] = d.cell.y + d.cell.height / 2 + 3;
      },
      styles: { fontSize: 10, cellPadding: 4 },
      columnStyles: {
        0: { cellWidth: 40, halign: "center", fontStyle: "bold", textColor: ACCENT },
        1: { textColor: PRIMARY },
      },
      margin: { left: margin, right: margin },
    });
    y = (doc as any).lastAutoTable.finalY + 18;

    // ============== 03. INTRODUÇÃO ==============
    sectionTitle("Introdução");
    paragraph(
      "A Avaliação Ergonômica Preliminar (AEP) integra as ações de identificação, reconhecimento e " +
        "avaliação dos riscos ocupacionais da empresa, conforme determinam a NR-01 (Gerenciamento de " +
        "Riscos Ocupacionais — GRO/PGR) e a NR-17 (Ergonomia). Esta avaliação fornece subsídios técnicos " +
        "para a composição do Inventário de Riscos do PGR e, quando indicado, para a realização da " +
        "Análise Ergonômica do Trabalho (AET) aprofundada.",
    );
    paragraph(
      "Os fatores psicossociais aqui avaliados são tratados como riscos ocupacionais relacionados à " +
        "organização do trabalho, à gestão e às relações no ambiente laboral. NÃO se trata de diagnóstico " +
        "clínico individual: o foco é ocupacional, organizacional e preventivo, com linguagem alinhada ao " +
        "Guia de Fatores de Riscos Psicossociais Relacionados ao Trabalho do MTE.",
    );
    callout(
      "Este relatório não substitui avaliação clínica individual. Os resultados refletem a percepção " +
        "coletiva dos trabalhadores no momento da aplicação e devem subsidiar decisões de prevenção, " +
        "controle e mitigação de riscos ocupacionais conforme NR-01.",
      ACCENT,
    );

    // ============== 04. METODOLOGIA ==============
    // Mantém na mesma página da Introdução se houver espaço (~200pt necessários)
    sectionTitle("Metodologia Aplicada", { samePageIfFits: 180 });

    if (opts.contextoReavaliacao) {
      const ctx = opts.contextoReavaliacao;
      subTitle("Tipo de avaliação: Reavaliação Setorial Complementar");
      paragraph(
        "A presente avaliação representa uma reavaliação setorial complementar, realizada apenas " +
          "nos setores/GES selecionados, com o objetivo de confirmar ou revisar os achados " +
          "psicossociais identificados na avaliação anterior. Os resultados não representam a " +
          "totalidade da empresa, mas sim o recorte específico da nova coleta.",
      );
      paragraph(`Campanha original: ${ctx.campanhaOriginal}`);
      if (ctx.motivo) paragraph(`Motivo da reavaliação: ${ctx.motivo}`);
      if (ctx.setoresEscopo.length > 0) {
        paragraph(`Setores/GES reavaliados: ${ctx.setoresEscopo.join("; ")}`);
      }
      paragraph(`Respostas válidas da reavaliação: ${ctx.respostasValidas}`);
      callout(
        "Diferenças entre a avaliação original e a reavaliação podem ocorrer em razão do recorte " +
          "de respondentes, do período da coleta, de mudanças organizacionais, da adesão dos " +
          "trabalhadores e da percepção coletiva no momento da aplicação.",
        ACCENT,
      );
    }

    paragraph(
      "A metodologia está organizada em duas camadas complementares, para evitar sobreposição " +
        "de conceitos: (1) avaliação psicossocial pelo questionário (domínios do COPSOQ), que gera a Classificação " +
        "Psicossocial em percentual de criticidade; e (2) integração ocupacional ao GRO/PGR, que " +
        "aplica a matriz Probabilidade × Severidade e gera o Nível de Risco PGR, o Inventário de " +
        "Riscos e o Plano de Ação.",
    );

    subTitle("4.1 Coleta dos dados");
    paragraph(
      // O questionário é próprio, estruturado sobre os domínios do COPSOQ III — não
      // é a versão validada do COPSOQ III nem do COPSOQBR (ver nota em copsoq.ts).
      `Aplicação de questionário psicossocial próprio (${DIMENSIONS.reduce((n, d) => n + d.questions.length, 0)} itens), estruturado sobre os domínios do COPSOQ III — não se trata da versão validada do COPSOQ III nem do COPSOQBR — aos trabalhadores ` +
        "participantes, com respostas anônimas e tratamento coletivo. A finalidade é ocupacional " +
        "e preventiva — o relatório não possui finalidade diagnóstica clínica individual.",
    );

    subTitle("4.2 Tratamento dos resultados psicossociais");
    paragraph(
      "As respostas são consolidadas por domínio do questionário e convertidas em percentual de " +
        "criticidade, representando a percepção coletiva dos trabalhadores. A Classificação " +
        "Psicossocial segue as faixas: 0–49% = BAIXO · 50–79% = MÉDIO · 80–100% = ALTO.",
    );

    subTitle("4.3 Mapeamento técnico ocupacional");
    paragraph(
      "O mapeamento de um domínio do questionário para um fator do Guia MTE não é automático: depende da correspondência técnica entre os itens aplicados, as condições reais observadas e o catálogo do Guia. Indicadores exclusivamente descritivos (como Saúde e bem-estar) e domínios com enquadramento pendente permanecem apenas na seção 06.",
      9.5,
    );

    subTitle("4.4 Integração ao GRO/PGR");
    paragraph(
      "Os achados são integrados ao Inventário de Riscos do PGR pela matriz Probabilidade × Severidade (5×5). " +
        "O percentual de criticidade (questionário) não equivale à probabilidade de adoecimento: atua apenas como " +
        "triagem inicial. Conforme a NR-01 (subitem 1.5.4.4.5.3), a Probabilidade (P) definitiva deve considerar as " +
        "exigências reais da atividade e a eficácia dos controles existentes verificados em campo.",
      9.5,
    );

    subTitle("4.5 Inventário de Riscos e Plano de Ação");
    paragraph(
      'Cada GES com amostra representativa recebe classificação PROVISÓRIA (P × S) na seção 09 (NR-01, subitem 1.5.7.3.2 "i"), confirmada ou ajustada pelo responsável técnico em campo; prazos e prioridades da seção 10 seguem essa classificação.',
      9.5,
    );

    callout(
      "Questionário = percentual e Classificação Psicossocial (descrição da percepção coletiva). " +
        "PGR = matriz P × S (nível de risco, provisório até a avaliação em campo), Inventário e Plano de Ação.",
      ACCENT,
    );

    // ---- Fatores lançados no Inventário / Plano por GES ----
    // Saúde e bem-estar (descritivo) e Interface (enquadramento pendente)
    // ficam somente na seção 06 e não entram no Inventário nem no Plano.
    const rotuloGes = (st: (typeof data.setores)[number]) => formatLabelGes(st.label);
    const fatoresDoInventario = (st: (typeof data.setores)[number]) => {
      // Apenas domínios não mapeados entram como "avaliação técnica pendente";
      // domínios descritivos (Saúde) e sem itens correspondentes permanecem
      // somente na seção 06.
      const pendentes = st.fatores.filter((f) => f.n > 0 && f.semEnquadramento === "nao_mapeado");
      const fp = st.fatorPrincipal;
      if (!fp) return pendentes;
      return [fp, ...pendentes];
    };

    // ============== 05. GES / SETORES / FUNÇÕES ==============
    sectionTitle("Caracterização dos GES / Setores / Funções Avaliadas");
    paragraph(
      "Identificação de todos os Grupos de Exposição Similar (GES) participantes do ciclo. " +
        "Todos os GES são identificados na tabela abaixo, mas somente os grupos com amostra representativa (>= 3 respostas) recebem apresentação quantitativa e discriminação de funções (respeitadas as regras de sigilo); " +
        "grupos com menos de 3 respostas constam na tabela direcionados exclusivamente à avaliação qualitativa em campo, com funções, quantidades individuais e escores omitidos para evitar identificação dos respondentes.",
    );

    if (data.setores.length === 0) {
      paragraph("Nenhum GES / Setores identificado no recorte selecionado.");
    } else {
      const setoresPequenos = data.setores.filter((s) => gesAvaliacaoQualitativa(s.n));
      let teveSupressaoSubgrupo = false;
      const gheBody: any[] = data.setores.map((s) => {
        if (gesAvaliacaoQualitativa(s.n)) {
          return [
            formatLabelGes(s.label),
            "Funções omitidas por sigilo (< 3 resp.) — avaliação qualitativa",
            "Omitido",
          ];
        }
        const sup = suprimirSubgruposFuncoes(s.funcoes);
        if (sup.teveSupressao) teveSupressaoSubgrupo = true;
        return [formatLabelGes(s.label), sup.linhasExibicao.join("\n") || "—", String(s.n)];
      });
      if (gheBody.length > 0) {
        autoTable(doc, {
          startY: y,
          // Sem "Nº Trab.": o sistema não tem o efetivo por GES, e a coluna
          // repetia o número de respostas como se fosse o de trabalhadores.
          head: [["GES / Setores", "Funções avaliadas", "Resp.\nválidas"]],
          body: gheBody,
          headStyles: {
            fillColor: ACCENT,
            textColor: 255,
            fontSize: 8,
            halign: "center",
            valign: "middle",
            cellPadding: 4,
          },
          styles: { fontSize: 8, cellPadding: 3.5, valign: "middle", overflow: "linebreak" },
          alternateRowStyles: { fillColor: [248, 250, 252] },
          columnStyles: {
            0: { fontStyle: "bold", cellWidth: 165, halign: "left" },
            1: { cellWidth: 290 },
            2: { halign: "center", cellWidth: 60 },
          },
          margin: { left: margin, right: margin },
        });
        y = (doc as any).lastAutoTable.finalY + 14;
      }

      const listaPequenos = setoresPequenos
        .map((s) => formatLabelGes(s.label).replace(/\n/g, " "))
        .join("; ");
      paragraph(
        'Observação: "Resp. válidas" indica quantos trabalhadores participaram efetivamente da avaliação em cada GES; o efetivo total do GES deve ser informado pela empresa no PGR.' +
          (setoresPequenos.length > 0
            ? ` Grupos/setores em avaliação qualitativa (< 3 respostas — funções, quantidades individuais e escores omitidos por sigilo): ${listaPequenos}.`
            : "") +
          (teveSupressaoSubgrupo
            ? " Subgrupos de funções com até 3 respostas válidas individualmente dentro de GES maiores recebem supressão primária e secundária das contagens individuais para impedir reconstrução por diferença."
            : ""),
        9,
      );
    }

    // (Removido: tabela "Setores cadastrados sem avaliação dentro dos GES avaliados".
    //  O relatório é por GES — se o GES teve resposta em qualquer setor vinculado,
    //  o GES inteiro é considerado avaliado e exibido com todos os seus setores.)

    // ---- GES cadastrados sem avaliação neste ciclo ----
    if (!somenteAvaliados && data.gesSemAvaliacao.length > 0) {
      subTitle("GES cadastrados sem avaliação neste ciclo");
      paragraph(
        `Os GES abaixo estão cadastrados no sistema, porém não receberam respostas válidas ` +
          `nesta avaliação. Permanecem listados para fins de rastreabilidade do PGR, mas NÃO ` +
          `compõem o cálculo de risco psicossocial deste ciclo.`,
        9,
      );
      autoTable(doc, {
        startY: y,
        head: [["GES", "Setores vinculados", "Status", "Justificativa", "Ação recomendada"]],
        body: data.gesSemAvaliacao.map((g) => [
          g.gesFormatado,
          g.setores.map((s) => s.setor).join(" / "),
          "Não avaliado neste ciclo",
          g.justificativa || "Sem respostas válidas no ciclo atual",
          "Aplicar avaliação ou justificar formalmente no PGR.",
        ]),
        headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8, halign: "center" },
        styles: { fontSize: 8, cellPadding: 4, valign: "top", overflow: "linebreak" },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          0: { cellWidth: 60, fontStyle: "bold" },
          1: { cellWidth: 130 },
          2: { cellWidth: 70, halign: "center", fontStyle: "bold", textColor: [180, 83, 9] },
          3: { cellWidth: 115 },
          4: {},
        },
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 18;
    }

    // ============== 06. RESULTADO DA AVALIAÇÃO COPSOQBR ==============
    sectionTitle("Resultado da Avaliação do Questionário Psicossocial");
    paragraph(
      "Os resultados abaixo representam exclusivamente a consolidação dos domínios avaliados pelo " +
        "questionário, com percentual de criticidade e Classificação Psicossocial (faixas: 0–49% = BAIXO · " +
        "50–79% = MÉDIO · 80–100% = ALTO). Essa classificação descreve a percepção coletiva no " +
        "questionário e NÃO é o nível de risco: o nível de risco (P × S) de cada GES está na seção 09.",
    );

    const fatoresValidos = data.fatoresGerais.filter((f) => f.n > 0);

    const leituraPreventivaPorDim: Record<string, string> = {
      demandas: "Avalia sobrecarga, pressão, múltiplas tarefas e ritmo intenso de trabalho.",
      organizacao:
        "Avalia autonomia, controle da tarefa, clareza de papéis e organização do trabalho.",
      relacoes: "Avalia relações interpessoais, comunicação, apoio da liderança e clima da equipe.",
      interface:
        "Avalia o equilíbrio entre trabalho e vida pessoal e a interferência do trabalho no tempo pessoal.",
      saude:
        "Avalia sinais de estresse, esgotamento, sono e bem-estar geral relacionados ao trabalho.",
      ofensivos:
        "Avalia situações de assédio moral, sexual, humilhação, intimidação ou discriminação.",
      seguranca:
        "Avalia percepção de insegurança ocupacional, falhas de comunicação preventiva e confiança nas condições de trabalho.",
      reconhecimento:
        "Avalia reconhecimento profissional, justiça organizacional, valorização e feedback.",
    };

    const resultadoBody = fatoresValidos.length
      ? fatoresValidos.map((f) => {
          // A classificação é a de `classifPsicoFromPct`, e só ela.
          //
          // Havia aqui uma guarda que reclassificava 34–66% de BAIXO para
          // MÉDIO, resto das faixas antigas (0–33 BAIXO / 34–66 MÉDIO). Quando
          // as faixas viraram 0–49 / 50–79 / 80–100, a função mudou e esta
          // guarda ficou: 34–49% saía MÉDIO enquanto a linha impressa vinte
          // linhas acima declarava BAIXO até 49%, e o console registrava como
          // "inconsistência" justamente o valor correto. Dezesseis percentuais
          // afetados, na faixa onde mais resultado cai.
          const classif = f.classifPsico.toUpperCase();
          const leitura =
            leituraPreventivaPorDim[f.dim.id] ??
            "Consolidação da percepção coletiva dos trabalhadores para este domínio psicossocial.";
          return [f.dim.title, `${f.scorePct}%`, classif, leitura];
        })
      : [["—", "—", "—", "—"]];

    autoTable(doc, {
      startY: y,
      head: [["Domínio do instrumento", "%", "Classif.\nPsicoss.", "O que o domínio avalia"]],
      body: resultadoBody,
      headStyles: {
        fillColor: ACCENT,
        textColor: 255,
        fontSize: 8,
        halign: "center",
        valign: "middle",
      },
      styles: { fontSize: 8, cellPadding: 3.5, valign: "top" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { fontStyle: "bold", cellWidth: 95 },
        1: { halign: "center", cellWidth: 30, fontStyle: "bold" },
        2: { halign: "center", cellWidth: 50, fontStyle: "bold" },
        3: { cellWidth: "auto" },
      },
      didParseCell: (h) => {
        if (h.section === "body" && h.column.index === 2) {
          const map: Record<string, NivelRisco> = {
            BAIXO: "Baixo",
            MÉDIO: "Médio",
            ALTO: "Alto",
            CRÍTICO: "Crítico",
          };
          const lvl = map[String(h.cell.raw)];
          if (lvl) {
            h.cell.styles.fillColor = NIVEL_FILL[lvl];
            h.cell.styles.textColor = NIVEL_COR[lvl];
          }
        }
      },
      margin: { left: margin, right: margin },
    });

    y = (doc as any).lastAutoTable.finalY + 18;

    // Domínio sem nenhuma resposta (ex.: dimensão desativada ou editada no
    // questionário): sumia da tabela sem aviso, e o leitor não sabia que um
    // fator — às vezes o de sobrecarga — não foi medido nesta coleta.
    // Domínio de referência fora do instrumento: diferente de "sem respostas",
    // o fator nem foi perguntado. Não vira 0%, BAIXO nem "sem criticidade".
    if (data.dominiosNaoContemplados.length) {
      paragraph(
        `Domínio de referência não contemplado no instrumento aplicado: ${data.dominiosNaoContemplados.join(", ")}. ` +
          "Esse domínio não foi avaliado diretamente nesta coleta e depende da análise das atividades reais em campo.",
        9,
      );
    }
    const enqPendentes = data.fatoresGerais
      .filter((f) => f.n > 0 && f.semEnquadramento === "sem_itens_correspondentes")
      .map((f) => f.dim.title);
    if (enqPendentes.length) {
      paragraph(
        `Enquadramento pendente de validação: ${enqPendentes.join(", ")}. Instrumento sem itens correspondentes de interferência na vida pessoal; permanece apenas na seção 06.`,
        9,
      );
    }
    const descritivos = data.fatoresGerais
      .filter((f) => f.n > 0 && f.semEnquadramento === "descritivo")
      .map((f) => f.dim.title);
    if (descritivos.length) {
      paragraph(
        `Indicador exclusivamente descritivo: ${descritivos.join(", ")}. Apresentado apenas nesta seção como leitura do questionário, sem geração de perigo, P, S, P×S ou investigação de perigo de origem.`,
        9,
      );
    }
    const compInds = data.indicadoresComplementares ?? [];
    compInds.forEach((ind) => {
      if (ind.tipo === "satisfacao") {
        paragraph(
          `Indicador complementar separado — ${ind.titulo} (${ind.codigo}): ${ind.percentual}% de criticidade coletiva (escala de insatisfação: 100% = máxima insatisfação; 0% = satisfeito; não misturado ao cálculo de interferência trabalho-vida de Interface).`,
          9,
        );
      } else {
        paragraph(
          `Indicador complementar separado — ${ind.titulo} (${ind.codigo}): ${ind.percentual}% de percepção favorável (não dilui eventuais ocorrências de of1–of5).`,
          9,
        );
      }
    });
    const dominiosPendentes = data.fatoresGerais
      .filter((f) => f.n > 0 && f.semEnquadramento === "nao_mapeado")
      .map((f) => f.dim.title);
    if (dominiosPendentes.length) {
      paragraph(
        `Domínio(s) não mapeado(s) ao Guia MTE: ${dominiosPendentes.join(", ")}. O percentual foi medido, ` +
          "mas perigo e consequência potencial ainda não foram identificados: avaliação técnica pendente, " +
          "sem classificação P×S até a identificação em campo.",
        9,
      );
    }
    const dominiosSemDados = data.fatoresGerais.filter((f) => f.n === 0).map((f) => f.dim.title);
    if (dominiosSemDados.length) {
      paragraph(
        `Domínio(s) sem respostas nesta coleta: ${dominiosSemDados.join(", ")}. ` +
          "Esses fatores não foram medidos e não constam do inventário; verifique o questionário aplicado.",
        9,
      );
    }

    // ============== 07. CONCLUSÕES E RECOMENDAÇÕES PRELIMINARES ==============
    sectionTitle("Conclusões e Recomendações Preliminares");

    const classifRankTop: Record<string, number> = { CRÍTICO: 4, ALTO: 3, MÉDIO: 2, BAIXO: 1 };
    // Todos os domínios com respostas, do maior para o menor percentual. O
    // filtro "acima de BAIXO" deixava a tabela com uma linha só.
    const topDominios = [...fatoresValidos]
      .sort((a, b) => {
        const ca = classifRankTop[(a.classifPsico ?? "").toUpperCase()] ?? 0;
        const cb = classifRankTop[(b.classifPsico ?? "").toUpperCase()] ?? 0;
        if (cb !== ca) return cb - ca;
        return b.scorePct - a.scorePct;
      })
      .slice(0, 5);
    const classifRank: Record<string, number> = { CRÍTICO: 4, ALTO: 3, MÉDIO: 2, BAIXO: 1 };
    // Ranking dos GES pela MESMA escala do inventário (seção 09): a
    // classificação provisória P × S do fator principal. Antes usava a
    // Classificação Psicossocial, e o mesmo GES saía "MÉDIO" aqui e
    // "INTOLERÁVEL" no inventário.
    void classifRank;
    const setoresCriticos = [...data.setores]
      .filter((s) => {
        if (gesAvaliacaoQualitativa(s.n)) return false;
        return !!(s.fatorPrincipal && classificacaoProvisoria(s.fatorPrincipal));
      })
      .sort((a, b) => {
        const va = classificacaoProvisoria(a.fatorPrincipal!)!.valor;
        const vb = classificacaoProvisoria(b.fatorPrincipal!)!.valor;
        if (vb !== va) return vb - va;
        return (b.fatorPrincipal?.scorePct ?? 0) - (a.fatorPrincipal?.scorePct ?? 0);
      })
      .slice(0, 5);
    const temGesQualitativo = data.setores.some((s) => gesAvaliacaoQualitativa(s.n));

    subTitle("Priorização dos domínios com maior risco");
    if (topDominios.length > 0) {
      autoTable(doc, {
        startY: y,
        head: [["#", "Domínio (COPSOQ)", "%", "Classif.\nPsicoss."]],
        body: topDominios.map((f, i) => [
          String(i + 1),
          f.dim.title,
          `${f.scorePct}%`,
          f.classifPsico.toUpperCase(),
        ]),
        headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 9, halign: "center" },
        styles: { fontSize: 9, cellPadding: 4 },
        columnStyles: {
          0: { halign: "center", cellWidth: 30, fontStyle: "bold" },
          1: { fontStyle: "bold" },
          2: { halign: "center", cellWidth: 60 },
          3: { halign: "center", fontStyle: "bold", cellWidth: 110 },
        },
        didParseCell: colorirNivel(3),
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 14;
    } else {
      paragraph(
        fatoresValidos.length
          ? "Nenhum domínio avaliado apresentou média geral acima de BAIXO no questionário."
          : "Sem dados no recorte selecionado.",
      );
    }

    subTitle("Priorização dos GES mais críticos");
    if (setoresCriticos.length > 0) {
      autoTable(doc, {
        startY: y,
        head: [["#", "GES / Setores", "Domínio crítico", "%", "P × S\n(provisória)"]],
        body: setoresCriticos.map((s, i) => {
          const cp = classificacaoProvisoria(s.fatorPrincipal!)!;
          return [
            String(i + 1),
            formatLabelGes(s.label),
            s.fatorPrincipal?.dim.title ?? "—",
            s.fatorPrincipal ? `${Math.round(s.fatorPrincipal.scorePct)}%` : "—",
            `${cp.valor} — ${cp.faixa}`,
          ];
        }),
        headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 9, halign: "center" },
        styles: { fontSize: 9, cellPadding: 4, overflow: "linebreak" },
        columnStyles: {
          0: { halign: "center", cellWidth: 30, fontStyle: "bold" },
          1: { fontStyle: "bold", cellWidth: 150 },
          2: { cellWidth: 140 },
          3: { halign: "center", cellWidth: 40, fontStyle: "bold" },
          4: { halign: "center", fontStyle: "bold", cellWidth: 90 },
        },
        // Cor pela faixa P × S (mesma do inventário).
        didParseCell: colorirNivel(4),
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 14;
    } else {
      paragraph(
        data.setores.some((s) => !gesAvaliacaoQualitativa(s.n))
          ? "Nenhum GES com amostra representativa (3 ou mais respostas) tem fator enquadrado no Guia MTE para classificação."
          : "Nenhum GES com amostra representativa (3 ou mais respostas) para ranking quantitativo.",
      );
    }

    if (temGesQualitativo) {
      const listaQualitativo7 = data.setores
        .filter((s) => gesAvaliacaoQualitativa(s.n))
        .map((s) => formatLabelGes(s.label).replace(/\n/g, " "))
        .join("; ");
      paragraph(
        `GES em avaliação qualitativa em campo (< 3 respostas — escores individuais omitidos por sigilo): ${listaQualitativo7}.`,
        9,
      );
      paragraph(
        "Nota sobre confidencialidade e grupos reduzidos: GES com menos de 3 respondentes não compõem o ranking quantitativo acima, pois o resultado seria atribuível ao indivíduo. Para esses grupos, a avaliação deve ser conduzida de forma qualitativa (observação das condições reais de trabalho, análise da atividade e diálogo protegido com os trabalhadores).",
        9,
      );
    }

    paragraph(
      "As medidas sugeridas, com prazo e prioridade provisórios, estão na seção 10 — Plano de Ação Preliminar, elaborada a partir da classificação provisória da seção 09.",
    );

    // ============== 08. CLASSIFICAÇÃO E AVALIAÇÃO DOS RISCOS PSICOSSOCIAIS ==============
    sectionTitle("Classificação e Avaliação dos Riscos Psicossociais");
    paragraph(
      "A classificação utiliza a matriz 5×5 (Probabilidade × Severidade), adotada como critério " +
        "técnico interno para integração dos achados psicossociais ao Inventário de Riscos do PGR " +
        "(NR-01 / GRO), resultando nas categorias TRIVIAL, TOLERÁVEL, MODERADO, SUBSTANCIAL e " +
        "INTOLERÁVEL.",
    );

    // ---- Matriz 5x5 ----
    ensure(200);
    const matProbAxisW = 56; // célula própria do eixo "PROBABILIDADE"
    const matRowLabelW = 70; // coluna dos rótulos das linhas (MUITO PROVÁVEL, etc.)
    const matLegendW = 90;
    const matCellW = (pageW - margin * 2 - matProbAxisW - matRowLabelW - matLegendW) / 5;
    const matCellH = 24;
    const matX = margin + matProbAxisW + matRowLabelW;
    const matY = y + matCellH;

    // Cabeçalho topo: faixa MATRIZ 5x5 (sobre área dos rótulos) e SEVERIDADE (sobre células)
    fillRgb(PRIMARY);
    doc.rect(margin, y, matProbAxisW + matRowLabelW, matCellH, "F");
    doc.rect(matX, y, matCellW * 5, matCellH, "F");
    rgb([255, 255, 255]);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text("MATRIZ 5×5", margin + (matProbAxisW + matRowLabelW) / 2, y + matCellH / 2 + 3, {
      align: "center",
    });
    doc.text("SEVERIDADE", matX + (matCellW * 5) / 2, y + matCellH / 2 + 3, { align: "center" });

    // Linha de rótulos da severidade
    // Mesmos termos da Escala de Severidade (S1–S5) impressa logo abaixo e do
    // Anexo II. Antes: LEVE/BAIXO/MODERADO/ALTO/EXTREMO, uma terceira escala.
    const sevLabels = [
      "DESCONFORTO\n1",
      "FADIGA\n2",
      "ESTRESSE\n3",
      "TRANSTORNO\n4",
      "ADOECIMENTO\n5",
    ];
    const probLabels = [
      "MUITO PROVÁVEL\n5",
      "PROVÁVEL\n4",
      "POSSÍVEL\n3",
      "POUCO PROVÁVEL\n2",
      "RARA\n1",
    ];
    const probVals = [5, 4, 3, 2, 1];

    fillRgb([239, 246, 255]);
    doc.rect(matX, matY, matCellW * 5, matCellH, "F");
    rgb(PRIMARY);
    doc.setFontSize(7);
    doc.setFont("helvetica", "bold");
    sevLabels.forEach((lbl, i) => {
      const parts = lbl.split("\n");
      doc.text(parts[0], matX + matCellW * i + matCellW / 2, matY + 10, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.text(parts[1], matX + matCellW * i + matCellW / 2, matY + 19, { align: "center" });
      doc.setFont("helvetica", "bold");
    });

    // Eixo PROBABILIDADE: célula cinza estrutural, integrada à matriz e sem texto sobreposto fora do bloco
    const probStripY = matY + matCellH;
    const probStripH = matCellH * 5;
    fillRgb([229, 231, 235]);
    doc.rect(margin, probStripY, matProbAxisW, probStripH, "F");
    const probAxisPng = createProbabilityAxisPng(matProbAxisW, probStripH);
    if (probAxisPng) {
      doc.addImage(
        probAxisPng,
        "PNG",
        margin,
        probStripY,
        matProbAxisW,
        probStripH,
        undefined,
        "FAST",
      );
    } else {
      rgb(PRIMARY);
      doc.setFontSize(8);
      doc.setFont("helvetica", "bold");
      doc.text("Probabilidade", margin + matProbAxisW / 2, probStripY + 14, { align: "center" });
    }

    probVals.forEach((p, rowIdx) => {
      const ry = matY + matCellH + rowIdx * matCellH;
      // Rótulo da linha
      fillRgb([248, 250, 252]);
      doc.rect(margin + matProbAxisW, ry, matRowLabelW, matCellH, "F");
      rgb(PRIMARY);
      doc.setFontSize(6.8);
      doc.setFont("helvetica", "bold");
      const ls = probLabels[rowIdx].split("\n");
      doc.text(ls[0], margin + matProbAxisW + matRowLabelW / 2, ry + 10, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.text(ls[1], margin + matProbAxisW + matRowLabelW / 2, ry + 19, { align: "center" });
      doc.setFont("helvetica", "bold");

      [1, 2, 3, 4, 5].forEach((s, colIdx) => {
        const cx = matX + colIdx * matCellW;
        const cls = classificarRisco(p, s);
        fillRgb(cls.cor);
        doc.rect(cx, ry, matCellW, matCellH, "F");
        rgb([255, 255, 255]);
        doc.setFontSize(10);
        doc.setFont("helvetica", "bold");
        doc.text(String(p * s), cx + matCellW / 2, ry + matCellH / 2 + 4, { align: "center" });
      });
    });

    // Legenda
    const legX = matX + matCellW * 5;
    fillRgb(PRIMARY);
    doc.rect(legX, y, matLegendW, matCellH, "F");
    rgb([255, 255, 255]);
    doc.setFontSize(7.5);
    doc.setFont("helvetica", "bold");
    doc.text("LEGENDA", legX + matLegendW / 2, y + 10, { align: "center" });
    doc.setFontSize(6.8);
    doc.setFont("helvetica", "normal");
    doc.text("NÍVEL DE RISCO", legX + matLegendW / 2, y + 19, { align: "center" });
    const legendaItens: Array<[Nivel5, string]> = [
      ["INTOLERÁVEL", NIVEL5_FAIXA.INTOLERÁVEL],
      ["SUBSTANCIAL", NIVEL5_FAIXA.SUBSTANCIAL],
      ["MODERADO", NIVEL5_FAIXA.MODERADO],
      ["TOLERÁVEL", NIVEL5_FAIXA.TOLERÁVEL],
      ["TRIVIAL", NIVEL5_FAIXA.TRIVIAL],
    ];
    legendaItens.forEach((it, i) => {
      // Alinhar com as linhas da matriz (que começam em matY + matCellH, após linha de labels de severidade)
      const ly = matY + matCellH + i * matCellH;
      fillRgb(NIVEL5_FILL[it[0]]);
      doc.rect(legX, ly, matLegendW, matCellH, "F");
      rgb(NIVEL5_COR[it[0]]);
      doc.setFontSize(7.5);
      doc.setFont("helvetica", "bold");
      doc.text(it[0], legX + matLegendW / 2, ly + matCellH / 2 - 3, {
        align: "center",
        baseline: "middle",
      } as any);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.8);
      doc.text(it[1], legX + matLegendW / 2, ly + matCellH / 2 + 6, {
        align: "center",
        baseline: "middle",
      } as any);
    });

    y = matY + matCellH * 6 + 18;

    paragraph(
      "Nota metodológica (NR-01, subitem 1.5.4.4.5.3): o percentual de criticidade expressa apenas a percepção coletiva no questionário, não constituindo probabilidade definitiva de adoecimento. Na consolidação do GRO/PGR, a Probabilidade (P) deve ser confirmada ou ajustada em campo considerando as exigências reais da atividade de trabalho e a eficácia dos controles existentes.",
      8.5,
    );

    // ---- Tabelas Probabilidade / Severidade / Controle ----
    subTitle("Escala de Probabilidade");
    const probCats = ["Rara", "Pouco provável", "Possível", "Provável", "Muito provável"];
    autoTable(doc, {
      startY: y,
      head: [["Probabilidade", "Categoria na matriz", "Triagem inicial (questionário)"]],
      body: faixasProbabilidade().map((f) => [
        `P${f.p}`,
        probCats[f.p - 1] ?? "",
        `${f.min}–${f.max}%`,
      ]),
      headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8.5, halign: "center" },
      styles: { fontSize: 8, cellPadding: 2.5 },
      columnStyles: {
        0: { halign: "center", fontStyle: "bold", cellWidth: 90 },
        1: { cellWidth: 200 },
        2: { halign: "center" },
      },
      margin: { left: margin, right: margin },
    });
    y = (doc as any).lastAutoTable.finalY + 8;

    subTitle("Escala de Severidade (impacto à saúde ocupacional)");
    autoTable(doc, {
      startY: y,
      head: [["Severidade", "Impacto"]],
      body: ([1, 2, 3, 4, 5] as const).map((n) => [`S${n}`, ESCALA_SEVERIDADE[n]]),
      headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8.5, halign: "center" },
      styles: { fontSize: 8, cellPadding: 2.5 },
      columnStyles: { 0: { halign: "center", fontStyle: "bold", cellWidth: 90 } },
      margin: { left: margin, right: margin },
    });
    y = (doc as any).lastAutoTable.finalY + 8;

    ensure(110);
    subTitle("Métodos de Controle e Ação");
    autoTable(doc, {
      startY: y,
      head: [["Nível de Risco", "Controle"]],
      body: [
        ["INTOLERÁVEL", "ações imediatas"],
        ["SUBSTANCIAL", "controle necessário"],
        ["MODERADO", "controle adicional"],
        ["TOLERÁVEL", "monitoramento"],
        ["TRIVIAL", "nenhuma ação"],
      ],
      headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8.5 },
      styles: { fontSize: 8, cellPadding: 2.5 },
      columnStyles: { 0: { fontStyle: "bold", cellWidth: 160 } },
      rowPageBreak: "avoid",
      pageBreak: "avoid",
      didParseCell: (h) => {
        if (h.section === "body" && h.column.index === 0) {
          const niveis: Nivel5[] = [
            "INTOLERÁVEL",
            "SUBSTANCIAL",
            "MODERADO",
            "TOLERÁVEL",
            "TRIVIAL",
          ];
          const lvl = niveis[h.row.index];
          h.cell.styles.fillColor = NIVEL5_FILL[lvl];
          h.cell.styles.textColor = NIVEL5_COR[lvl];
        }
      },
      margin: { left: margin, right: margin },
    });
    y = (doc as any).lastAutoTable.finalY + 18;

    // ============== 09. INVENTÁRIO DE RISCOS OCUPACIONAIS PARA O PGR ==============
    // Renderizado em página própria em PAISAGEM — título, intro e tabela
    // ficam SEMPRE na mesma página. Não emitimos título na página retrato
    // anterior para evitar página quase-vazia (apenas título).

    const invBody: any[] = [];
    const CONTROLE_PADRAO = "Controles existentes: verificação pendente em campo.";

    // Saúde e Bem-estar e domínios não mapeados agora são classificados (P × S)
    // com o texto "perigo de origem a confirmar em campo" — a pedido do usuário,
    // nenhuma linha fica sem avaliação. O ramo "A avaliar" abaixo só volta a
    // valer se algum perigo vier com "perigo a identificar em campo".
    //
    // P e S ficam com travessão, não com "A avaliar": essas colunas têm 14pt,
    // largura de um dígito, e o texto quebrava letra a letra ("A / av / ali /
    // ar"). O travessão cabe, e a coluna de nível — 70pt — carrega o "A
    // avaliar" por extenso.
    const A_AVALIAR = "A avaliar";
    const SEM_VALOR = "—";
    const perigoNaoIdentificado = (m: { perigo: string }) =>
      /perigo a identificar em campo/i.test(m.perigo);
    // Classificação PROVISÓRIA (P × S) — item 1.5.7.3.2 (i) da NR-01. Sem
    // severidade de referência, fica só a faixa de triagem de P.
    const textoAvaliacaoPreliminar = (f: LinhaFator) =>
      textoClassificacaoProvisoria(f) ??
      `Triagem: ${rotuloProbabilidade(f.prob, f.scorePct)}.\nSem severidade de referência — classificar em campo.`;
    // Cor da faixa na célula de classificação (linha → faixa).
    const faixaPorLinha = new Map<number, Nivel5>();

    // Índice setor.nome (normalizado) → setor.id, para casar com controles cadastrados.
    const setorNomeParaId = new Map<string, string>();
    (data.empresa?.setoresFull ?? []).forEach((s) => {
      setorNomeParaId.set(
        String(s.nome ?? "")
          .trim()
          .toLowerCase(),
        s.id,
      );
    });
    const STATUS_VALIDADO_SET = new Set([
      "implementado",
      "eficaz",
      "em_acompanhamento",
      "concluido",
    ]);
    // Contadores para o log final de auditoria
    let controlesAplicadosCount = 0;
    let controlesLookupCount = 0;
    const textoControleParaLinha = (setorNome: string, dominio: string): string => {
      controlesLookupCount++;
      if (!opts.controlesMap || opts.controlesMap.size === 0) {
        return CONTROLE_PADRAO;
      }
      const nomeNorm = setorNome.trim().toLowerCase();
      const dominioNorm = dominio.trim().toLowerCase();
      const setorId = setorNomeParaId.get(nomeNorm) ?? "";
      // Aliases do domínio: id COPSOQ e título (aep-pdf desconhece DIMENSIONS aqui;
      // tentamos o valor bruto + variações comuns de título).
      const aliases = new Set<string>([dominioNorm]);
      // Fallback: se `dominio` vier como id ("demandas"), o mapa já foi indexado
      // sob id e título em carregarControlesExistentes — basta procurar por id.
      const chavesTentativas: string[] = [];
      aliases.forEach((a) => {
        if (setorId) chavesTentativas.push(`${setorId.toLowerCase()}|${a}`);
        chavesTentativas.push(`nome:${nomeNorm}|${a}`);
        chavesTentativas.push(`nome:|${a}`);
      });
      let controles: any[] | undefined;
      for (const k of chavesTentativas) {
        const hit = opts.controlesMap.get(k);
        if (hit && hit.length > 0) {
          controles = hit;
          break;
        }
      }
      if (!controles || controles.length === 0) return CONTROLE_PADRAO;
      controlesAplicadosCount++;
      let algumValidado = false;
      let algumPendente = false;
      let dataValidacao: string | null = null;
      const descs: string[] = [];
      controles.forEach((c) => {
        descs.push(c.description.trim());
        if (c.validated || STATUS_VALIDADO_SET.has(c.status)) {
          algumValidado = true;
          if (!dataValidacao && c.validated_at) dataValidacao = c.validated_at;
        } else {
          algumPendente = true;
        }
      });
      const body = descs.join("; ");
      if (algumValidado && !algumPendente) {
        const dt = dataValidacao
          ? ` — validado em campo em ${new Date(dataValidacao).toLocaleDateString("pt-BR")}`
          : " — validado em campo";
        return `${body}${dt}.`;
      }
      if (algumValidado && algumPendente) {
        return `${body} — controles parcialmente validados em campo; itens pendentes de verificação.`;
      }
      return `${body} — controle informado pela empresa; pendente de validação em campo.`;
    };

    // Linhas por GES/Função: GES representativos com indícios do questionário e
    // GES < 3 respostas direcionados à avaliação qualitativa (sem expor escores/funções).
    const setoresPequenosInv = data.setores.filter((s) => gesAvaliacaoQualitativa(s.n));
    const temGruposPequenosInv = setoresPequenosInv.length > 0;
    if (data.setores.length > 0) {
      data.setores.forEach((s) => {
        if (gesAvaliacaoQualitativa(s.n)) {
          invBody.push([
            `${rotuloGes(s)}\n(funções omitidas por sigilo)`,
            "Avaliação qualitativa das condições de trabalho (a verificar em campo)",
            "Escore quantitativo omitido por sigilo (< 3 resp.) — avaliar por escuta protegida e análise da atividade.",
            "A definir conforme perigos observados em campo",
            CONTROLE_PADRAO,
            "Avaliação qualitativa em campo.\nSem P, S ou escore quantitativo atribuído.",
          ]);
          return;
        }

        const supInv = suprimirSubgruposFuncoes(s.funcoes);
        const funcoesTxt = supInv.nomesVisiveis.join(", ");
        const gesAtivTxt = funcoesTxt ? `${rotuloGes(s)}\n${funcoesTxt}` : rotuloGes(s);

        fatoresDoInventario(s).forEach((fp) => {
          const mte =
            fp.semEnquadramento === "nao_mapeado"
              ? mteParaDim(fp.dim.id, fp.risco.nivel)
              : mteParaDimensao(fp.dim);
          const controleTxt = textoControleParaLinha(s.setor, fp.dim.id);
          const semPerigo = perigoNaoIdentificado(mte);
          const avalTxt = semPerigo ? A_AVALIAR : textoAvaliacaoPreliminar(fp);
          const cp = semPerigo ? null : classificacaoProvisoria(fp);
          if (cp) faixaPorLinha.set(invBody.length, cp.faixa);
          invBody.push([
            gesAtivTxt,
            protectWords(mte.perigo),
            protectWords(mte.agente),
            protectWords(mte.consequencia),
            protectWords(controleTxt),
            avalTxt,
          ]);
        });
      });
    }

    // Linhas consolidadas — APENAS quando não há dados por GES / Setores no recorte.
    if (data.setores.length === 0) {
      fatoresValidos
        .filter((f) => f.semEnquadramento === null || f.semEnquadramento === "nao_mapeado")
        .forEach((f) => {
          const mte =
            f.semEnquadramento === "nao_mapeado"
              ? mteParaDim(f.dim.id, f.risco.nivel)
              : mteParaDimensao(f.dim);
          const semPerigo = perigoNaoIdentificado(mte);
          const avalTxt = semPerigo ? A_AVALIAR : textoAvaliacaoPreliminar(f);
          const cp = semPerigo ? null : classificacaoProvisoria(f);
          if (cp) faixaPorLinha.set(invBody.length, cp.faixa);
          invBody.push([
            protectWords(data.empresaNome),
            protectWords(mte.perigo),
            protectWords(mte.agente),
            protectWords(mte.consequencia),
            CONTROLE_PADRAO,
            avalTxt,
          ]);
        });
    }

    // ---- Página dedicada em PAISAGEM (título + intro + tabela juntos) ----
    doc.addPage("a4", "landscape");
    const lwPageW = doc.internal.pageSize.getWidth();
    // Incrementa o contador de seções para que o número exibido no corpo
    // (e nas seções subsequentes) bata com o sumário.
    secCount += 1;
    paginaDaSecao[secCount] = doc.getNumberOfPages();
    const invNum = String(secCount).padStart(2, "0");
    fillRgb(ACCENT);
    doc.roundedRect(margin, 36, 38, 28, 4, 4, "F");
    rgb([255, 255, 255]);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(invNum, margin + 19, 55, { align: "center" });
    rgb(PRIMARY);
    doc.setFontSize(13);
    doc.setFont("helvetica", "bold");
    doc.text("INVENTÁRIO PRELIMINAR DE RISCOS E SUBSÍDIOS AO PGR", margin + 48, 55);
    doc.setDrawColor(ACCENT[0], ACCENT[1], ACCENT[2]);
    doc.setLineWidth(0.6);
    doc.line(margin, 68, lwPageW - margin, 68);
    doc.setLineWidth(0.2);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(80, 80, 80);
    const introLines = doc.splitTextToSize(
      'Avaliação e classificação dos riscos de cada GES (NR-01, itens 1.5.4.4.2 e 1.5.7.3.2 "i"). A classificação é PROVISÓRIA: P vem da triagem do questionário e S da consequência potencial indicada no Guia MTE; o responsável técnico deve confirmá-la ou ajustá-la em campo, considerando as exigências reais da atividade e a eficácia dos controles existentes (NR-01, subitem 1.5.4.4.5.3; NR-17, subitem 17.3.1.1). Grupos com menos de 3 respostas são avaliados qualitativamente em campo, sem escore, P, S ou P×S. Saúde e bem-estar e indicadores separados não geram classificação.',
      lwPageW - margin * 2,
    );
    doc.text(introLines, margin, 84);
    const invStartY = 84 + introLines.length * 11 + 8;

    autoTable(doc, {
      startY: invStartY,
      head: [
        [
          "GES / Atividade",
          "Fator do Guia MTE a verificar",
          "Indício do questionário",
          "Possíveis danos",
          "Situação dos controles",
          "Classificação provisória (P × S)",
        ],
      ],
      body: invBody.length ? invBody : [["—", "—", "—", "—", "—", "—"]],
      headStyles: {
        fillColor: ACCENT,
        textColor: 255,
        fontSize: 8.5,
        halign: "center",
        valign: "middle",
        cellPadding: 4,
      },
      styles: { fontSize: 8, cellPadding: 4, valign: "top", overflow: "linebreak" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      // Soma = 762pt — exatamente a largura útil da A4 paisagem (842 - 80 de margens).
      columnStyles: {
        0: { fontStyle: "bold", cellWidth: 135 },
        1: { cellWidth: 125, fontStyle: "bold" },
        2: { cellWidth: 135 },
        3: { cellWidth: 90 },
        4: { cellWidth: 122, halign: "left" },
        5: { halign: "left", cellWidth: 155 },
      },
      rowPageBreak: "avoid",
      margin: { left: margin, right: margin },
      didParseCell: (d: any) => {
        if (d.section !== "body" || d.column.index !== 5) return;
        const faixa = faixaPorLinha.get(d.row.index);
        if (!faixa) return;
        // Fundo claro da faixa e texto na cor da faixa: legível também no
        // texto explicativo da célula (o vermelho sólido com texto branco não era).
        d.cell.styles.fillColor = NIVEL5_FILL[faixa];
        d.cell.styles.textColor = NIVEL5_COR[faixa];
      },
    });

    if (temGruposPequenosInv) {
      const notaInvY = (doc as any).lastAutoTable.finalY + 12;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(70, 70, 70);
      const listaPeqInv = setoresPequenosInv
        .map((s) => formatLabelGes(s.label).replace(/\n/g, " "))
        .join("; ");
      const notaPeqLines = doc.splitTextToSize(
        `Avaliação qualitativa em campo (< 3 respostas — resultados individuais e funções omitidos por sigilo e representatividade): ${listaPeqInv}. Verificar exigências reais da atividade, controles existentes e eventuais perigos em campo para registro no PGR definitivo.`,
        lwPageW - margin * 2,
      );
      doc.text(notaPeqLines, margin, notaInvY);
    }

    // ---- GES cadastrados pendentes de avaliação (sem P/S, sem nível) ----
    if (!somenteAvaliados && data.gesSemAvaliacao.length > 0) {
      const pendStartY = (doc as any).lastAutoTable.finalY + 18;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10.5);
      rgb(PRIMARY);
      doc.text("GES cadastrados pendentes de avaliação", margin, pendStartY);
      autoTable(doc, {
        startY: pendStartY + 8,
        head: [["GES / Setores", "Status", "Justificativa", "Ação recomendada"]],
        body: data.gesSemAvaliacao.map((g) => [
          `${g.gesFormatado} — ${g.setores.map((s) => s.setor).join(" / ")}`,
          "Pendente de avaliação",
          g.justificativa || "Sem respostas no ciclo atual",
          "Realizar avaliação psicossocial no próximo ciclo do PGR.",
        ]),
        headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8, halign: "center" },
        styles: { fontSize: 7.5, cellPadding: 3, valign: "top", overflow: "linebreak" },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          0: { cellWidth: 280, fontStyle: "bold" },
          1: { cellWidth: 110, halign: "center", textColor: [180, 83, 9], fontStyle: "bold" },
          2: { cellWidth: 160 },
          3: {},
        },
        margin: { left: margin, right: margin },
      });
    }

    // Próxima seção só ganha página nova SE existir (evita página em branco).
    if (incluirPlanoAcao) {
      doc.addPage("a4", "portrait");
      y = 60;
    }

    // ============== 10. RECOMENDAÇÕES PRELIMINARES PARA VERIFICAÇÃO EM CAMPO ==============
    if (incluirPlanoAcao) {
      sectionTitle("Plano de Ação Preliminar");
      paragraph(
        "As medidas abaixo são SUGESTÕES técnicas de verificação em campo, derivadas dos indícios apontados " +
          "pelo questionário em cada GES. Não são obrigações e não substituem a decisão da empresa: cabe à " +
          "organização, na devolutiva técnica, escolher as medidas que vai adotar e definir, para cada uma, o " +
          "responsável formal, a data prevista, a forma de acompanhamento e a evidência esperada (NR-01, item 1.5.5).",
      );
      paragraph(
        "Prazo e prioridade abaixo são PROVISÓRIOS: decorrem da classificação provisória (P × S) da seção 09 e " +
          "devem ser confirmados após a avaliação em campo. As medidas que modificam a organização do trabalho " +
          "aparecem primeiro, por terem preferência sobre as intervenções individuais (Guia MTE, p. 15; NR-01, " +
          'subitens 1.4.1 "g" e 1.5.5.1.2). O plano de ação do PGR deve registrar cronograma, responsáveis e ' +
          "forma de acompanhamento e aferição dos resultados (NR-01, subitem 1.5.5.2.2).",
      );

      const ordem: NivelRisco[] = ["Crítico", "Alto", "Médio", "Baixo"];
      const planoBody: any[] = [];
      // Linhas sem perigo identificado ("A avaliar") vão para o fim do plano:
      // não têm prioridade definida e não devem aparecer acima das que têm.
      const planoAvaliar: typeof planoBody = [];
      ordem.forEach((nivel) => {
        // Prioridade e prazo seguem o Nível de Risco PGR do Inventário
        data.setores.forEach((s) => {
          if (gesAvaliacaoQualitativa(s.n)) return;
          fatoresDoInventario(s).forEach((fp) => {
            const nivelPgr: NivelRisco = fp.risco.nivel;
            if (nivelPgr !== nivel) return;
            const mte =
              fp.semEnquadramento === "nao_mapeado"
                ? mteParaDim(fp.dim.id, nivelPgr)
                : mteParaDimensao(fp.dim);
            const semPerigo = /perigo a identificar em campo/i.test(mte.perigo);
            const acoes = ordenarMedidasOrganizacionaisPrimeiro(
              getRecomendacoesPorFaixa(fp.dim.id, fp.risco.nivel5),
            );
            const acaoBase = semPerigo
              ? "• Identificar em campo o perigo e a consequência potencial; classificar pela matriz P×S só depois"
              : fp.risco.nivel5 === "TOLERÁVEL" || fp.risco.nivel5 === "TRIVIAL"
                ? "• Verificar autonomia e organização da atividade em campo"
                : acoes.length
                  ? acoes
                      .slice(0, 2)
                      .map((a) => "• " + a.titulo)
                      .join("\n")
                  : "• Verificar condições de trabalho e controles em campo";
            (semPerigo ? planoAvaliar : planoBody).push([
              rotuloGes(s),
              mte.perigo,
              acaoBase,
              semPerigo
                ? "Após identificar o perigo em campo"
                : `${NIVEL_PRAZO[nivelPgr]}\n(provisório)`,
              semPerigo ? "A avaliar" : `${NIVEL_PRIORIDADE[nivelPgr]}\n(provisória)`,
            ]);
          });
        });
        if (data.setores.length === 0) {
          fatoresValidos
            .filter((f) => !f.pendente && f.risco.nivel === nivel)
            .forEach((f) => {
              const mte = mteParaDim(f.dim.id, f.risco.nivel);
              const acoes = getRecomendacoesPorFaixa(f.dim.id, f.risco.nivel5);
              const acaoTxt = acoes.length
                ? acoes
                    .slice(0, 2)
                    .map((a) => "• " + a.titulo)
                    .join("\n")
                : "Monitorar";
              planoBody.push([
                data.empresaNome,
                mte.perigo,
                acaoTxt,
                NIVEL_PRAZO[nivel],
                NIVEL_PRIORIDADE[nivel],
              ]);
            });
        }
      });
      const temGruposPequenosPlano = data.setores.some((s) => gesAvaliacaoQualitativa(s.n));
      data.setores
        .filter((s) => gesAvaliacaoQualitativa(s.n))
        .forEach((s) => {
          planoAvaliar.push([
            rotuloGes(s),
            "Avaliação qualitativa em campo (< 3 resp.)",
            "• Observação das condições reais de trabalho, análise da atividade, controles existentes e escuta protegida",
            "Definir após avaliação em campo",
            "Avaliação qualitativa em campo",
          ]);
        });
      if (data.setores.length === 0)
        fatoresValidos
          .filter((f) => f.pendente && f.semEnquadramento === "nao_mapeado")
          .forEach((f) =>
            planoAvaliar.push([
              data.empresaNome,
              mteParaDim(f.dim.id).perigo,
              "• Identificar em campo o perigo e a consequência potencial; classificar pela matriz P×S só depois",
              "Após identificar o perigo em campo",
              "A avaliar",
            ]),
          );
      planoBody.push(...planoAvaliar);

      // Cinco colunas. Saíram quatro que não informavam nada:
      //   Item        — numeração decorativa; o GES já identifica a linha
      //   Responsável — o mesmo texto ("A definir pela empresa…") em TODAS as
      //                 linhas; dito uma vez no parágrafo acima
      //   Status      — "A iniciar" em todas; é campo de controle do plano da
      //                 empresa, que ainda nem foi pactuado
      //   Evid.       — "—" em todas; coluna vazia ocupando largura
      // O que sobrou cabe sem espremer: 110+96+169+70+70 = 515pt (a área útil
      // do A4 retrato: 595,28 − 80 de margens).
      autoTable(doc, {
        startY: y,
        head: [
          [
            "GES / Setores",
            "Fator a verificar",
            "Medidas sugeridas",
            "Prazo\nprovisório",
            "Prioridade\nprovisória",
          ],
        ],
        body: planoBody.length
          ? planoBody
          : [["—", "—", "Sem medidas quantitativas aplicáveis no recorte", "—", "—"]],
        headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8.5, halign: "center" },
        styles: { fontSize: 8.5, cellPadding: 5, valign: "top", overflow: "linebreak" },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          0: { cellWidth: 110, fontStyle: "bold" },
          1: { cellWidth: 96 },
          2: { cellWidth: 169 },
          3: { cellWidth: 70, halign: "center" },
          4: { cellWidth: 70, halign: "center", fontStyle: "bold" },
        },
        rowPageBreak: "avoid",
        didParseCell: colorirNivel(4, true),
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 12;
      if (temGruposPequenosPlano) {
        const listaPeqPlano = data.setores
          .filter((s) => gesAvaliacaoQualitativa(s.n))
          .map((s) => formatLabelGes(s.label).replace(/\n/g, " "))
          .join("; ");
        callout(
          `Providência geral — avaliação qualitativa em campo (grupos com menos de 3 respostas: ${listaPeqPlano}): realizar observação das condições reais de trabalho, análise da atividade, verificação das medidas de controle existentes e escuta protegida com as equipes, sem atribuição de escore individual do questionário nem criação de agrupamento fictício.`,
          ACCENT,
        );
      }
      if (planoBody.length) paragraph(NOTA_MEDIDAS_COLETIVAS, 8.5);
      y += 8;
    }

    // ============== 11. CONCLUSÃO TÉCNICA ==============
    sectionTitle("Conclusão Técnica");
    const nivelGeral: NivelRisco =
      data.contagemNiveis.Crítico > 0
        ? "Crítico"
        : data.contagemNiveis.Alto > 0
          ? "Alto"
          : data.contagemNiveis.Médio > 0
            ? "Médio"
            : "Baixo";

    paragraph(
      "O questionário psicossocial aplicado apontou questões organizacionais para aprofundamento, " +
        "alinhadas à nomenclatura do Guia de Fatores de Riscos Psicossociais do MTE. A seção 09 traz " +
        "uma classificação PROVISÓRIA (P × S) de cada GES; a identificação definitiva dos perigos e a " +
        "confirmação de P e S para o GRO/PGR (NR-01) e a NR-17 dependem da avaliação das atividades " +
        "reais, da exposição e dos controles em campo.",
    );

    const totalCad = data.gesCadastrados.length;
    const totalAva = data.gesAvaliados.length;
    const totalSem = data.gesSemAvaliacao.length;

    if (opts.contextoReavaliacao) {
      const setores = opts.contextoReavaliacao.setoresEscopo;
      const setoresTxt =
        setores.length > 1
          ? `${setores.slice(0, -1).join(", ")} e ${setores[setores.length - 1]}`
          : (setores[0] ?? "GES selecionados");
      callout(
        `A empresa ${data.empresaNome} teve ${data.totalRespostas} respostas válidas nesta Reavaliação Setorial Complementar, ` +
          `distribuídas nos GES selecionados: ${setoresTxt}. A presente AEP representa exclusivamente o recorte da ` +
          `reavaliação setorial, não substituindo a avaliação geral anterior da empresa.`,
        NIVEL_COR[nivelGeral],
      );
      paragraph(
        "Os achados devem ser interpretados apenas para os setores/GES reavaliados, considerando o período, a amostra e o escopo complementar da nova coleta.",
      );
    } else if (somenteAvaliados) {
      callout(
        temGesSigiloP2
          ? `A empresa ${data.empresaNome} concluiu a coleta psicossocial deste ciclo (${gesAvaVisiveis.length} grupo(s) com amostra representativa e ${gesPequenosNomes.length} grupo(s) direcionado(s) para avaliação qualitativa em campo; totais omitidos por sigilo individual). ` +
              `A presente AEP subsidia o Inventário de Riscos do PGR e o Plano de Ação após validação ocupacional em campo.`
          : `A empresa ${data.empresaNome} teve ${data.totalRespostas} respostas válidas distribuídas em ${totalAva} GES avaliados neste ciclo. ` +
              `A presente AEP contempla todos os GES participantes e subsidia o Inventário de Riscos do PGR e o Plano de Ação após validação das medidas de controle em campo.`,
        NIVEL_COR[nivelGeral],
      );
      paragraph(
        "A avaliação deve ser revista em mudanças significativas ou no ciclo anual do PGR, conforme NR-01.",
      );
    } else {
      callout(
        `A empresa ${data.empresaNome} possui ${totalCad} GES cadastrados. ` +
          `Nesta avaliação foram obtidas ${data.totalRespostas} respostas válidas em ${totalAva} GES avaliados. ` +
          (totalSem > 0
            ? `Os ${totalSem} GES sem respostas foram mantidos no relatório como cadastrados, ` +
              `porém não compõem o cálculo de risco psicossocial deste ciclo.`
            : `Todos os GES cadastrados foram avaliados neste ciclo.`),
        NIVEL_COR[nivelGeral],
      );
      paragraph(
        "Os achados foram integrados ao Inventário de Riscos do PGR e ao Plano de Ação recomendado. " +
          "Os GES sem respostas neste ciclo devem ser priorizados na próxima aplicação ou ter a ausência " +
          "de participantes formalmente justificada. A avaliação deve ser revista em mudanças significativas " +
          "ou no ciclo anual do PGR, conforme NR-01.",
      );
    }

    // Conteúdo mínimo do inventário (NR-01, 1.5.7.3.2 — Guia MTE, p. 13):
    // o que este relatório traz e o que o responsável técnico completa em campo.
    subTitle("Conteúdo mínimo do inventário de riscos (NR-01, subitem 1.5.7.3.2)");
    const itensMin = conteudoMinimoInventario({
      temControlesInformados: controlesAplicadosCount > 0,
    });
    const COR_SITUACAO: Record<string, [number, number, number]> = {
      Atendido: [21, 128, 61],
      Parcial: [180, 83, 9],
      Provisório: [180, 83, 9],
      Pendente: [185, 28, 28],
    };
    ensure(60);
    autoTable(doc, {
      startY: y,
      head: [["Item", "Conteúdo exigido", "Situação", "Onde está / o que falta"]],
      body: itensMin.map((i) => [i.item, i.conteudo, i.situacao, i.onde]),
      headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8, halign: "center" },
      styles: { fontSize: 8, cellPadding: 3, valign: "top", overflow: "linebreak" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { cellWidth: 30, halign: "center", fontStyle: "bold" },
        1: { cellWidth: 150 },
        2: { cellWidth: 62, fontStyle: "bold" },
        3: {},
      },
      margin: { left: margin, right: margin },
      didParseCell: (d: any) => {
        if (d.section === "body" && d.column.index === 2) {
          const c = COR_SITUACAO[String(d.cell.raw)];
          if (c) d.cell.styles.textColor = c;
        }
      },
    });
    y = (doc as any).lastAutoTable.finalY + 12;

    // Notas de conformidade adicionais (participação e caráter preliminar)
    paragraph(
      "Participação dos trabalhadores / CIPA na análise: a lógica participativa do GRO/PGR pressupõe " +
        "envolvimento da CIPA (ou representantes dos trabalhadores) na análise dos resultados, na " +
        "priorização das ações e no acompanhamento das medidas de controle. A empresa deve registrar " +
        "formalmente essa participação na devolutiva técnica.",
    );
    paragraph(
      "O presente relatório possui caráter técnico-preliminar quando houver controles, responsáveis " +
        "ou evidências pendentes de validação pela empresa em campo. A consolidação final integra-se ao " +
        "Inventário de Riscos e ao Plano de Ação do PGR após a devolutiva técnica.",
    );

    // ----- Assinaturas: responsável técnico e empresa -----
    // Duas colunas lado a lado. A AEP é ELABORADA pelo responsável técnico e
    // RECEBIDA pela empresa: a devolutiva técnica, a definição dos controles,
    // os prazos, os responsáveis formais e o registro da participação da CIPA
    // são obrigações dela — todas citadas nos parágrafos acima. Sem a
    // assinatura de ciência o documento não registra que a organização tomou
    // conhecimento do que lhe cabe fazer.
    {
      const rt = data.responsavelTec;
      const nome = (rt?.nome || data.responsavelTecnico || "").trim();
      const form = (rt?.formacao || (data.empresa as any)?.resp_formacao || "").trim();
      const reg = (rt?.registro || (data.empresa as any)?.resp_registro || "").trim();
      const cargo = (rt?.cargo || (data.empresa as any)?.responsavel_cargo || "")
        .trim()
        .replace(/Segurnça/gi, "Segurança")
        .replace(/Seguranca/g, "Segurança");
      const e2 = data.empresa;
      const razaoEmp = String(
        (e2 as any)?.razao_social ?? e2?.nome ?? data.empresaNome ?? "",
      ).trim();

      ensure(150);
      y += 24;
      const lineY = y + 30;
      // Duas colunas separadas por 40pt de calha.
      const larg = (pageW - margin * 2 - 40) / 2;
      const cx1 = margin + larg / 2;
      const cx2 = margin + larg + 40 + larg / 2;

      doc.setDrawColor(120, 120, 120);
      doc.setLineWidth(0.5);
      doc.line(margin, lineY, margin + larg, lineY);
      doc.line(margin + larg + 40, lineY, pageW - margin, lineY);

      // Esquerda: quem elaborou (posicionamento dinâmico para evitar sobreposição em nomes longos).
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      rgb(PRIMARY);
      const nomeLines = doc.splitTextToSize(nome || "Responsável Técnico", larg);
      doc.text(nomeLines, cx1, lineY + 14, { align: "center" });
      let ly1 = lineY + 14 + nomeLines.length * 12;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      rgb([60, 60, 60]);
      const linha2 = [form, reg].filter(Boolean).join(" — ") || "Formação / Registro Profissional";
      const l2Lines = doc.splitTextToSize(linha2, larg);
      doc.text(l2Lines, cx1, ly1, { align: "center" });
      ly1 += l2Lines.length * 11;
      if (cargo) {
        const cargoLines = doc.splitTextToSize(cargo, larg);
        doc.text(cargoLines, cx1, ly1, { align: "center" });
        ly1 += cargoLines.length * 11;
      }
      doc.text("Responsável técnico — elaboração", cx1, ly1 + 2, { align: "center" });

      // Direita: quem toma ciência (posicionamento dinâmico).
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      rgb(PRIMARY);
      const empLines = doc.splitTextToSize(razaoEmp || "Empresa", larg);
      doc.text(empLines, cx2, lineY + 14, { align: "center" });
      let ly2 = lineY + 14 + empLines.length * 12;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      rgb([60, 60, 60]);
      doc.text("Nome e cargo do representante", cx2, ly2, { align: "center" });
      ly2 += 14;
      doc.text("Empresa — ciência e recebimento", cx2, ly2, { align: "center" });

      y = Math.max(ly1, ly2) + 18;
    }

    // ============== 12. ANEXOS ==============
    if (incluirAnexos) {
      sectionTitle("Anexos");

      subTitle("Anexo I — Mapeamento técnico dos domínios do questionário aos fatores do Guia MTE");
      paragraph(
        "Catálogo completo dos 13 fatores de risco psicossocial do Guia MTE (colunas 'Perigo (fator de risco)' e 'Possível consequência'). A listagem abaixo representa o catálogo normativo de referência — não significa que todos os 13 fatores tenham sido medidos pelas perguntas deste instrumento.",
      );
      paragraph(
        "A coluna 'Domínio do questionário aplicado' indica qual domínio do instrumento efetivamente aplicado pode enquadrar cada fator ('Não contemplado' quando nenhum); 'Agente / Situação' descreve a correspondência conceitual adotada pelo método; o enquadramento efetivo de cada domínio no Inventário exige validação técnica entre os itens realmente aplicados e as condições observadas em campo. " +
          `No caso de Interface trabalho-indivíduo em sobrecarga, o enquadramento exige itens de interferência do trabalho na vida pessoal (${ITENS_INTERFACE_SOBRECARGA.map((i) => `"${i.texto}"`).join("; ")}).`,
        8.5,
      );
      // Domínios do questionário aplicado (não nomes genéricos do método).
      const dominiosPorFator = dominiosDoInstrumentoPorFator(data.fatoresGerais.map((f) => f.dim));
      autoTable(doc, {
        startY: y,
        head: [
          [
            "Domínio do questionário aplicado",
            "Agente / Situação",
            "Perigo (fator de risco)",
            "Possível consequência (Guia MTE)",
          ],
        ],
        body: MTE_MAPA.map((m) => {
          const doms = dominiosPorFator.get(m.perigo) ?? [];
          return [
            doms.length ? doms.join("; ") : NAO_CONTEMPLADO,
            m.agente,
            m.perigo,
            m.consequencia,
          ];
        }),
        headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8, halign: "center" },
        styles: { fontSize: 8, cellPadding: 4, valign: "top" },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          0: { fontStyle: "bold", cellWidth: 110 },
          1: { cellWidth: 140 },
          2: { fontStyle: "bold", cellWidth: 130 },
          3: { cellWidth: 95 },
        },
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 18;

      if (y + 180 > pageH - 60) {
        doc.addPage();
        y = margin + 30;
      }
      subTitle("Anexo II — Referências metodológicas para avaliação da severidade (S)");
      paragraph(
        "Os níveis de severidade (S) abaixo são referências metodológicas do PSICOSAFETY associadas às consequências potenciais do Guia MTE — não constituem classificação atribuída ao caso enquanto a avaliação ocupacional em campo estiver pendente. Cabe ao responsável técnico confirmar ou ajustar S conforme o perigo e a consequência efetivamente identificados em campo, registrando no PGR. " +
          NOTA_SEPARACAO_P_S,
      );
      autoTable(doc, {
        startY: y,
        head: [
          [
            "Domínio avaliado",
            "Perigo relacionado",
            "Possível consequência",
            "Referência (S)",
            "Justificativa técnica",
            "Critério de revisão",
          ],
        ],
        body: data.fundamentacaoSeveridade.map((f) => [
          f.dominio,
          f.perigo,
          f.consequencia,
          f.nivelEscala,
          f.justificativa + (f.tratamentoDort ? " DORT: ver nota abaixo." : ""),
          f.criterioRevisao,
        ]),
        headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8, halign: "center" },
        styles: { fontSize: 7.5, cellPadding: 3.5, valign: "top" },
        rowPageBreak: "avoid",
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          0: { fontStyle: "bold", cellWidth: 74 },
          1: { cellWidth: 68 },
          2: { cellWidth: 62 },
          3: { halign: "center", fontStyle: "bold", cellWidth: 54 },
          4: { cellWidth: 126 },
          5: {},
        },
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 12;
      if (data.fundamentacaoSeveridade.some((f) => f.tratamentoDort)) {
        paragraph(`Nota sobre DORT: ${NOTA_DORT}`, 8.5);
      }

      subTitle("Anexo III — Base normativa");
      bullets([
        "NR-01 — Disposições Gerais e Gerenciamento de Riscos Ocupacionais (GRO/PGR), com a redação da Portaria MTE nº 1.419, de 27 de agosto de 2024.",
        "NR-17 — Ergonomia.",
        "Guia de informações sobre os Fatores de Riscos Psicossociais Relacionados ao Trabalho — MTE, Brasília, 2025.",
        "Lei nº 14.457/2022 — CIPA e prevenção do assédio.",
        "COPSOQ III — Copenhagen Psychosocial Questionnaire: referência para os domínios do questionário aplicado (os itens são próprios).",
      ]);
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
          for (const k of Object.keys(paginaDaSecao)) {
            if (paginaDaSecao[+k] > p) paginaDaSecao[+k] -= 1;
          }
          if (paginaSumario > p) paginaSumario -= 1;
        }
      }
    }

    // ============== Cabeçalho/rodapé ==============
    const pages = doc.getNumberOfPages();

    // Números de página no sumário (calculados depois de montar o documento).
    if (paginaSumario > 0) {
      doc.setPage(paginaSumario);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      rgb(PRIMARY);
      linhasSumarioY.forEach((ly, i) => {
        const pg = paginaDaSecao[i + 1];
        if (ly && pg) doc.text(String(pg), pageW - margin - 4, ly, { align: "right" });
      });
    }

    for (let p = 2; p <= pages; p++) {
      doc.setPage(p);
      // Dimensões DA PÁGINA: a seção 09 é em paisagem, e com as medidas do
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
    console.log(
      "[AUDITORIA-CONTROLES] resumo — mapa:",
      opts.controlesMap?.size ?? 0,
      "lookups:",
      controlesLookupCount,
      "controles_aplicados_pdf:",
      controlesAplicadosCount,
    );
    if ((opts.controlesMap?.size ?? 0) > 0 && controlesAplicadosCount === 0) {
      console.warn(
        "[AUDITORIA-CONTROLES] ⚠️ Existem controles cadastrados, mas nenhum casou com um GES/domínio do Inventário.",
        "Verifique se o Domínio COPSOQ do controle bate com a dimensão do fator principal do GES.",
      );
    }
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
