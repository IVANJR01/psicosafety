// =====================================================================
// AEP — AVALIAÇÃO ERGONÔMICA PRELIMINAR (RISCOS PSICOSSOCIAIS)
// Estrutura enxuta, objetiva e direta (NR-01 / NR-17 / Guia MTE):
//   1. IDENTIFICAÇÃO (+ nota metodológica curta)
//   2. AVALIAÇÃO POR SETOR (com GES vinculados)
//   3. PLANO DE AÇÃO
//   4. CONCLUSÃO TÉCNICA (1 parágrafo curto)
//   5. RESPONSÁVEL TÉCNICO (identificação e assinatura)
// =====================================================================

import { carregarJsPdf } from "@/lib/pdf-loader";
import { toast } from "sonner";
import {
  getRecomendacoesPorFaixa,
} from "@/lib/recomendacoes";
import {
  EFICACIA_CONTROLE_LABEL,
  normalizarDominioId,
  RESPOSTA_CONTROLE_LABEL,
  STATUS_ACAO_LABEL,
  type AcaoPreventivaAprovada,
  type ControleExistenteRegistro,
} from "@/lib/medidas-preventivas";
import {
  type AepDataset,
  type LinhaFator,
  type NivelRisco,
  mteParaDim,
  mteParaDimensao,
  dimIdParaPerigoMte,
  assertAgrupamentoGesAplicado,
  suprimirSubgruposFuncoes,
  classifPsicoFromPct,
  consequenciaSemDortAutomatico,
  severidadeDaDimensao,
} from "./aep-data";
import { buildAvaliacaoPorSetor, type AvaliacaoSetorAep } from "./aep-setores";

// ---- Paleta executiva (fundo branco + cabeçalhos azuis) ----
const PRIMARY: [number, number, number] = [15, 23, 42]; // #0F172A
const ACCENT: [number, number, number] = [29, 78, 216]; // #1D4ED8

