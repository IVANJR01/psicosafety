// =====================================================================
// AEP — AVALIAÇÃO ERGONÔMICA PRELIMINAR
// FOCO: RISCOS PSICOSSOCIAIS (NR-01 / NR-17)
// Estrutura técnico-legal premium — 13 seções
// Lógica: COPSOQBR → Agente/Situação → Perigo → Consequência (Guia MTE) →
//          Prob × Sev → Nível → Inventário PGR → Plano de Ação
// =====================================================================

import { carregarJsPdf } from "@/lib/pdf-loader";
import { toast } from "sonner";
import {
  NOTA_MEDIDAS_COLETIVAS,
  getRecomendacoesPorCriticidade,
  getRecomendacoesPorFaixa,
} from "@/lib/recomendacoes";
import { DIMENSIONS, FONTES_EXPOSICAO_OFENSIVOS } from "@/lib/copsoq";
import { textoContagemRelatorio } from "@/lib/versoes-respostas";
import {
  type AepDataset,
  type LinhaFator,
  type NivelRisco,
  type Nivel5,
  classificarRisco,
  consequenciaSemDortAutomatico,
  nivel5FromValor,
  NIVEL5_COR,
  NIVEL5_FILL,
  NIVEL5_FAIXA,
  mteParaDim,
  mteParaDimensao,
  dimIdParaPerigoMte,
  ITENS_INTERFACE_SOBRECARGA,
  MTE_MAPA,
  assertAgrupamentoGesAplicado,
  gesAvaliacaoQualitativa,
  suprimirSubgruposFuncoes,
  notaAmostraReduzida,
  NOTA_SEPARACAO_P_S,
  NOTA_DORT,
} from "./aep-data";
import { ESCALA_SEVERIDADE } from "@/lib/risco-matriz";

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
    const incluirAnexos = opts.incluirAnexos ?? false;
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
      if (!data.avaliacaoEmCampoConcluida) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10);
        rgb([180, 83, 9]);
        doc.text("DOCUMENTO PRELIMINAR — PENDENTE DE AVALIAÇÃO EM CAMPO", centro, 452, {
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
      data.avaliacaoEmCampoConcluida
        ? "Avaliação Ergonômica Preliminar  •  Conforme NR-01, NR-17 e Guia MTE"
        : "PRELIMINAR (Triagem — Pendente de Avaliação em Campo)  •  NR-01 / NR-17 / Guia MTE",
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
            ? `GES ${String(s.ges).replace(/^ges\s*/i, "").trim().padStart(2, "0")}`
            : s.label
          ).toUpperCase(),
        ),
    );
    const gesAvaBase =
      data.gesAvaliados.length > 0
        ? data.gesAvaliados
        : data.setores.map((s) => ({
            ges: s.ges ?? "",
            gesFormatado: (s.ges
              ? `GES ${String(s.ges).replace(/^ges\s*/i, "").trim().padStart(2, "0")}`
              : s.label
            ).toUpperCase(),
            label: formatLabelGes(s.label).replace(/\n/g, " "),
            setores: [{ setor: s.setor, avaliado: true }],
            avaliado: true,
            totalRespostas: s.n,
          }));
    const gesAvaVisiveis = gesAvaBase.filter((g) =>
      gesRepFormatados.has(g.gesFormatado.toUpperCase()),
    );
    const gesPequenosNomes = data.setores
      .filter((s) => gesAvaliacaoQualitativa(s.n))
      .map((s) => formatLabelGes(s.label).replace(/\n/g, " "));
    const temGesSigiloP2 = gesPequenosNomes.length > 0 || gesAvaBase.length > gesAvaVisiveis.length;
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
    const trabAbr = tt.abrangidos ?? null;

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
      String(data.totalRespostas),
    ]);
    const vq = data.versaoQuestionario;
    if (vq) {
      linhasEmpresa.push(["Versão do questionário avaliada", vq.nome]);
      linhasEmpresa.push([
        "Respostas do recorte",
        textoContagemRelatorio(vq.contagem),
      ]);
    }
    if (!somenteAvaliados) {
      if (trabAbr !== null && trabAbr !== undefined) {
        linhasEmpresa.push(["Trabalhadores abrangidos pelos GES avaliados", String(trabAbr)]);
      }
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
    y = (doc as any).lastAutoTable.finalY + 16;

    // ============== 02. METODOLOGIA E PARTICIPAÇÃO (NR-17, item 17.3.8) ==============
    sectionTitle("Metodologia e Participação dos Trabalhadores");
    paragraph(
      "A Avaliação Ergonômica Preliminar (AEP) integra as ações de identificação, reconhecimento e avaliação " +
        "dos riscos ocupacionais conforme NR-01 (GRO/PGR) e NR-17. O questionário é apenas um instrumento auxiliar " +
        "de triagem e não substitui a avaliação das condições reais de trabalho nem produz diagnóstico clínico ou ocupacional automático.",
    );
    const textoParticipacao = (() => {
      const p = data.participacaoTrabalhadores;
      if (!p) {
        return "PENDENTE de registro formal em campo (NR-17, item 17.3.8): informar método, data, atividade/setor, grupo consultado e síntese da participação, sem expor respostas individuais.";
      }
      if (typeof p === "string") {
        return p.trim()
          ? p.trim()
          : "PENDENTE de registro formal em campo (NR-17, item 17.3.8): informar método, data, atividade/setor, grupo consultado e síntese da participação, sem expor respostas individuais.";
      }
      return `Método: ${p.metodo} | Data: ${p.data} | Atividade/Setor: ${p.atividadeOuSetor} | Grupo consultado: ${p.grupoConsultado} | Síntese: ${p.sintese}`;
    })();
    paragraph(`Participação dos trabalhadores (NR-17, item 17.3.8): ${textoParticipacao}`, 9.5);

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

    if (data.distribuicaoCopsoqIIBrGeral) {
      paragraph(
        "Instrumento aplicado: COPSOQ II-Br (40 itens, 23 dimensões operacionais e 7 domínios — Gonçalves, 2019; Gonçalves et al., 2021; Sato et al., 2026), com respostas anônimas e tratamento coletivo (sem diagnóstico clínico individual; itens ausentes não são substituídos por zero).",
        9.5,
      );
    } else {
      const qtdPerguntas =
        data.totalPerguntasEstrutura && data.totalPerguntasEstrutura > 0
          ? data.totalPerguntasEstrutura
          : DIMENSIONS.reduce((n, d) => n + d.questions.length, 0);
      const detalheRespondidos =
        data.codigosRespondidosCount && data.codigosRespondidosCount !== qtdPerguntas
          ? ` (${data.codigosRespondidosCount} códigos com respostas no recorte — nem todas as perguntas cadastradas possuem respostas nesta coleta)`
          : "";
      paragraph(
        `Instrumento e tratamento: questionário com ${qtdPerguntas} perguntas cadastradas na versão avaliada${detalheRespondidos}. Os percentuais calculados são indicadores internos de triagem para investigar situações em campo — NÃO constituem classificação oficial de risco do MTE, Probabilidade (P) ou diagnóstico ocupacional. A avaliação definitiva exige observação das condições reais (organização do trabalho, tempo, ritmo, conteúdo das tarefas, instrumentos e aspectos cognitivos) e integração ao PGR.`,
        9.5,
      );
    }
    paragraph(
      "Amostra reduzida (< 3 respostas) e sigilo: a NR-01, a NR-17 e o Guia MTE não estabelecem quantidade mínima de 3 respostas para cálculo ou apresentação de resultados. Grupos com 1 ou 2 respostas têm seus indicadores calculados normalmente com observação técnica sobre a limitação da amostra (sem expor identidade ou respostas individuais); a avaliação complementar em campo é recomendada como boa prática técnica.",
      9.5,
    );

    // ---- Fatores lançados no Inventário / Plano por GES ----
    // Saúde e bem-estar (descritivo) e Interface (enquadramento pendente)
    // ficam somente na seção 06 e não entram no Inventário nem no Plano.
    const rotuloGes = (st: (typeof data.setores)[number]) => formatLabelGes(st.label);
    const fatoresDoInventario = (st: (typeof data.setores)[number]) => {
      // Inclui todos os fatores mapeados e respondidos do GES (mantendo o de
      // maior criticidade / confirmado primeiro e evitando duplicidade de perigo)
      // e os domínios não mapeados ("avaliação técnica pendente"). Indicadores
      // descritivos (Saúde e bem-estar) e sem itens correspondentes ficam só na seção 06.
      const ordenados = st.fatores
        .filter((f) => f.n > 0 && !f.pendente)
        .sort((a, b) => {
          if (st.fatorPrincipal && a.dim.id === st.fatorPrincipal.dim.id) return -1;
          if (st.fatorPrincipal && b.dim.id === st.fatorPrincipal.dim.id) return 1;
          return (
            (b.riscoConfirmado?.valor ?? 0) - (a.riscoConfirmado?.valor ?? 0) ||
            b.scorePct - a.scorePct
          );
        });
      const perigosVistos = new Set<string>();
      const mapeados = ordenados.filter((f) => {
        const chavePerigo = mteParaDimensao(f.dim).perigo.trim().toLowerCase();
        if (perigosVistos.has(chavePerigo)) return false;
        perigosVistos.add(chavePerigo);
        return true;
      });
      const pendentes = st.fatores.filter(
        (f) => f.n > 0 && f.semEnquadramento === "nao_mapeado",
      );
      return [...mapeados, ...pendentes];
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
      const setoresMicroEfetivo = data.setores.filter((s) => s.microEfetivo);
      const setoresBaixaParticipacao = data.setores.filter(
        (s) => !gesAvaliacaoQualitativa(s.n) && s.baixaParticipacao,
      );
      let teveSupressaoSubgrupo = false;
      const gheBody: any[] = data.setores.map((s) => {
        const cadTrab =
          s.trabalhadoresCadastrados !== null && s.trabalhadoresCadastrados > 0
            ? String(s.trabalhadoresCadastrados)
            : "Não inform.";
        if (s.n === 0) {
          return [
            formatLabelGes(s.label),
            s.microEfetivo
              ? "Sem respostas no questionário (0) — GES com 1–2 trab.; avaliação por observação, atividade e diálogo"
              : "Sem respostas no questionário (0) — avaliação fundamentada por evidências de campo",
            cadTrab,
            "0",
            s.trabalhadoresCadastrados ? "0%" : "—",
          ];
        }
        if (gesAvaliacaoQualitativa(s.n)) {
          const supPeq = suprimirSubgruposFuncoes(s.funcoes);
          if (supPeq.teveSupressao) teveSupressaoSubgrupo = true;
          const partPctPeq =
            s.participacaoPct !== null
              ? `${s.participacaoPct}%${s.baixaParticipacao ? " (baixa)" : ""}`
              : "—";
          return [
            formatLabelGes(s.label),
            `${supPeq.linhasExibicao.join("\n") || "Função(ões) omitida(s) por sigilo"} (amostra reduzida: ${s.n} resp.; interpretar com cautela)`,
            cadTrab,
            String(s.n),
            partPctPeq,
          ];
        }
        const sup = suprimirSubgruposFuncoes(s.funcoes);
        if (sup.teveSupressao) teveSupressaoSubgrupo = true;
        const partPct =
          s.participacaoPct !== null
            ? `${s.participacaoPct}%${s.baixaParticipacao ? " (baixa)" : ""}`
            : "—";
        return [
          formatLabelGes(s.label),
          sup.linhasExibicao.join("\n") || "—",
          cadTrab,
          String(s.n),
          partPct,
        ];
      });
      if (gheBody.length > 0) {
        autoTable(doc, {
          startY: y,
          head: [["GES / Setores", "Funções avaliadas", "Trab.\ncadast.", "Resp.\nválidas", "Particip."]],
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
            0: { fontStyle: "bold", cellWidth: 145, halign: "left" },
            1: { cellWidth: 225 },
            2: { halign: "center", cellWidth: 55 },
            3: { halign: "center", cellWidth: 45 },
            4: { halign: "center", cellWidth: 45 },
          },
          margin: { left: margin, right: margin },
        });
        y = (doc as any).lastAutoTable.finalY + 14;
      }

      const listaPequenos = setoresPequenos
        .map((s) => formatLabelGes(s.label).replace(/\n/g, " "))
        .join("; ");
      const listaMicro = setoresMicroEfetivo
        .map((s) => formatLabelGes(s.label).replace(/\n/g, " "))
        .join("; ");
      const listaBaixa = setoresBaixaParticipacao
        .map(
          (s) =>
            `${formatLabelGes(s.label).replace(/\n/g, " ")} (${s.participacaoPct}%)`,
        )
        .join("; ");
      paragraph(
        'Observação: a coluna "Trab. cadast." apresenta apenas o total formalmente cadastrado quando disponível (nunca substituído por "Resp. válidas"). ' +
          '"Resp. válidas" e "Particip." referem-se exclusivamente ao questionário.' +
          (setoresPequenos.length > 0
            ? ` Grupos com < 3 respostas no questionário (sigilo preservado, sem bloqueio à avaliação ocupacional por evidências de campo): ${listaPequenos}.`
            : "") +
          (setoresMicroEfetivo.length > 0
            ? ` GES com apenas 1 ou 2 trabalhadores (${listaMicro}): priorizar observação das condições de trabalho, análise da atividade e diálogo com os trabalhadores.`
            : "") +
          (setoresBaixaParticipacao.length > 0
            ? ` Advertência metodológica interna — baixa participação no questionário (< 50%, parâmetro interno do método, não exigido pelo MTE): ${listaBaixa} — resultados com representatividade limitada; recomenda-se complementação em campo (não bloqueia a avaliação ocupacional).`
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

    // ============== 06. ETAPA 1 — RESULTADOS DO QUESTIONÁRIO ==============
    sectionTitle("Etapa 1 — Resultados do Questionário Psicossocial");
    paragraph(
      "Consolidação exclusiva dos indicadores internos do questionário por domínio (triagem inicial para " +
        "investigação em campo). Não representa probabilidade ocupacional (P), severidade (S) ou nível " +
        "de risco PGR. Saúde e bem-estar, satisfação geral (i1) e canal seguro (of6) são indicadores " +
        "complementares descritivos e não constituem perigos ocupacionais.",
    );

    const fatoresValidos = data.fatoresGerais.filter((f) => f.n > 0);

    const leituraPreventivaPorDim: Record<string, string> = {
      demandas:
        "Indica atenção para sobrecarga, pressão, múltiplas tarefas e ritmo intenso de trabalho.",
      organizacao:
        "Indica atenção para autonomia, controle da tarefa, clareza de papéis e organização do trabalho.",
      relacoes:
        "Indica atenção para relações interpessoais, comunicação, apoio da liderança e clima da equipe.",
      interface:
        "Indica atenção para o equilíbrio entre trabalho e vida pessoal e a interferência do trabalho no tempo pessoal.",
      saude:
        "Indicador descritivo da percepção coletiva de bem-estar; não constitui diagnóstico clínico nem perigo ocupacional.",
      ofensivos:
        "Indica atenção para situações de assédio moral, sexual, humilhação, intimidação ou discriminação.",
      seguranca:
        "Indica atenção para percepção de insegurança ocupacional, falhas de comunicação preventiva e confiança nas condições de trabalho.",
      reconhecimento:
        "Indica atenção para reconhecimento profissional, justiça organizacional, valorização e feedback.",
    };

      const resultadoBody = fatoresValidos.length
        ? fatoresValidos.map((f) => {
            const leitura =
              leituraPreventivaPorDim[f.dim.id] ??
              "Consolidação da percepção coletiva dos trabalhadores para este domínio psicossocial.";
            return [f.dim.title, `${f.scorePct}%`, leitura];
          })
        : [["—", "—", "—"]];

    if (data.distribuicaoCopsoqIIBrGeral) {
      const dist = data.distribuicaoCopsoqIIBrGeral;
      subTitle("Distribuição coletiva COPSOQ II-Br — Tabela 1 / Figura 1 (Sato et al., 2026)");
      autoTable(doc, {
        startY: y,
        head: [["Dimensão COPSOQ II-Br", "Válidos", "Seguro (%)", "Atenção (%)", "Risco (%)"]],
        body: dist.distribuicaoDimensoes.map((d) => [
          `${d.numero}. ${d.titulo}`,
          String(d.nValidos),
          d.nValidos > 0 ? `${d.pctSeguro}%` : "—",
          !d.temCategoriaAtencao ? "—" : d.nValidos > 0 ? `${d.pctAtencao}%` : "—",
          d.nValidos > 0 ? `${d.pctRisco}%` : "—",
        ]),
        headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8, halign: "center" },
        styles: { fontSize: 8, cellPadding: 3 },
        columnStyles: {
          0: { fontStyle: "bold" },
          1: { halign: "center", cellWidth: 42 },
          2: { halign: "center", cellWidth: 62 },
          3: { halign: "center", cellWidth: 62 },
          4: { halign: "center", cellWidth: 62 },
        },
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 12;

      subTitle("Comportamentos ofensivos — registro protegido (sem semáforo)");
      autoTable(doc, {
        startY: y,
        head: [["Dimensão (Quadro 3)", "Respondidos", "Ocorrências", "Fontes assinaladas", "Classificação"]],
        body: dist.comportamentosOfensivos.map((o) => {
          const fontesResumo = Object.entries(o.porFonte)
            .filter(([, qtd]) => qtd > 0)
            .map(([k, qtd]) => {
              const rot = FONTES_EXPOSICAO_OFENSIVOS.find((f) => f.id === k)?.rotulo ?? k;
              return `${rot}: ${qtd}`;
            })
            .join("; ");
          return [
            `${o.numero}. ${o.titulo}`,
            String(o.nRespondidos),
            o.nRespondidos > 0 ? `${o.nOcorrencias} (${o.percentualExposicao}%)` : "—",
            fontesResumo || "Nenhuma ocorrência reportada",
            "Sem semáforo (suporte imediato)",
          ];
        }),
        headStyles: { fillColor: PRIMARY, textColor: 255, fontSize: 8, halign: "center" },
        styles: { fontSize: 8, cellPadding: 3 },
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 14;
    } else {
      autoTable(doc, {
        startY: y,
        head: [["Domínio do instrumento", "%", "Leitura técnica preventiva"]],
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
          0: { fontStyle: "bold", cellWidth: 115 },
          1: { halign: "center", cellWidth: 35, fontStyle: "bold" },
          2: { cellWidth: "auto" },
        },
        margin: { left: margin, right: margin },
      });

      y = (doc as any).lastAutoTable.finalY + 18;
    }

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

    const protetivos = data.fatoresProtetivos ?? [];
    if (protetivos.length > 0) {
      subTitle("Etapa 2 — Fatores Protetivos Percebidos no Questionário");
      autoTable(doc, {
        startY: y,
        head: [["Fator protetivo", "Favorabilidade", "Média (1–5)", "Percepção"]],
        body: protetivos.map((fp) => [
          fp.nome,
          `${fp.favorabilidadePct}%`,
          fp.media1a5.toFixed(2),
          fp.nivelPercepcao,
        ]),
        headStyles: { fillColor: PRIMARY, textColor: 255, fontSize: 8.5, halign: "center" },
        styles: { fontSize: 8.5, cellPadding: 4 },
        columnStyles: {
          0: { fontStyle: "bold" },
          1: { halign: "center", cellWidth: 72 },
          2: { halign: "center", cellWidth: 64 },
          3: { halign: "center", cellWidth: 120 },
        },
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 8;
      paragraph(
        `${protetivos[0].ressalva} Etapa 4 (Controles existentes) e Etapa 5 (Eficácia) devem ser verificadas em campo.`,
        8.5,
      );
    }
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





    // ============== AVALIAÇÃO PSICOSSOCIAL POR SETOR (RESUMO, QUADRO TÉCNICO E GES) ==============
    if (data.avaliacaoPorSetor && data.avaliacaoPorSetor.length > 0) {
      step("seção: Avaliação Psicossocial por Setor");
      doc.addPage("a4", "landscape");
      const lsW = doc.internal.pageSize.getWidth();
      const lsH = doc.internal.pageSize.getHeight();
      secCount += 1;
      const setNum = String(secCount).padStart(2, "0");
      fillRgb(ACCENT);
      doc.roundedRect(margin, 36, 38, 28, 4, 4, "F");
      rgb([255, 255, 255]);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text(setNum, margin + 19, 55, { align: "center" });
      rgb(PRIMARY);
      doc.setFontSize(13);
      doc.text("AVALIAÇÃO PSICOSSOCIAL POR SETOR", margin + 48, 55);
      doc.setDrawColor(ACCENT[0], ACCENT[1], ACCENT[2]);
      doc.setLineWidth(0.6);
      doc.line(margin, 68, lsW - margin, 68);
      doc.setLineWidth(0.2);

      let sy = 84;
      const ensureLs = (need: number) => {
        if (sy + need > lsH - 46) {
          doc.addPage("a4", "landscape");
          sy = 44;
        }
      };

      data.avaliacaoPorSetor.forEach((st, idx) => {
        if (idx > 0) {
          ensureLs(160);
          sy += 8;
        }

        // Cabeçalho institucional do Setor
        fillRgb(PRIMARY);
        doc.roundedRect(margin, sy, lsW - margin * 2, 26, 4, 4, "F");
        rgb([255, 255, 255]);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10.5);
        doc.text(`SETOR: ${st.setorNome.toUpperCase()}`, margin + 12, sy + 17);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        const infoDir =
          `Trab. vinculados: ${st.trabalhadoresVinculados ?? "Não inform."}  |  ` +
          `Participantes / Respostas: ${st.totalRespostas}  |  ` +
          `GES no setor: ${st.quantidadeGes}`;
        doc.text(infoDir, lsW - margin - 12, sy + 17, { align: "right" });
        sy += 34;

        // Resumo dos resultados do setor
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(45, 55, 72);
        const resumoPartes: string[] = [];
        if (st.maioresDominios.length > 0) {
          resumoPartes.push(
            `Maiores percentuais: ${st.maioresDominios.map((m) => `${m.titulo} (${m.pct}%)`).join(", ")}.`,
          );
        }
        if (st.dominiosAltos.length > 0) resumoPartes.push(`Altos (>=80%): ${st.dominiosAltos.join(", ")}.`);
        if (st.dominiosMedios.length > 0) resumoPartes.push(`Médios (50–79%): ${st.dominiosMedios.join(", ")}.`);
        if (st.dominiosBaixos.length > 0) resumoPartes.push(`Baixos (0–49%): ${st.dominiosBaixos.join(", ")}.`);
        if (st.indicadoresDescritivos.length > 0) {
          resumoPartes.push(
            `Indicadores descritivos (separados de perigos): ${st.indicadoresDescritivos
              .map((ind) => `${ind.titulo}${ind.pct !== null ? ` (${ind.pct}%)` : ""}`)
              .join(", ")}.`,
          );
        }
        if (st.motivoSemConsolidacao) resumoPartes.push(st.motivoSemConsolidacao);
        if (st.necessidadesAvaliacaoComplementar.length > 0) {
          resumoPartes.push(st.necessidadesAvaliacaoComplementar.join(" "));
        }
        const resumoLines = doc.splitTextToSize(resumoPartes.join(" "), lsW - margin * 2);
        ensureLs(resumoLines.length * 10 + 16);
        doc.text(resumoLines, margin, sy);
        sy += resumoLines.length * 10 + 6;

        // Quadro Técnico por Setor (9 colunas)
        autoTable(doc, {
          startY: sy,
          head: [
            [
              "DOMÍNIO",
              "CRITICIDADE",
              "TRIAGEM PSICOSSOCIAL",
              "AGENTE / SITUAÇÃO",
              "FATOR A VERIFICAR",
              "POSSÍVEL CONSEQUÊNCIA",
              "P OCUPACIONAL",
              "S",
              "P×S",
            ],
          ],
          body: st.quadroTecnico.map((q) => [
            q.dominio,
            q.criticidadePct !== null ? `${q.criticidadePct}%` : "—",
            q.triagemTexto,
            q.agenteSituacao,
            q.fatorVerificar,
            q.possivelConsequencia,
            q.pOcupacional,
            q.sReferencia,
            q.pxs,
          ]),
          headStyles: {
            fillColor: ACCENT,
            textColor: 255,
            fontSize: 7.5,
            halign: "center",
            valign: "middle",
            cellPadding: 3,
          },
          styles: { fontSize: 7.5, cellPadding: 3, valign: "top", overflow: "linebreak" },
          alternateRowStyles: { fillColor: [248, 250, 252] },
          columnStyles: {
            0: { cellWidth: 95, fontStyle: "bold" },
            1: { cellWidth: 52, halign: "center", fontStyle: "bold" },
            2: { cellWidth: 85, halign: "center" },
            3: { cellWidth: 130 },
            4: { cellWidth: 115, fontStyle: "bold" },
            5: { cellWidth: 95 },
            6: { cellWidth: 65, halign: "center" },
            7: { cellWidth: 55, halign: "center" },
            8: { cellWidth: 70, halign: "center" },
          },
          showHead: "everyPage",
          rowPageBreak: "avoid",
          margin: { left: margin, right: margin },
        });
        sy = (doc as any).lastAutoTable.finalY + 8;

        // Detalhamento dos GES dentro do setor
        if (st.gesVinculados.length > 0) {
          ensureLs(50);
          autoTable(doc, {
            startY: sy,
            head: [["GES / Subdivisão", "Respostas", "Resultados calculados por domínio", "Observação técnica"]],
            body: st.gesVinculados.map((g) => {
              const domTxt =
                g.totalRespostas === 0
                  ? "Sem respostas no questionário neste ciclo"
                  : g.fatores
                      .filter((f) => f.n > 0)
                      .map((f) => `${f.dim.title}: ${f.scorePct}%`)
                      .join(" · ") || "Sem domínios pontuáveis";
              const obsTxt =
                g.totalRespostas === 0
                  ? "Avaliação qualitativa das condições reais em campo."
                  : g.amostraReduzida
                    ? `Amostra reduzida (${g.totalRespostas} resp.): interpretar considerando a limitação da amostra.`
                    : "Amostra >= 3 respostas.";
              return [g.label, String(g.totalRespostas), domTxt, obsTxt];
            }),
            headStyles: { fillColor: PRIMARY, textColor: 255, fontSize: 7.5, halign: "center" },
            styles: { fontSize: 7.5, cellPadding: 3, valign: "top", overflow: "linebreak" },
            columnStyles: {
              0: { cellWidth: 180, fontStyle: "bold" },
              1: { cellWidth: 62, halign: "center", fontStyle: "bold" },
              2: { cellWidth: 360 },
              3: { cellWidth: 160 },
            },
            showHead: "everyPage",
            rowPageBreak: "avoid",
            margin: { left: margin, right: margin },
          });
          sy = (doc as any).lastAutoTable.finalY + 6;
        }

        // Interpretação técnica automática do setor
        const interpLines = doc.splitTextToSize(
          `Interpretação técnica (${st.setorNome}): ${st.interpretacaoTecnica}`,
          lsW - margin * 2,
        );
        ensureLs(interpLines.length * 10 + 10);
        doc.setFont("helvetica", "italic");
        doc.setFontSize(8.5);
        doc.setTextColor(30, 41, 59);
        doc.text(interpLines, margin, sy);
        sy += interpLines.length * 10 + 12;
      });
    }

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
    const formatarAvaliacaoConfirmada = (optsAv: {
      prob: number;
      sev: number;
      valor: number;
      nivel5: string;
      riscoSemControles?: { valor: number; nivel5: string } | null;
      riscoResidual?: { valor: number; nivel5: string } | null;
      eficaciaResumo?: string;
      justificativa?: string;
      responsavel?: string;
      dataAvaliacao?: string;
    }) => {
      const semCtrl = optsAv.riscoSemControles
        ? `\nSem controles: ${optsAv.riscoSemControles.valor} (${optsAv.riscoSemControles.nivel5})`
        : "";
      const residual = optsAv.riscoResidual
        ? `\nResidual: ${optsAv.riscoResidual.valor} (${optsAv.riscoResidual.nivel5})`
        : "";
      const efic = optsAv.eficaciaResumo ? `\nEficácia contr.: ${optsAv.eficaciaResumo}` : "";
      const just = optsAv.justificativa ? `\nJustif.: ${optsAv.justificativa}` : "";
      const meta = optsAv.responsavel
        ? `\nResp.: ${optsAv.responsavel}${optsAv.dataAvaliacao ? ` · ${optsAv.dataAvaliacao}` : ""}`
        : optsAv.dataAvaliacao
          ? `\nData: ${optsAv.dataAvaliacao}`
          : "";
      return `P${optsAv.prob} × S${optsAv.sev} = ${optsAv.valor} (${optsAv.nivel5})${semCtrl}${residual}${efic}${just}${meta}`;
    };
    const textoAvaliacaoFator = (fp: LinhaFator) => {
      if (fp.avaliacaoOcupacionalConfirmada && fp.prob !== null && fp.riscoConfirmado) {
        return formatarAvaliacaoConfirmada({
          prob: fp.prob,
          sev: fp.sev,
          valor: fp.riscoConfirmado.valor,
          nivel5: fp.riscoConfirmado.nivel5,
          riscoSemControles: fp.riscoSemControles ?? null,
          riscoResidual: fp.riscoResidual ?? null,
          eficaciaResumo: fp.eficaciaResumo,
          justificativa: fp.justificativa,
          responsavel: fp.responsavel,
          dataAvaliacao: fp.dataAvaliacao,
        });
      }
      return `Indicador interno do questionário: ${fp.scorePct}% (subsídio para investigação; não equivale a P ou risco MTE).\nAvaliação ocupacional (P×S): Pendente de verificação em campo.`;
    };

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
        const extrasCampo = s.riscosCampoExtras ?? [];
        if (s.n === 0) {
          const rotuloCelula = rotuloGes(s);
          extrasCampo.forEach((ex) => {
            invBody.push([
              rotuloCelula,
              protectWords(ex.perigo),
              protectWords(`Evidência em campo: ${ex.evidencias.join("; ")} — ${ex.agente}`),
              protectWords(ex.consequencia),
              protectWords(ex.controles),
              formatarAvaliacaoConfirmada({
                prob: ex.prob,
                sev: ex.sev,
                valor: ex.risco.valor,
                nivel5: ex.risco.nivel5,
                justificativa: ex.justificativa,
                responsavel: ex.responsavel,
                dataAvaliacao: ex.dataAvaliacao,
              }),
            ]);
          });
          const confirmadosDom = s.fatores.filter(
            (f) => f.avaliacaoOcupacionalConfirmada && f.prob !== null && f.riscoConfirmado,
          );
          confirmadosDom.forEach((fp) => {
            const mte = mteParaDimensao(fp.dim);
            const evTxt = fp.evidencias?.length
              ? `Evidência em campo: ${fp.evidencias.join("; ")}`
              : "Evidência técnica registrada em campo";
            invBody.push([
              rotuloCelula,
              protectWords(mte.perigo),
              protectWords(evTxt),
              protectWords(
              consequenciaSemDortAutomatico(
                mte.consequencia,
                Boolean(fp.avaliacaoOcupacionalConfirmada),
              ),
            ),
              protectWords(fp.controlesInformados ?? textoControleParaLinha(s.setor, fp.dim.id)),
              textoAvaliacaoFator(fp),
            ]);
          });
          if (extrasCampo.length === 0 && confirmadosDom.length === 0) {
            invBody.push([
              rotuloCelula,
              "Sem respostas no questionário — verificar condições reais em campo",
              "Sem respostas no questionário neste GES — registrar evidências de observação, entrevista ou análise da atividade.",
              "A definir conforme perigos identificados em campo",
              CONTROLE_PADRAO,
              "Sem respostas no questionário.\nSem classificação artificial de P, S ou P×S.",
            ]);
          }
          return;
        }

        const supInv = suprimirSubgruposFuncoes(s.funcoes);
        const funcoesTxt = s.n < 3 ? "" : supInv.nomesVisiveis.join(", ");
        const notaAmostra =
          s.n < 3
            ? `\n[Amostra reduzida: ${s.n} resp. — interpretar considerando a limitação da amostra]`
            : "";
        const gesAtivTxt = (funcoesTxt ? `${rotuloGes(s)}\n${funcoesTxt}` : rotuloGes(s)) + notaAmostra;

        const perigosEmitidosGes = new Set<string>();
        extrasCampo.forEach((ex) => {
          perigosEmitidosGes.add(ex.perigo.trim().toLowerCase());
          invBody.push([
            gesAtivTxt,
            protectWords(ex.perigo),
            protectWords(`Evidência em campo: ${ex.evidencias.join("; ")} — ${ex.agente}`),
            protectWords(ex.consequencia),
            protectWords(ex.controles),
            formatarAvaliacaoConfirmada({
              prob: ex.prob,
              sev: ex.sev,
              valor: ex.risco.valor,
              nivel5: ex.risco.nivel5,
              riscoSemControles: ex.riscoSemControles ?? null,
              riscoResidual: ex.riscoResidual ?? null,
              eficaciaResumo: ex.eficaciaResumo,
              justificativa: ex.justificativa,
              responsavel: ex.responsavel,
              dataAvaliacao: ex.dataAvaliacao,
            }),
          ]);
        });

        fatoresDoInventario(s).forEach((fp) => {
          const mte =
            fp.semEnquadramento === "nao_mapeado"
              ? mteParaDim(fp.dim.id, fp.riscoConfirmado?.nivel)
              : mteParaDimensao(fp.dim);
          const chaveP = mte.perigo.trim().toLowerCase();
          if (perigosEmitidosGes.has(chaveP)) return;
          perigosEmitidosGes.add(chaveP);
          const controleTxt =
            fp.controlesInformados ?? textoControleParaLinha(s.setor, fp.dim.id);
          const semPerigo = perigoNaoIdentificado(mte);
          const evidenciaTxt = fp.evidencias?.length
            ? `${mte.agente} (Evidências: ${fp.evidencias.join("; ")})`
            : `${mte.agente}${s.baixaParticipacao ? " [Indicador metodológico interno: baixa participação < 50% no questionário]" : ""}`;
          const avalTxt = semPerigo ? A_AVALIAR : textoAvaliacaoFator(fp);
          invBody.push([
            gesAtivTxt,
            protectWords(mte.perigo),
            protectWords(evidenciaTxt),
            protectWords(
              consequenciaSemDortAutomatico(
                mte.consequencia,
                Boolean(fp.avaliacaoOcupacionalConfirmada),
              ),
            ),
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
              ? mteParaDim(f.dim.id, f.riscoConfirmado?.nivel)
              : mteParaDimensao(f.dim);
          const semPerigo = perigoNaoIdentificado(mte);
          const avalTxt = semPerigo ? A_AVALIAR : textoAvaliacaoFator(f);
          invBody.push([
            protectWords(data.empresaNome),
            protectWords(mte.perigo),
            protectWords(mte.agente),
            protectWords(
              consequenciaSemDortAutomatico(
                mte.consequencia,
                Boolean(f.avaliacaoOcupacionalConfirmada),
              ),
            ),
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
    doc.text("ETAPA 2 E 3 — IDENTIFICAÇÃO DE PERIGOS E AVALIAÇÃO OCUPACIONAL (PGR)", margin + 48, 55);
    doc.setDrawColor(ACCENT[0], ACCENT[1], ACCENT[2]);
    doc.setLineWidth(0.6);
    doc.line(margin, 68, lwPageW - margin, 68);
    doc.setLineWidth(0.2);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(80, 80, 80);
    const introLines = doc.splitTextToSize(
      "Etapas 3 a 7 (Identificação de perigos, Controles existentes, Avaliação de eficácia, Probabilidade/Severidade e Classificação do Risco Sem Controles × Atual × Residual no GRO/PGR). A quantidade de respostas ao questionário não bloqueia a classificação quando sustentada por evidências de campo; grupos < 3 mantêm apenas o sigilo dos escores no documento público. Sem evidências suficientes, não se atribui P, S ou nível de risco artificial.",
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
          "Evidência / Indício identificado",
          "Possíveis danos",
          "Situação dos controles",
          "Avaliação",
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
      sectionTitle("Recomendações Preliminares para Verificação em Campo");
      paragraph(
        "As medidas abaixo são SUGESTÕES técnicas de verificação em campo, derivadas dos indícios apontados " +
          "pelo questionário em cada GES. Não são obrigações e não substituem a decisão da empresa: cabe à " +
          "organização, na devolutiva técnica, escolher as medidas que vai adotar e definir, para cada uma, o " +
          "responsável formal, a data prevista, a forma de acompanhamento e a evidência esperada (NR-01, item 1.5.5).",
      );
      paragraph(
        "Os prazos, responsáveis e prioridades definitivos devem ser definidos somente após a avaliação ocupacional fundamentada em campo (exigências reais da atividade, P, S e eficácia dos controles).",
      );

      const planoBody: any[] = [];
      // Linhas sem perigo identificado ("A avaliar") vão para o fim do plano:
      // não têm prioridade definida e não devem aparecer acima das que têm.
      const planoAvaliar: typeof planoBody = [];
      type PlanoItem = { ordemValor: number; scorePct: number; row: string[] };
      const planoItens: PlanoItem[] = [];
      const montarAcaoPlano = (fp: LinhaFator, semPerigo: boolean) => {
        if (semPerigo) {
          return "• Identificar em campo o perigo e a consequência potencial; classificar pela matriz P×S só depois";
        }
        if (fp.avaliacaoOcupacionalConfirmada && fp.riscoConfirmado) {
          const acoes = getRecomendacoesPorFaixa(fp.dim.id, fp.riscoConfirmado.nivel5);
          if (fp.riscoConfirmado.nivel5 === "TOLERÁVEL" || fp.riscoConfirmado.nivel5 === "TRIVIAL") {
            return "• Verificar autonomia e organização da atividade em campo";
          }
          return acoes.length
            ? acoes
                .slice(0, 2)
                .map((a) => "• " + a.titulo)
                .join("\n")
            : "• Verificar condições de trabalho e controles em campo";
        }
        if (fp.scorePct < 50) {
          const mtePerigo = mteParaDimensao(fp.dim).perigo;
          return fp.dim.id === "organizacao"
            ? "• Verificar autonomia e organização da atividade em campo"
            : `• Verificar em campo condições reais e controles para "${mtePerigo}"`;
        }
        const acoes = getRecomendacoesPorCriticidade(fp.dim.id, fp.scorePct);
        return acoes.length
          ? acoes
              .slice(0, 2)
              .map((a) => "• " + a.titulo)
              .join("\n")
          : "• Verificar condições de trabalho e controles em campo";
      };

      data.setores.forEach((s) => {
        const extrasCampo = s.riscosCampoExtras ?? [];
        extrasCampo.forEach((ex) => {
          const dimMatch = dimIdParaPerigoMte(ex.perigo);
          const acoes = dimMatch ? getRecomendacoesPorFaixa(dimMatch, ex.risco.nivel5) : [];
          if (ex.acoesPlano?.length) {
            ex.acoesPlano.forEach((ap) => {
              planoItens.push({
                ordemValor: ex.risco.valor,
                scorePct: 100,
                row: [
                  rotuloGes(s),
                  ex.perigo,
                  `• ${ap.medidaPreventiva}\nResp.: ${ap.responsavel} · Indic.: ${ap.indicador}\nSit.: ${ap.situacao}`,
                  ap.prazo || "Definir em campo",
                  ap.prioridade || NIVEL_PRIORIDADE[ex.risco.nivel],
                ],
              });
            });
            return;
          }
          const acaoTxt = ex.medidas?.length
            ? ex.medidas.map((m) => `• ${m}`).join("\n")
            : acoes.length
              ? acoes
                  .slice(0, 2)
                  .map((a) => "• " + a.titulo)
                  .join("\n")
              : `• Implementar e monitorar medidas de controle para "${ex.perigo}"`;
          planoItens.push({
            ordemValor: ex.risco.valor,
            scorePct: 100,
            row: [
              rotuloGes(s),
              ex.perigo,
              acaoTxt,
              NIVEL_PRAZO[ex.risco.nivel],
              NIVEL_PRIORIDADE[ex.risco.nivel],
            ],
          });
        });

        if (s.n === 0) {
          const confirmadosDom = s.fatores.filter(
            (f) => f.avaliacaoOcupacionalConfirmada && f.prob !== null && f.riscoConfirmado,
          );
          confirmadosDom.forEach((fp) => {
            const mte = mteParaDimensao(fp.dim);
            planoItens.push({
              ordemValor: fp.riscoConfirmado!.valor,
              scorePct: fp.scorePct,
              row: [
                rotuloGes(s),
                mte.perigo,
                montarAcaoPlano(fp, false),
                NIVEL_PRAZO[fp.riscoConfirmado!.nivel],
                NIVEL_PRIORIDADE[fp.riscoConfirmado!.nivel],
              ],
            });
          });
          return;
        }
        fatoresDoInventario(s).forEach((fp) => {
          const mte =
            fp.semEnquadramento === "nao_mapeado"
              ? mteParaDim(fp.dim.id, fp.riscoConfirmado?.nivel)
              : mteParaDimensao(fp.dim);
          const semPerigo = /perigo a identificar em campo/i.test(mte.perigo);
          const acaoBase = montarAcaoPlano(fp, semPerigo);
          const prazo = semPerigo
            ? "Após identificar o perigo em campo"
            : fp.avaliacaoOcupacionalConfirmada && fp.riscoConfirmado
              ? NIVEL_PRAZO[fp.riscoConfirmado.nivel]
              : "Definir após avaliação em campo";
          const prioridade = semPerigo
            ? "A avaliar"
            : fp.avaliacaoOcupacionalConfirmada && fp.riscoConfirmado
              ? NIVEL_PRIORIDADE[fp.riscoConfirmado.nivel]
              : "Pendente de avaliação ocupacional";
          const row = [rotuloGes(s), mte.perigo, acaoBase, prazo, prioridade];
          if (semPerigo) {
            planoAvaliar.push(row);
          } else {
            planoItens.push({
              ordemValor: fp.riscoConfirmado?.valor ?? 0,
              scorePct: fp.scorePct,
              row,
            });
          }
        });
      });

      if (data.setores.length === 0) {
        fatoresValidos
          .filter((f) => !f.pendente)
          .forEach((f) => {
            const mte = mteParaDim(f.dim.id, f.riscoConfirmado?.nivel);
            const acaoTxt = montarAcaoPlano(f, false);
            const prazo =
              f.avaliacaoOcupacionalConfirmada && f.riscoConfirmado
                ? NIVEL_PRAZO[f.riscoConfirmado.nivel]
                : "Definir após avaliação em campo";
            const prioridade =
              f.avaliacaoOcupacionalConfirmada && f.riscoConfirmado
                ? NIVEL_PRIORIDADE[f.riscoConfirmado.nivel]
                : "Pendente de avaliação ocupacional";
            planoItens.push({
              ordemValor: f.riscoConfirmado?.valor ?? 0,
              scorePct: f.scorePct,
              row: [data.empresaNome, mte.perigo, acaoTxt, prazo, prioridade],
            });
          });
      }

      planoItens
        .sort((a, b) => b.ordemValor - a.ordemValor || b.scorePct - a.scorePct)
        .forEach((item) => planoBody.push(item.row));
      const temGruposPequenosPlano = data.setores.some((s) => gesAvaliacaoQualitativa(s.n));
      data.setores
        .filter(
          (s) =>
            gesAvaliacaoQualitativa(s.n) &&
            (s.riscosCampoExtras ?? []).length === 0 &&
            !s.fatores.some((f) => f.avaliacaoOcupacionalConfirmada),
        )
        .forEach((s) => {
          planoAvaliar.push([
            rotuloGes(s),
            s.microEfetivo
              ? "Avaliação complementar (GES com 1–2 trabalhadores)"
              : "Avaliação complementar em campo (< 3 resp. no questionário)",
            s.microEfetivo
              ? "• Priorizar observação das condições de trabalho, análise da atividade e diálogo com os trabalhadores"
              : "• Observação das condições reais de trabalho, análise da atividade, controles existentes e escuta protegida",
            "Definir após avaliação em campo",
            "Complementar evidências em campo",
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
            "Prazo\nsugerido",
            "Prioridade\nsugerida",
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

    // ============== 11. ETAPA 9 — CONCLUSÃO TÉCNICA ==============
    sectionTitle("Conclusão e Responsabilidade Técnica");
    const temConfirmado =
      data.contagemNiveis.Crítico +
        data.contagemNiveis.Alto +
        data.contagemNiveis.Médio +
        data.contagemNiveis.Baixo >
      0;
    const nivelGeral: NivelRisco = temConfirmado
      ? data.contagemNiveis.Crítico > 0
        ? "Crítico"
        : data.contagemNiveis.Alto > 0
          ? "Alto"
          : data.contagemNiveis.Médio > 0
            ? "Médio"
            : "Baixo"
      : data.fatoresGerais.some((f) => f.n > 0 && !f.pendente && f.classifPsico === "Alto")
        ? "Alto"
        : data.fatoresGerais.some((f) => f.n > 0 && !f.pendente && f.classifPsico === "Médio")
          ? "Médio"
          : "Baixo";

    paragraph(
      "O questionário psicossocial aplicado apontou questões organizacionais para aprofundamento, " +
        "alinhadas à nomenclatura do Guia de Fatores de Riscos Psicossociais do MTE. A identificação " +
        "definitiva de perigos, a definição de P e S e a classificação ocupacional para o GRO/PGR " +
        "(NR-01) e NR-17 dependem da avaliação das atividades reais e dos controles em campo. " +
        "Percentuais baixos em domínios do questionário não comprovam inexistência de risco ocupacional " +
        "nem conformidade integral sem verificação das condições reais de trabalho.",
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
        "As colunas 'Domínio do instrumento' e 'Agente / Situação' indicam a correspondência conceitual adotada pelo método; o enquadramento efetivo de cada domínio no Inventário exige validação técnica entre os itens realmente aplicados e as condições observadas em campo. " +
          `No caso de Interface trabalho-indivíduo em sobrecarga, o enquadramento exige itens de interferência do trabalho na vida pessoal (${ITENS_INTERFACE_SOBRECARGA.map((i) => `"${i.texto}"`).join("; ")}).`,
        8.5,
      );
      autoTable(doc, {
        startY: y,
        head: [
          [
            "Domínio do instrumento",
            "Agente / Situação",
            "Perigo (fator de risco)",
            "Possível consequência (Guia MTE)",
          ],
        ],
        body: MTE_MAPA.map((m) => [m.dominio, m.agente, m.perigo, m.consequencia]),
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
        "NR-01 — Disposições Gerais e Gerenciamento de Riscos Ocupacionais (GRO/PGR).",
        "NR-17 — Ergonomia.",
        "Guia de Fatores de Riscos Psicossociais Relacionados ao Trabalho — MTE.",
        "Lei nº 14.457/2022 — CIPA e prevenção do assédio.",
        data.distribuicaoCopsoqIIBrGeral
          ? "COPSOQ II-Br (versão curta brasileira, 40 itens / 23 dimensões): Gonçalves (2019, Apêndice VIII); Gonçalves et al. (2021, DOI: 10.11606/s1518-8787.2021055003123); Sato et al. (2026, RBSO v. 51, e21, DOI: 10.1590/2317-6369/30925pt2026v51e21). Uso gratuito sob licença CC BY-NC-ND 4.0 (COPSOQ International Network)."
          : "COPSOQ III — Copenhagen Psychosocial Questionnaire: referência para os domínios do questionário aplicado (os itens são próprios).",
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
        }
      }
    }

    // ============== Cabeçalho/rodapé ==============
    const pages = doc.getNumberOfPages();

    for (let p = 2; p <= pages; p++) {
      doc.setPage(p);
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