const NIVEL_COR: Record<NivelRisco, [number, number, number]> = {
  Baixo: [22, 163, 74],
  Médio: [180, 120, 4],
  Alto: [217, 72, 15],
  Crítico: [200, 30, 30],
};
const NIVEL_FILL: Record<NivelRisco, [number, number, number]> = {
  Baixo: [220, 252, 231],
  Médio: [254, 249, 195],
  Alto: [255, 237, 213],
  Crítico: [254, 226, 226],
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
  somenteAvaliados?: boolean;
  onStep?: (step: string) => void;
  throwOnError?: boolean;
  contextoReavaliacao?: {
    campanhaOriginal: string;
    motivo: string;
    setoresEscopo: string[];
    respostasValidas: number;
  };
  controlesMap?: Map<
    string,
    Array<{
      description: string;
      validated: boolean;
      validated_at: string | null;
      status: string;
    }>
  >;
  acoesAprovadas?: AcaoPreventivaAprovada[];
  controlesExistentesRegistros?: ControleExistenteRegistro[];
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

    const { jsPDF, autoTable } = await carregarJsPdf();
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const margin = 40;
    const getW = () => doc.internal.pageSize.getWidth();
    const getH = () => doc.internal.pageSize.getHeight();
    let y = margin + 10;

    const rgb = (c: [number, number, number]) => doc.setTextColor(c[0], c[1], c[2]);
    const fillRgb = (c: [number, number, number]) => doc.setFillColor(c[0], c[1], c[2]);
    const ensure = (h: number) => {
      if (y + h > getH() - 48) {
        doc.addPage();
        y = margin + 18;
      }
    };

    let secCount = 0;
    const sectionTitle = (titulo: string, optsSec?: { newPage?: boolean; landscape?: boolean }) => {
      step(`seção: ${titulo}`);
      if (secCount > 0 && optsSec?.newPage) {
        doc.addPage("a4", optsSec.landscape ? "landscape" : "portrait");
        y = margin + 14;
      } else {
        ensure(56);
      }
      secCount += 1;
      const num = String(secCount);
      const pw = getW();
      fillRgb(ACCENT);
      doc.roundedRect(margin, y, 24, 22, 3, 3, "F");
      rgb([255, 255, 255]);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text(num, margin + 12, y + 15, { align: "center" });
      rgb(PRIMARY);
      doc.setFontSize(12);
      doc.text(titulo.toUpperCase(), margin + 32, y + 15);
      doc.setDrawColor(ACCENT[0], ACCENT[1], ACCENT[2]);
      doc.setLineWidth(0.7);
      doc.line(margin, y + 26, pw - margin, y + 26);
      doc.setLineWidth(0.2);
      rgb([30, 30, 30]);
      doc.setFont("helvetica", "normal");
      y += 38;
    };

    const paragraph = (text: string, size = 9.5) => {
      ensure(18);
      doc.setFontSize(size);
      rgb([40, 40, 40]);
      doc.setFont("helvetica", "normal");
      const lines = doc.splitTextToSize(text, getW() - margin * 2);
      lines.forEach((ln: string) => {
        ensure(size + 4);
        doc.text(ln, margin, y);
        y += size + 3.5;
      });
      y += 4;
    };

    // ============== CAPA ORIGINAL ==============
    {
      const e0 = data.empresa as any;
      const razaoCapa = String(e0?.razao_social ?? e0?.nome ?? data.empresaNome ?? "").trim();
      const PRETO: [number, number, number] = [0, 0, 0];
      const centro = getW() / 2;

      rgb(PRETO);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text(razaoCapa.toUpperCase(), centro, 118, {
        align: "center",
        maxWidth: getW() - margin * 2,
      } as any);

      doc.setFontSize(46);
      doc.text("AEP", centro, 372, { align: "center" });
      doc.setFontSize(14);
      doc.text("AVALIAÇÃO ERGONÔMICA PRELIMINAR — RISCOS PSICOSSOCIAIS", centro, 404, {
        align: "center",
      });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(11);
      doc.text("Fatores de Riscos Psicossociais Relacionados ao Trabalho", centro, 424, {
        align: "center",
      });
      if (data.rascunho) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        rgb([120, 120, 120]);
        doc.text("RASCUNHO — DEMONSTRAÇÃO COM DADOS FICTÍCIOS", centro, getH() - 64, {
          align: "center",
        });
      }
    }

    // ============== 1. IDENTIFICAÇÃO ==============
    doc.addPage();
    y = margin + 10;
    const pw0 = getW();
    fillRgb(ACCENT);
    doc.roundedRect(margin, y, pw0 - margin * 2, 46, 6, 6, "F");
    rgb([255, 255, 255]);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12.5);
    doc.text("AEP — AVALIAÇÃO ERGONÔMICA PRELIMINAR (RISCOS PSICOSSOCIAIS)", margin + 14, y + 19);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    rgb([219, 234, 254]);
    doc.text(
      data.avaliacaoEmCampoConcluida
        ? "NR-01 / NR-17 / Guia MTE  •  Subsídio ao PGR"
        : "DOCUMENTO PRELIMINAR (Avaliação ocupacional P×S pendente)  •  NR-01 / NR-17 / Guia MTE",
      margin + 14,
      y + 35,
    );
    y += 58;

    sectionTitle("Identificação");

    const emp = data.empresa as any;
    const razao = String(emp?.razao_social ?? emp?.nome ?? data.empresaNome ?? "—").trim();
    const cnpj = String(emp?.cnpj ?? "Não informado").trim() || "Não informado";
    const rt = data.responsavelTec;
    const respNome = (rt?.nome || data.responsavelTecnico || "Não informado").trim();
    const respForm = (rt?.formacao || emp?.resp_formacao || "").trim();
    const respReg = (rt?.registro || emp?.resp_registro || "").trim();
    const respCargo = (rt?.cargo || emp?.responsavel_cargo || "")
      .trim()
      .replace(/Segurnça/gi, "Segurança")
      .replace(/Seguranca/g, "Segurança");
    const respResumo = [respNome, [respForm, respReg].filter(Boolean).join(" — "), respCargo]
      .filter(Boolean)
      .join(" · ");

    const dataColeta = data.coleta?.inicio
      ? data.coleta.fim && data.coleta.fim !== data.coleta.inicio
        ? `${data.coleta.inicio} a ${data.coleta.fim}`
        : data.coleta.inicio
      : data.periodo?.inicio
        ? data.periodo.fim && data.periodo.fim !== data.periodo.inicio
          ? `${data.periodo.inicio} a ${data.periodo.fim}`
          : data.periodo.inicio
        : data.emitidoEm;

    const versaoTxt = data.versaoQuestionario?.nome || "Questionário psicossocial";
    const idBody: string[][] = [
      ["Empresa", razao],
      ["CNPJ", cnpj],
      ["Data da avaliação (coleta)", `${dataColeta}  (Emissão: ${data.emitidoEm})`],
      ["Responsável técnico", respResumo],
      [
        "Instrumento e recorte",
        `${versaoTxt}  •  ${data.totalRespostas} resposta(s) válida(s) em ${data.avaliacaoPorSetor?.length ?? data.setores.length} setor(es)`,
      ],
    ];
    if (opts.contextoReavaliacao) {
      idBody.push([
        "Reavaliação setorial",
        `Origem: ${opts.contextoReavaliacao.campanhaOriginal} · Escopo: ${opts.contextoReavaliacao.setoresEscopo.join(", ")}`,
      ]);
    }

    autoTable(doc, {
      startY: y,
      head: [["Campo", "Informação"]],
      body: idBody,
      headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8.5, fontStyle: "bold" },
      styles: { fontSize: 8.5, cellPadding: 4.5, valign: "middle", lineColor: [226, 232, 240], lineWidth: 0.4 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { cellWidth: 145, fontStyle: "bold", textColor: PRIMARY },
        1: { cellWidth: pw0 - margin * 2 - 145 },
      },
      margin: { left: margin, right: margin },
    });
    y = (doc as any).lastAutoTable.finalY + 10;

    paragraph(
      "Nota metodológica: triagem psicossocial baseada nos domínios do COPSOQBR/COPSOQ (criticidade de 0–100%: " +
        "0–49% Baixo, 50–79% Médio, 80–100% Alto) utilizada apenas como subsídio à identificação de perigos. " +
        "A Probabilidade (P), Severidade (S) e classificação P×S ocupacional dependem da avaliação ocupacional das " +
        "condições reais de trabalho e controles existentes (observação da atividade, diálogo com trabalhadores, " +
        "oficinas ou combinação de métodos — NR-01, NR-17 e Guia MTE). Grupos com 1 ou 2 respostas têm seus " +
        "resultados calculados normalmente com sinalização de amostra reduzida e preservação do sigilo individual.",
      8.5,
    );

    // ============== 2. AVALIAÇÃO POR SETOR ==============
    const setoresAval: AvaliacaoSetorAep[] =
      data.avaliacaoPorSetor && data.avaliacaoPorSetor.length > 0
        ? data.avaliacaoPorSetor
        : buildAvaliacaoPorSetor({
            dims: data.fatoresGerais.map((f) => f.dim),
            respostas: [],
            setoresCadastrados: data.setores.map((s) => ({
              nome: s.label,
              ges: s.ges,
              num_trabalhadores: s.trabalhadoresCadastrados,
            })),
          });

    sectionTitle("Avaliação por Setor", { newPage: true, landscape: true });
    const pwLand = getW() - margin * 2; // 762pt em A4 landscape

    const linhaTabelaDeFator = (f: LinhaFator): string[] => {
      const ehDescritivo = f.pendente || f.dim.id === "saude";
      const mte = f.semEnquadramento === "nao_mapeado" ? mteParaDim(f.dim.id, f.riscoConfirmado?.nivel) : mteParaDimensao(f.dim);
      if (f.n === 0) {
        return [
          f.dim.title,
          "—",
          "Sem respostas na coleta",
          ehDescritivo ? "—" : mte.perigo,
          ehDescritivo ? "—" : consequenciaSemDortAutomatico(mte.consequencia, f.avaliacaoOcupacionalConfirmada),
          "—",
          "—",
          "—",
        ];
      }
      const classif = ehDescritivo ? "Descritivo" : classifPsicoFromPct(f.scorePct).toUpperCase();
      const sevRef = severidadeDaDimensao(f.dim.id);
      const pTxt = ehDescritivo
        ? "—"
        : f.avaliacaoOcupacionalConfirmada && f.prob !== null
          ? `P${f.prob}`
          : "Pendente";
      const sTxt = ehDescritivo
        ? "—"
        : f.avaliacaoOcupacionalConfirmada && f.sev
          ? `S${f.sev}`
          : sevRef
            ? `S${sevRef} (ref.)`
            : "—";
      const pxsTxt = ehDescritivo
        ? "Indicador descritivo"
        : f.avaliacaoOcupacionalConfirmada && f.riscoConfirmado && f.prob !== null && f.sev
          ? `P${f.prob} × S${f.sev} = ${f.riscoConfirmado.valor} (${f.riscoConfirmado.nivel5})`
          : "P×S pendente";

      const dataCampoFmt =
        f.dataAvaliacao && /^\d{4}-\d{2}-\d{2}/.test(f.dataAvaliacao)
          ? f.dataAvaliacao.slice(0, 10).split("-").reverse().join("/")
          : f.dataAvaliacao;
      const detalheCampo =
        !ehDescritivo && f.avaliacaoOcupacionalConfirmada
          ? [
              f.justificativa,
              f.evidencias?.length ? `Evid.: ${f.evidencias.join("; ")}` : "",
              (f as any).avaliador || (f as any).avaliadorNome || dataCampoFmt
                ? `${(f as any).avaliador ?? (f as any).avaliadorNome ?? ""}${dataCampoFmt ? ` (${dataCampoFmt})` : ""}`.trim()
                : "",
            ]
              .filter(Boolean)
              .join(" · ")
          : "";

      return [
        ehDescritivo ? `${f.dim.title} (descritivo)` : f.dim.title,
        `${f.scorePct}%`,
        classif,
        ehDescritivo
          ? "Indicador descritivo (não é perigo)"
          : detalheCampo
            ? `${mte.perigo}\n${detalheCampo}`
            : mte.perigo,
        ehDescritivo ? "—" : consequenciaSemDortAutomatico(mte.consequencia, f.avaliacaoOcupacionalConfirmada),
        pTxt,
        sTxt,
        pxsTxt,
      ];
    };

    const renderTabela8Colunas = (rows: string[][]) => {
      // 118 + 64 + 82 + 148 + 142 + 58 + 64 + 86 = 762pt
      autoTable(doc, {
        startY: y,
        head: [
          [
            "Domínio",
            "Criticidade (%)",
            "Classificação",
            "Fator de risco",
            "Possível consequência",
            "P",
            "S",
            "P×S",
          ],
        ],
        body: rows,
        headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8, halign: "center", fontStyle: "bold" },
        styles: {
          fontSize: 7.8,
          cellPadding: 4,
          valign: "middle",
          overflow: "linebreak",
          lineColor: [226, 232, 240],
          lineWidth: 0.4,
        },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          0: { cellWidth: 118, fontStyle: "bold", textColor: PRIMARY },
          1: { cellWidth: 64, halign: "center", fontStyle: "bold", textColor: ACCENT },
          2: { cellWidth: 82, halign: "center", fontStyle: "bold" },
          3: { cellWidth: 148 },
          4: { cellWidth: 142 },
          5: { cellWidth: 58, halign: "center" },
          6: { cellWidth: 64, halign: "center" },
          7: { cellWidth: 86, halign: "center", fontStyle: "bold" },
        },
        rowPageBreak: "avoid",
        didParseCell: (h: any) => {
          colorirNivel(2)(h);
          colorirNivel(7)(h);
        },
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 8;
    };

    if (setoresAval.length === 0) {
      paragraph("Nenhum setor com respostas ou cadastro disponível no recorte selecionado.");
    } else {
      setoresAval.forEach((st) => {
        ensure(110);
        // Cabeçalho discreto azul do setor
        fillRgb([239, 246, 255]);
        doc.setDrawColor(191, 219, 254);
        doc.roundedRect(margin, y, pwLand, 22, 3, 3, "FD");
        rgb(PRIMARY);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.text(`SETOR: ${st.setorNome.toUpperCase()}`, margin + 8, y + 14);

        const normSetor = (v: string) =>
          v
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .trim()
            .toUpperCase();
        const setorAlvoCampo = normSetor(st.setorNome);
        const gesOriginais = data.setores.filter(
          (s) =>
            st.gesVinculados.some((gv) => normSetor(gv.ges) === normSetor(s.ges ?? "")) ||
            normSetor(s.setor ?? "") === setorAlvoCampo ||
            normSetor(s.label).includes(setorAlvoCampo),
        );

        const trabGesOrig = gesOriginais.reduce(
          (acc, g) => (typeof g.trabalhadoresCadastrados === "number" ? acc + g.trabalhadoresCadastrados : acc),
          0,
        );
        const trabSetor = st.trabalhadoresVinculados ?? (trabGesOrig > 0 ? trabGesOrig : null);
        const partPctSetor =
          trabSetor && trabSetor > 0 ? Math.round((st.totalRespostas / trabSetor) * 100) : null;
        const metaSetor = [
          `Trab.: ${trabSetor ?? "Não inform."}`,
          `Respostas: ${st.totalRespostas}`,
          partPctSetor !== null ? `Participação: ${partPctSetor}%` : "",
          `GES: ${st.quantidadeGes}`,
          st.amostraReduzida ? `Amostra reduzida: ${st.totalRespostas} resp.` : "",
        ]
          .filter(Boolean)
          .join("  •  ");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        rgb([51, 65, 85]);
        doc.text(metaSetor, margin + pwLand - 8, y + 14, { align: "right" });
        y += 28;

        // Lista de GES vinculados ao setor (respeitando sigilo de funções < 3 sem ocultar o GES)
        if (st.gesVinculados.length > 0) {
          const funcoesInfo = gesOriginais
            .map((s) => {
              const sup = suprimirSubgruposFuncoes(s.funcoes);
              const funcs = sup.linhasExibicao.join(", ");
              return funcs ? `${formatLabelGes(s.label).replace(/\n/g, " ")} (${funcs})` : formatLabelGes(s.label).replace(/\n/g, " ");
            })
            .filter(Boolean);

          const gesTexto =
            funcoesInfo.length > 0
              ? `GES vinculados: ${funcoesInfo.join(" | ")}`
              : `GES vinculados: ${st.gesVinculados.map((g) => `${g.ges} (${g.totalRespostas} resp.)`).join(" | ")}`;
          paragraph(gesTexto, 8);
        }

        const extrasSetor = gesOriginais.flatMap((s) => s.riscosCampoExtras ?? []);

        const extrasRows = extrasSetor.map((ex) => {
          const dataFmt =
            ex.dataAvaliacao && /^\d{4}-\d{2}-\d{2}/.test(ex.dataAvaliacao)
              ? ex.dataAvaliacao.slice(0, 10).split("-").reverse().join("/")
              : ex.dataAvaliacao;
          const evTxt = [
            ex.justificativa,
            ex.evidencias?.length ? `Evid.: ${ex.evidencias.join("; ")}` : "",
            (ex as any).avaliador || (ex as any).avaliadorNome || dataFmt
              ? `${(ex as any).avaliador ?? (ex as any).avaliadorNome ?? ""}${dataFmt ? ` (${dataFmt})` : ""}`.trim()
              : "",
          ]
            .filter(Boolean)
            .join(" · ");
          return [
            "Avaliação em campo",
            "—",
            "Confirmado em campo",
            evTxt ? `${ex.perigo}\n${evTxt}` : ex.perigo,
            ex.consequencia || "Conforme avaliação em campo",
            `P${ex.prob}`,
            `S${ex.sev}`,
            `P${ex.prob} × S${ex.sev} = ${ex.risco.valor} (${ex.risco.nivel5})`,
          ];
        });

        if (st.semRespostas && extrasRows.length === 0) {
          paragraph("Sem respostas recebidas neste ciclo; manter avaliação qualitativa das condições reais de trabalho em campo.", 8.5);
        } else if (st.semRespostas && extrasRows.length > 0) {
          paragraph("Sem respostas no questionário neste ciclo; riscos abaixo confirmados por avaliação em campo:", 8.5);
          renderTabela8Colunas(extrasRows);
        } else if (!st.consolidacaoValida && st.gesVinculados.length > 1) {
          // GES heterogêneos no mesmo setor: não gera média artificial; apresenta cada GES separadamente
          if (st.motivoSemConsolidacao) paragraph(st.motivoSemConsolidacao, 8);
          st.gesVinculados
            .filter((g) => g.totalRespostas > 0)
            .forEach((g) => {
              ensure(70);
              doc.setFont("helvetica", "bold");
              doc.setFontSize(8.5);
              rgb(ACCENT);
              doc.text(
                `${g.ges} — ${g.totalRespostas} resposta(s)${g.amostraReduzida ? " (amostra reduzida — interpretar com cautela)" : ""}`,
                margin,
                y,
              );
              y += 10;
              const rowsGes = g.fatores
                .filter((f) => f.n > 0 && f.dim.id !== "saude" && !f.pendente)
                .map(linhaTabelaDeFator);
              if (rowsGes.length > 0) renderTabela8Colunas(rowsGes);
            });
          if (extrasRows.length > 0) renderTabela8Colunas(extrasRows);
        } else {
          const baseRows =
            gesOriginais.length === 1 && gesOriginais[0].fatores.length > 0
              ? gesOriginais[0].fatores
                  .filter((f) => f.n > 0 && f.dim.id !== "saude" && !f.pendente)
                  .map(linhaTabelaDeFator)
              : st.quadroTecnico
                  .filter((q) => q.criticidadePct !== null && !q.ehDescritivo)
                  .map((q) => [
                  q.ehDescritivo ? `${q.dominio} (descritivo)` : q.dominio,
                  q.criticidadePct !== null ? `${q.criticidadePct}%` : "—",
                  q.ehDescritivo
                    ? "Descritivo"
                    : q.criticidadePct !== null
                      ? classifPsicoFromPct(q.criticidadePct).toUpperCase()
                      : "Sem respostas na coleta",
                  q.ehDescritivo ? "Indicador descritivo (não é perigo)" : q.fatorVerificar,
                  q.possivelConsequencia,
                  q.ehDescritivo ? "—" : q.pOcupacional.replace("A definir em campo", "Pendente"),
                  q.ehDescritivo ? "—" : q.sReferencia.replace(" (ref. met. — não atribuído)", " (ref.)"),
                  q.ehDescritivo
                    ? "Indicador descritivo"
                    : q.pxs.replace(/^([A-ZÀ-Ú]+)\s*\((\d+)\)$/i, "$1 ($2)"),
                ]);
          const rowsSetor = [...baseRows, ...extrasRows];
          if (rowsSetor.length > 0) renderTabela8Colunas(rowsSetor);
        }

        if (st.amostraReduzida) {
          paragraph(
            `Observação: amostra reduzida: ${st.totalRespostas} resp.; interpretar com cautela, preservando o anonimato. O responsável técnico definirá eventuais técnicas complementares (observação da atividade, diálogo, oficina ou métodos combinados), sem imposição normativa de mínimo amostral pelo MTE.`,
            7.8,
          );
        }
        y += 6;
      });
    }

    // ============== 3. PLANO DE AÇÃO ==============
    if (incluirPlanoAcao) {
      sectionTitle("Plano de Ação", { newPage: true, landscape: true });

      type PlanoRowItem = { ordem: number; pct: number; row: string[] };
      const itensAprovados: PlanoRowItem[] = [];
      const aguardandoPorSetor = new Map<string, { setor: string; count: number; dominios: string[] }>();
      const respPadrao = "Definir na devolutiva";
      const normPlano = (v: string) =>
        (v || "")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .trim()
          .toUpperCase();

      const acoesAprovadasAtivas = (opts.acoesAprovadas ?? []).filter(
        (a) => a.status !== "cancelada",
      );
      const controlesRegs = opts.controlesExistentesRegistros ?? [];

      // 1) Ações efetivamente aprovadas pelo responsável técnico
      acoesAprovadasAtivas.forEach((a) => {
        itensAprovados.push({
          ordem: 2,
          pct: 100,
          row: [
            a.setor,
            a.dominioTitulo,
            a.fatorRisco,
            a.medidaPreventiva,
            a.responsavel || respPadrao,
            a.prazo || "Definir após avaliação em campo",
            STATUS_ACAO_LABEL[a.status],
          ],
        });
      });

      setoresAval.forEach((st) => {
        const setorAlvoPlano = normPlano(st.setorNome);
        const gesSetor = data.setores.filter(
          (s) =>
            st.gesVinculados.some((gv) => normPlano(gv.ges) === normPlano(s.ges ?? "")) ||
            normPlano(s.setor ?? "") === setorAlvoPlano ||
            normPlano(s.label).includes(setorAlvoPlano),
        );
        gesSetor.forEach((s) => {
          (s.riscosCampoExtras ?? []).forEach((ex) => {
            if (ex.acoesPlano?.length) {
              ex.acoesPlano.forEach((ap) => {
                itensAprovados.push({
                  ordem: ex.risco.valor,
                  pct: 100,
                  row: [
                    st.setorNome,
                    `Campo (${s.ges})`,
                    ex.perigo,
                    ap.medidaPreventiva,
                    ap.responsavel || respPadrao,
                    ap.prazo || NIVEL_PRAZO[ex.risco.nivel],
                    "Aprovada",
                  ],
                });
              });
            } else {
              const dimMatch = dimIdParaPerigoMte(ex.perigo);
              const acoes = dimMatch ? getRecomendacoesPorFaixa(dimMatch, ex.risco.nivel5) : [];
              const medTxt = ex.medidas?.length
                ? ex.medidas.map((m) => `• ${m}`).join("\n")
                : acoes.length
                  ? acoes.slice(0, 2).map((a) => `• ${a.titulo}: ${a.detalhe}`).join("\n")
                  : `• Implementar e monitorar medidas de controle para "${ex.perigo}"`;
              itensAprovados.push({
                ordem: ex.risco.valor,
                pct: 100,
                row: [
                  st.setorNome,
                  `Campo (${s.ges})`,
                  ex.perigo,
                  medTxt,
                  respPadrao,
                  NIVEL_PRAZO[ex.risco.nivel],
                  "Aprovada",
                ],
              });
            }
          });
        });

        if (st.semRespostas) return;

        // 2) Contabiliza domínios MÉDIO ou ALTO sem ação aprovada nem controle existente eficaz
        // Regra: BAIXO (0–49%) e descritivos nunca entram no Plano de Ação.
        st.fatoresConsolidados
          .filter((f) => f.n > 0 && !f.pendente && f.dim.id !== "saude")
          .forEach((f) => {
            const confirmadoCampo = Boolean(f.avaliacaoOcupacionalConfirmada && f.riscoConfirmado);
            if (!confirmadoCampo && f.scorePct < 50) return;

            const mte =
              f.semEnquadramento === "nao_mapeado"
                ? mteParaDim(f.dim.id, f.riscoConfirmado?.nivel)
                : mteParaDimensao(f.dim);
            if (/perigo a identificar em campo/i.test(mte.perigo)) return;

            const domNorm = normalizarDominioId(f.dim.id);
            const temAprovada = acoesAprovadasAtivas.some(
              (a) =>
                normPlano(a.setor) === setorAlvoPlano &&
                normalizarDominioId(a.dominioId) === domNorm,
            );
            const temControleEficaz = controlesRegs.some(
              (c) =>
                normPlano(c.setor) === setorAlvoPlano &&
                normalizarDominioId(c.dominioId) === domNorm &&
                c.resposta === "sim_existe" &&
                c.eficacia === "eficaz",
            );

            if (!temAprovada && !temControleEficaz) {
              const atual = aguardandoPorSetor.get(setorAlvoPlano) ?? {
                setor: st.setorNome,
                count: 0,
                dominios: [],
              };
              atual.count += 1;
              atual.dominios.push(f.dim.title);
              aguardandoPorSetor.set(setorAlvoPlano, atual);
            }
          });
      });

      itensAprovados.sort((a, b) => b.ordem - a.ordem || b.pct - a.pct);
      const planoBody = itensAprovados.map((i) => i.row);
      const totalAguardando = Array.from(aguardandoPorSetor.values()).reduce((s, x) => s + x.count, 0);

      // Tabela exclusiva de ações efetivamente aprovadas
      if (planoBody.length > 0) {
        // 85 + 100 + 125 + 222 + 80 + 70 + 80 = 762pt
        autoTable(doc, {
          startY: y,
          head: [["Setor", "Domínio", "Risco identificado", "Medida aprovada", "Responsável", "Prazo", "Status"]],
          body: planoBody,
          headStyles: { fillColor: ACCENT, textColor: 255, fontSize: 8.2, halign: "center", fontStyle: "bold" },
          styles: {
            fontSize: 7.8,
            cellPadding: 4,
            valign: "top",
            overflow: "linebreak",
            lineColor: [226, 232, 240],
            lineWidth: 0.4,
          },
          alternateRowStyles: { fillColor: [248, 250, 252] },
          columnStyles: {
            0: { cellWidth: 85, fontStyle: "bold", textColor: PRIMARY },
            1: { cellWidth: 100 },
            2: { cellWidth: 125 },
            3: { cellWidth: 222 },
            4: { cellWidth: 80, halign: "center" },
            5: { cellWidth: 70, halign: "center" },
            6: { cellWidth: 80, halign: "center" },
          },
          rowPageBreak: "avoid",
          margin: { left: margin, right: margin },
        });
        y = (doc as any).lastAutoTable.finalY + 8;

        const porStatus: Record<string, number> = {};
        acoesAprovadasAtivas.forEach((a) => {
          const lb = STATUS_ACAO_LABEL[a.status];
          porStatus[lb] = (porStatus[lb] ?? 0) + 1;
        });
        const statusResumo = Object.entries(porStatus)
          .map(([k, v]) => `${k}: ${v}`)
          .join(" · ");
        if (statusResumo) {
          paragraph(`Situação das ações aprovadas — ${statusResumo}.`, 8);
        }
      } else {
        paragraph("Nenhuma ação efetivamente aprovada até o momento pelo responsável técnico.", 8.5);
      }

      // Resumo discreto de pendências (MÉDIO / ALTO sem medida aprovada)
      if (totalAguardando > 0) {
        const detalheSetores = Array.from(aguardandoPorSetor.values())
          .map((x) => `${x.setor}: ${x.count}`)
          .join(" · ");
        paragraph(
          `Aguardando aprovação: ${totalAguardando} domínio(s) com criticidade Média/Alta aguardando definição de medida preventiva pelo responsável técnico (${detalheSetores}).`,
          8,
        );
      }
      y += 4;

      // Controles já existentes relevantes (quando registrados pelo responsável técnico)
      const controlesRelevantes = controlesRegs.filter(
        (c) => c.resposta === "sim_existe" || c.resposta === "existe_parcialmente",
      );
      if (controlesRelevantes.length > 0) {
        ensure(70);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.setTextColor(...PRIMARY);
        doc.text("Controles já existentes identificados na empresa", margin, y);
        y += 6;
        autoTable(doc, {
          startY: y,
          head: [["Setor", "Domínio", "Controle existente", "Implementação / Eficácia", "Evidência"]],
          body: controlesRelevantes.map((c) => [
            c.setor,
            c.dominioTitulo,
            c.descricao || RESPOSTA_CONTROLE_LABEL[c.resposta],
            `${RESPOSTA_CONTROLE_LABEL[c.resposta]} · ${c.implementado ? "Implementado" : "Não implementado"} · ${EFICACIA_CONTROLE_LABEL[c.eficacia]}`,
            c.evidencia || "—",
          ]),
          headStyles: { fillColor: PRIMARY, textColor: 255, fontSize: 8, halign: "center", fontStyle: "bold" },
          styles: {
            fontSize: 7.6,
            cellPadding: 4,
            valign: "top",
            overflow: "linebreak",
            lineColor: [226, 232, 240],
            lineWidth: 0.4,
          },
          alternateRowStyles: { fillColor: [248, 250, 252] },
          columnStyles: {
            0: { cellWidth: 95, fontStyle: "bold", textColor: PRIMARY },
            1: { cellWidth: 125 },
            2: { cellWidth: 232 },
            3: { cellWidth: 170 },
            4: { cellWidth: 140 },
          },
          rowPageBreak: "avoid",
          margin: { left: margin, right: margin },
        });
        y = (doc as any).lastAutoTable.finalY + 10;
      }
    }

    // ============== 4. CONCLUSÃO TÉCNICA (1 PARÁGRAFO CURTO) ==============
    sectionTitle("Conclusão Técnica", { newPage: true, landscape: false });

    const setoresComAlto = setoresAval.filter((s) => s.dominiosAltos.length > 0).map((s) => s.setorNome);
    const setoresComMedio = setoresAval.filter((s) => s.dominiosMedios.length > 0).map((s) => s.setorNome);
    const setoresAmostraRed = setoresAval.filter((s) => s.amostraReduzida).map((s) => s.setorNome);
    const totalConfirmadas =
      data.contagemNiveis.Crítico +
      data.contagemNiveis.Alto +
      data.contagemNiveis.Médio +
      data.contagemNiveis.Baixo;
    const acoesConclusao = (opts.acoesAprovadas ?? []).filter((a) => a.status !== "cancelada");
    const emAndamentoCnt = acoesConclusao.filter((a) => a.status === "em_andamento").length;
    const implementadasCnt = acoesConclusao.filter((a) => a.status === "implementada").length;
    const eficaciaCnt = acoesConclusao.filter((a) => a.status === "eficacia_verificada").length;

    const partesConclusao: string[] = [
      `Na triagem psicossocial de ${data.empresaNome} (${setoresAval.length} setor(es), ${data.totalRespostas} resposta(s) válida(s)),`,
    ];
    if (setoresComAlto.length > 0) {
      partesConclusao.push(`foram identificados indícios de criticidade Alta nos setores: ${setoresComAlto.join(", ")}.`);
    } else if (setoresComMedio.length > 0) {
      partesConclusao.push(`foram observados indícios de criticidade Média nos setores: ${setoresComMedio.join(", ")}.`);
    } else {
      partesConclusao.push("todos os domínios avaliados permaneceram na faixa Baixa.");
    }
    if (setoresAmostraRed.length > 0) {
      partesConclusao.push(
        `Os setores com menos de 3 respostas (${setoresAmostraRed.join(", ")}) foram calculados com ressalva de amostra reduzida.`,
      );
    }
    partesConclusao.push(
      totalConfirmadas > 0
        ? `Avaliações ocupacionais: ${totalConfirmadas} risco(s) com P×S confirmado(s).`
        : "Avaliação ocupacional (P×S): pendente de conclusão com base nas condições reais da atividade, controles existentes e critérios documentados (documento preliminar).",
    );
    if (acoesConclusao.length > 0) {
      partesConclusao.push(
        `Plano de Ação: ${acoesConclusao.length} medida(s) aprovada(s) (${emAndamentoCnt} em andamento, ${implementadasCnt} implementada(s), ${eficaciaCnt} com eficácia verificada).`,
      );
    } else {
      partesConclusao.push("Plano de Ação: nenhuma medida preventiva aprovada até o momento.");
    }

    paragraph(partesConclusao.join(" "), 9.5);
    y += 10;

    // ============== 5. RESPONSÁVEL TÉCNICO ==============
    sectionTitle("Responsável Técnico");
    {
      const pwRet = getW();
      ensure(110);
      y += 18;
      const lineY = y + 20;
      const larg = (pwRet - margin * 2 - 40) / 2;
      const cx1 = margin + larg / 2;
      const cx2 = margin + larg + 40 + larg / 2;

      doc.setDrawColor(120, 120, 120);
      doc.setLineWidth(0.5);
      doc.line(margin, lineY, margin + larg, lineY);
      doc.line(margin + larg + 40, lineY, pwRet - margin, lineY);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      rgb(PRIMARY);
      const nomeLines = doc.splitTextToSize(respNome || "Responsável Técnico", larg);
      doc.text(nomeLines, cx1, lineY + 14, { align: "center" });
      let ly1 = lineY + 14 + nomeLines.length * 12;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      rgb([60, 60, 60]);
      const linha2 = [respForm, respReg].filter(Boolean).join(" — ") || "Formação / Registro Profissional";
      const l2Lines = doc.splitTextToSize(linha2, larg);
      doc.text(l2Lines, cx1, ly1, { align: "center" });
      ly1 += l2Lines.length * 11;
      if (respCargo) {
        const cargoLines = doc.splitTextToSize(respCargo, larg);
        doc.text(cargoLines, cx1, ly1, { align: "center" });
        ly1 += cargoLines.length * 11;
      }
      doc.text("Responsável técnico — elaboração", cx1, ly1 + 2, { align: "center" });

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      rgb(PRIMARY);
      const empLines = doc.splitTextToSize(razao || "Empresa", larg);
      doc.text(empLines, cx2, lineY + 14, { align: "center" });
      let ly2 = lineY + 14 + empLines.length * 12;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      rgb([60, 60, 60]);
      doc.text("Nome e cargo do representante", cx2, ly2, { align: "center" });
      ly2 += 14;
      doc.text("Empresa — ciência e recebimento", cx2, ly2, { align: "center" });
      y = Math.max(ly1, ly2) + 12;
    }

    // ============== Remoção de páginas vazias ==============
    {
      const internalPages: any[] = (doc as any).internal.pages;
      for (let p = internalPages.length - 1; p >= 2; p--) {
        const ops = internalPages[p];
        const streamLen = Array.isArray(ops) ? ops.join("").length : 0;
        if (streamLen < 120) {
          (doc as any).deletePage(p);
        }
      }
    }

    // ============== Cabeçalho / Rodapé ==============
    const pages = doc.getNumberOfPages();
    for (let p = 2; p <= pages; p++) {
      doc.setPage(p);
      const curW = doc.internal.pageSize.getWidth();
      const curH = doc.internal.pageSize.getHeight();
      fillRgb(PRIMARY);
      doc.rect(0, 0, curW, 18, "F");
      rgb([255, 255, 255]);
      doc.setFontSize(8);
      doc.setFont("helvetica", "bold");
      doc.text("AEP — AVALIAÇÃO ERGONÔMICA PRELIMINAR  •  RISCOS PSICOSSOCIAIS", margin, 12);
      doc.setFont("helvetica", "normal");
      doc.text(truncate(data.empresaNome, 50), curW - margin, 12, { align: "right" });
      doc.setDrawColor(220);
      doc.setLineWidth(0.4);
      doc.line(margin, curH - 28, curW - margin, curH - 28);
      rgb([110, 110, 110]);
      doc.setFontSize(8);
      doc.text("PSICOSAFETY  •  NR-01 / NR-17 / Guia MTE", margin, curH - 15);
      doc.text(`Página ${p} de ${pages}`, curW - margin, curH - 15, { align: "right" });

      if (data.rascunho) {
        doc.setGState(new (doc as any).GState({ opacity: 0.06 }));
        doc.setFont("helvetica", "bold");
        doc.setFontSize(70);
        doc.setTextColor(220, 38, 38);
        doc.text("RASCUNHO", curW / 2, curH / 2, { align: "center", angle: 30 });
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

function colorirNivel(colIdx: number) {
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
        if (raw.includes("INTOLER")) lvl = "Crítico";
        else if (raw.includes("SUBSTANC")) lvl = "Alto";
        else if (raw.includes("MODERAD")) lvl = "Médio";
        else if (raw.includes("TOLER") || raw.includes("TRIVIAL")) lvl = "Baixo";
        else if (raw.includes("CRÍTIC")) lvl = "Crítico";
        else if (raw.includes("ALTO")) lvl = "Alto";
        else if (raw.includes("MÉDIO")) lvl = "Médio";
        else if (raw.includes("BAIXO")) lvl = "Baixo";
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
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function formatLabelGes(label: string): string {
  if (!label) return "—";
  const m = label.match(/^(GES\s*\d+)\s*[—\-–]\s*(.+)$/i);
  if (!m) {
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
