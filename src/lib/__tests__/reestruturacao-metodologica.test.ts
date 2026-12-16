import { describe, expect, it, vi } from "vitest";
import {
  DIMENSIONS,
  LIKERT_FREQ,
  dimensionRiskScoreOuNulo,
  ehDimensaoPersonalidadeComplementar,
  pontuarDimensaoCopsoqOficial,
  type Dimension,
} from "@/lib/copsoq";
import {
  AUDITORIA_38_PERGUNTAS,
  MODULOS_PSICOSAFETY,
  REFERENCIA_OFICIAL_COPSOQ_II_BR,
  resumirAuditoria38Perguntas,
} from "@/lib/questionario-auditoria";
import {
  extrairFatoresProtetivos,
  RESSALVA_FATOR_PROTETIVO,
} from "@/lib/fatores-protetivos";
import {
  avaliarEficaciaConjuntoControles,
  filtrarMedidasJaCobertasPorControleEficaz,
  validarControleExistente,
  type ControleExistenteAvaliado,
} from "@/lib/controles-avaliacao";
import {
  CRITERIOS_PROBABILIDADE_INTERNA,
  ESCALA_SEVERIDADE_DETALHADA,
  classificarRiscoCompleto,
  motivoSemClassificacao,
  severidadeEfetiva,
} from "@/lib/risco-matriz";
import {
  ALERTA_AMOSTRA_REDUZIDA_GES,
  ALERTA_UNICO_TRABALHADOR_GES,
  calcularIndicadoresParticipacaoGes,
} from "@/lib/apuracao-ges";
import {
  converterRegistrosCampoParaDataset,
  validarInputAvaliacaoOcupacional,
} from "@/lib/avaliacao-ocupacional-server";
import { montarResumoGerencialEmpresa } from "@/lib/empresa-resumo-server";
import { buildAepDataset } from "@/lib/exports/aep-data";
import { gerarRelatorioAEPpdf } from "@/lib/exports/aep-pdf";
import { gerarPgrPdf, gerarPgrPdfGerencial } from "@/lib/pgr-pdf";
import * as pdfLoader from "@/lib/pdf-loader";
import { separarPorVersao } from "@/lib/versoes-respostas";
import type { Resposta } from "@/lib/storage";

const dimDemandas: Dimension = {
  id: "demandas_teste",
  title: "Demandas de teste",
  description: "Teste de pontuação oficial",
  questions: [
    { id: "q1", text: "Item direto 1", scale: LIKERT_FREQ, reverse: false },
    { id: "q2", text: "Item direto 2", scale: LIKERT_FREQ, reverse: false },
    { id: "q3", text: "Item direto 3", scale: LIKERT_FREQ, reverse: false },
    { id: "q4", text: "Item invertido 4", scale: LIKERT_FREQ, reverse: true },
  ],
};

function respMock(dims: Dimension[], valor: number, extra: Record<string, unknown> = {}): Resposta {
  const answers: Record<string, number> = {};
  for (const d of dims) for (const q of d.questions) answers[q.id] = valor;
  return {
    id: `r-${Math.random().toString(36).slice(2, 7)}`,
    codigoEmpresa: "EMP",
    nomeEmpresa: "Empresa Teste",
    setor: "Costura",
    cargo: "Costureira",
    answers,
    criadoEm: "2026-12-10T10:00:00Z",
    ...extra,
  } as unknown as Resposta;
}

describe("Reestruturação metodológica completa PsicoSafety (24 cenários obrigatórios)", () => {
  it("1–4: pontuação de itens (0–100 e 1–5), inversão exclusiva, cálculo por dimensão e regra de respostas ausentes", () => {
    // 1 e 2: q1=5 (100), q2=3 (50), q3=1 (0), q4(rev)=5 (0) -> média (100+50+0+0)/4 = 37.5
    const r = pontuarDimensaoCopsoqOficial(dimDemandas, { q1: 5, q2: 3, q3: 1, q4: 5 });
    expect(r.valido).toBe(true);
    expect(r.score0a100).toBe(37.5);
    expect(r.media1a5).toBe(2.5);

    // 4: menos de 50% respondidos (1 de 4) -> inválido / null
    const ausente = pontuarDimensaoCopsoqOficial(dimDemandas, { q1: 4 });
    expect(ausente.valido).toBe(false);
    expect(ausente.score0a100).toBeNull();
    expect(ausente.media1a5).toBeNull();

    // 0 é resposta válida (não confundir com ausente)
    const zeroValido = dimensionRiskScoreOuNulo(dimDemandas, { q1: 1, q2: 1, q3: 1, q4: 5 });
    expect(zeroValido).toBe(0);
  });

  it("5 e 24: versões diferentes são isoladas e preservam integridade histórica", () => {
    const rV1 = respMock(DIMENSIONS, 2, { versaoId: "v-interno-1" });
    const rV2 = respMock(DIMENSIONS, 4, { versaoId: "v-copsoq-2" });
    const rLegada = respMock(DIMENSIONS, 3, { versaoId: null });

    const sep = separarPorVersao([rV1, rV2, rLegada]);
    expect(sep.grupos).toHaveLength(2);
    expect(sep.semVersao).toHaveLength(1);
    expect(sep.grupos.find((g) => g.versaoId === "v-interno-1")?.respostas).toHaveLength(1);
    expect(sep.grupos.find((g) => g.versaoId === "v-copsoq-2")?.respostas).toHaveLength(1);
  });

  it("6–8: resultados de GES com 1, 2 e 0 respostas sem bloqueio arbitrário", () => {
    const g1 = calcularIndicadoresParticipacaoGes({ nRespostas: 1, trabalhadoresCadastrados: 1 });
    expect(g1.participacaoPct).toBe(100);
    expect(g1.alertas).toEqual([ALERTA_AMOSTRA_REDUZIDA_GES, ALERTA_UNICO_TRABALHADOR_GES]);

    const g2 = calcularIndicadoresParticipacaoGes({ nRespostas: 2, trabalhadoresCadastrados: 5 });
    expect(g2.participacaoPct).toBe(40);
    expect(g2.alertas).toEqual([ALERTA_AMOSTRA_REDUZIDA_GES]);

    const g0 = calcularIndicadoresParticipacaoGes({ nRespostas: 0, trabalhadoresCadastrados: 3 });
    expect(g0.participacaoPct).toBe(0);
    expect(g0.respostasValidas).toBe(0);
  });

  it("9: fatores protetivos separados dos riscos e sem equivaler automaticamente a controle eficaz", () => {
    const rBom = respMock(DIMENSIONS, 5); // itens reverse=true com 5 -> risco 0 -> favorabilidade 100%
    const prot = extrairFatoresProtetivos(DIMENSIONS, [rBom]);
    expect(prot.length).toBeGreaterThan(0);
    expect(prot.every((p) => p.comprovaControleEficaz === false)).toBe(true);
    expect(prot.every((p) => p.ressalva === RESSALVA_FATOR_PROTETIVO)).toBe(true);
  });

  it("10 e 18: perigos exclusivamente em campo entram no dataset e ausência de campo mantém risco pendente", () => {
    const dimPersonalidade: Dimension = {
      id: "personalidade",
      title: "6. Personalidade",
      description: "Autoeficácia",
      questions: [{ id: "pe1", text: "Sinto-me confiante", scale: LIKERT_FREQ, reverse: true }],
    };
    expect(ehDimensaoPersonalidadeComplementar(dimPersonalidade)).toBe(true);
    expect(motivoSemClassificacao(dimPersonalidade)).toBe("descritivo");
    expect(severidadeEfetiva(dimPersonalidade)).toBeNull();

    const ds = buildAepDataset({
      empresa: null,
      empresaNome: "Empresa Campo",
      setorFiltro: "Todos",
      campanhaNome: "2026",
      responsavelTecnico: "Eng. SST",
      respostas: [respMock(DIMENSIONS, 3, { setor: "Logistica", cargo: "Auxiliar" })],
      gesPorSetor: { "|LOGISTICA": "01", "|EXPEDICAO": "02" },
      gesCadastrados: [
        { codigoEmpresa: "", setor: "Logistica", ges: "01" },
        { codigoEmpresa: "", setor: "Expedicao", ges: "02" },
      ],
      evidenciasCampoPorGes: {
        "GES 02": [
          {
            perigo: "Pressão por metas instantâneas em pico de carga",
            agente: "Cobrança contínua observada na doca",
            consequencia: "Estresse ocupacional",
            evidencias: ["Observação das atividades"],
            prob: 4,
            sev: 3,
            justificativa: "Observação direta comprovou exposição habitual sem controle.",
          },
        ],
      },
    });
    const ges1 = ds.setores.find((s) => s.ges === "01")!;
    const ges2 = ds.setores.find((s) => s.ges === "02" || s.ges === "GES 02")!;
    expect(ges1.fatores.every((f) => !f.avaliacaoOcupacionalConfirmada)).toBe(true);
    expect(ges2.riscosCampoExtras).toHaveLength(1);
  });

  it("11–14: controles eficazes, parciais, ineficazes e sem evidência respeitam regras de eficácia", () => {
    const ctrlEficaz: ControleExistenteAvaliado = {
      id: "c1",
      nome: "Pausa programada formalizada",
      descricao: "Escala formal de micropausas a cada 50 minutos",
      tipoMedida: "Organizacional / Administrativa",
      responsavel: "Coordenação",
      gesAbrangido: "GES 01",
      frequenciaAplicacao: "Diária",
      evidencias: ["Escalas", "Observações de campo"],
      abrangencia: "100% do GES",
      resultadoVerificacao: "Implementado",
      eficacia: "eficaz",
      justificativaTecnica: "Verificado em escala assinada e observação in loco.",
    };
    expect(validarControleExistente(ctrlEficaz).valido).toBe(true);

    const ctrlParcial: ControleExistenteAvaliado = {
      ...ctrlEficaz,
      id: "c2",
      resultadoVerificacao: "Parcialmente implementado",
      eficacia: "parcial",
    };
    expect(validarControleExistente(ctrlParcial).valido).toBe(true);

    const ctrlIneficazMarcadoEficaz: ControleExistenteAvaliado = {
      ...ctrlEficaz,
      id: "c3",
      resultadoVerificacao: "Ineficaz ou com falhas identificadas",
      eficacia: "eficaz",
    };
    expect(validarControleExistente(ctrlIneficazMarcadoEficaz).valido).toBe(false);

    const ctrlSemEvidencia: ControleExistenteAvaliado = {
      ...ctrlEficaz,
      id: "c4",
      evidencias: [],
    };
    expect(validarControleExistente(ctrlSemEvidencia).valido).toBe(false);

    const cjSemProva = avaliarEficaciaConjuntoControles([
      { ...ctrlEficaz, resultadoVerificacao: "Implementação não comprovada", eficacia: "nao_comprovada" },
    ]);
    expect(cjSemProva.permiteReducaoProbabilidade).toBe(false);

    const cjIneficaz = avaliarEficaciaConjuntoControles([
      { ...ctrlEficaz, resultadoVerificacao: "Ineficaz ou com falhas identificadas", eficacia: "ineficaz" },
    ]);
    expect(cjIneficaz.permiteReducaoProbabilidade).toBe(false);
  });

  it("15–17 e 19: critérios de P, S, matriz P×S completa e plano sem duplicar controles eficazes", () => {
    expect(Object.keys(CRITERIOS_PROBABILIDADE_INTERNA)).toHaveLength(5);
    expect(ESCALA_SEVERIDADE_DETALHADA[1].titulo).toContain("S1");
    expect(ESCALA_SEVERIDADE_DETALHADA[5].titulo).toContain("S5");

    const mat = classificarRiscoCompleto({
      probSemControles: 4,
      probAtual: 2,
      sev: 3,
      probResidual: 1,
      permiteReducaoPorControles: true,
    });
    expect(mat.riscoSemControles?.nivel).toBe(12);
    expect(mat.riscoAtual.nivel).toBe(6);
    expect(mat.riscoResidual?.nivel).toBe(3);
    expect(mat.inconsistencias).toEqual([]);

    const matInconsistente = classificarRiscoCompleto({
      probSemControles: 4,
      probAtual: 2,
      sev: 3,
      permiteReducaoPorControles: false,
    });
    expect(matInconsistente.inconsistencias.length).toBeGreaterThan(0);

    expect(() =>
      validarInputAvaliacaoOcupacional({
        empresaId: "emp-1",
        ges: "GES 01",
        origemPerigo: "catalogo_mte",
        perigo: "Baixo controle no trabalho/Falta de autonomia",
        agente: "Ritmo rígido",
        consequencia: "Transtorno mental",
        prob: 2,
        sev: 4,
        probSemControles: 4,
        evidencias: ["Observação das atividades"],
        controlesExistentes: "Apenas documento sem comprovação",
        controlesAvaliados: [
          {
            id: "c-nao",
            nome: "Manual teórico",
            descricao: "Documento sem aplicação comprovada",
            tipoMedida: "Organizacional / Administrativa",
            responsavel: "RH",
            gesAbrangido: "GES 01",
            frequenciaAplicacao: "Não verificada",
            evidencias: ["Procedimentos"],
            abrangencia: "Teórica",
            resultadoVerificacao: "Implementação não comprovada",
            eficacia: "nao_comprovada",
            justificativaTecnica: "Documento existe no papel mas não há adesão em campo.",
          },
        ],
        justificativa: "Tentativa indevida de reduzir P sem controle eficaz.",
        responsavelNome: "Eng. Teste",
        dataAvaliacao: "2026-12-15",
      }),
    ).toThrow(/sem nenhum controle/i);

    const filtroPlano = filtrarMedidasJaCobertasPorControleEficaz(
      ["Pausa programada formalizada", "Redistribuir metas de pico"],
      [
        {
          id: "c-ok",
          nome: "Pausa programada formalizada",
          descricao: "Escala formal",
          tipoMedida: "Organizacional / Administrativa",
          responsavel: "Supervisor",
          gesAbrangido: "GES 01",
          frequenciaAplicacao: "Diária",
          evidencias: ["Escalas"],
          abrangencia: "100%",
          resultadoVerificacao: "Implementado",
          eficacia: "eficaz",
          justificativaTecnica: "Comprovada em campo com escalas assinadas.",
        },
      ],
    );
    expect(filtroPlano.suprimidasPorJaEficaz).toEqual(["Pausa programada formalizada"]);
    expect(filtroPlano.mantidas).toEqual(["Redistribuir metas de pico"]);
  });

  it("20–23: geração da AEP (com Fatores Protetivos e 9 etapas), PGR, sigilo gerencial e auditoria das 38 perguntas", async () => {
    const textosPdf: string[] = [];
    const origCarregar = pdfLoader.carregarJsPdf;
    const loaderSpy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: RealJsPDF, autoTable } = await origCarregar();
      class SpyJsPDF extends RealJsPDF {
        constructor(options?: ConstructorParameters<typeof RealJsPDF>[0]) {
          super(options);
          const origText = this.text.bind(this) as (...args: unknown[]) => SpyJsPDF;
          this.text = ((text: string | string[], ...rest: unknown[]) => {
            if (Array.isArray(text)) textosPdf.push(...text.map(String));
            else textosPdf.push(String(text));
            return origText(text, ...rest);
          }) as unknown as SpyJsPDF["text"];
          this.save = (() => this) as unknown as SpyJsPDF["save"];
        }
      }
      return { jsPDF: SpyJsPDF as unknown as typeof RealJsPDF, autoTable };
    });

    try {
      const integrado = converterRegistrosCampoParaDataset(
        [{ id: "ef1", empresaId: "emp-1", ges: "GES 01", setorNome: "Costura", numTrabalhadores: 5 }],
        [
          {
            id: "av1",
            empresaId: "emp-1",
            ges: "GES 01",
            setorNome: "Costura",
            origemPerigo: "catalogo_mte",
            dimId: "organizacao",
            perigo: "Baixo controle no trabalho/Falta de autonomia",
            agente: "Ritmo fixo observado na costura",
            consequencia: "Transtorno mental; DORT",
            prob: 2,
            sev: 4,
            probSemControles: 4,
            probResidual: 1,
            evidencias: ["Observação das atividades"],
            controlesExistentes: "Revezamento de postos implementado e eficaz",
            justificativa: "Controle verificado reduziu exposição habitual para P2.",
            responsavelNome: "Eng. SST",
            dataAvaliacao: "2026-12-15",
          },
        ],
        DIMENSIONS,
      );

      const ds = buildAepDataset({
        empresa: null,
        empresaNome: "Empresa Completa",
        setorFiltro: "Todos",
        campanhaNome: "2026",
        responsavelTecnico: "Eng. SST",
        respostas: [
          respMock(DIMENSIONS, 4, { id: "a1", setor: "Costura", cargo: "Costureira" }),
          respMock(DIMENSIONS, 4, { id: "a2", setor: "Costura", cargo: "Costureira" }),
          respMock(DIMENSIONS, 4, { id: "a3", setor: "Costura", cargo: "Costureira" }),
          respMock(DIMENSIONS, 2, { id: "sig1", setor: "Portaria", cargo: "PorteiroSigiloso" }),
        ],
        gesPorSetor: { "|COSTURA": "01", "|PORTARIA": "02" },
        gesCadastrados: [
          { codigoEmpresa: "", setor: "Costura", ges: "01" },
          { codigoEmpresa: "", setor: "Portaria", ges: "02" },
        ],
        trabalhadoresPorGes: integrado.trabalhadoresPorGes,
        avaliacoesOcupacionais: integrado.avaliacoesOcupacionais,
        evidenciasCampoPorGes: integrado.evidenciasCampoPorGes,
      });

      expect((ds.fatoresProtetivos ?? []).length).toBeGreaterThan(0);

      await gerarRelatorioAEPpdf(ds, { throwOnError: true, incluirGraficos: false });
      const pdfAep = textosPdf.join("\n").replace(/\s+/g, " ");
      expect(pdfAep).toContain("Etapa 2 — Fatores Protetivos Percebidos no Questionário");
      expect(pdfAep).toContain("Sem controles: 16 (INTOLERÁVEL)");
      expect(pdfAep).toContain("Residual: 4 (TOLERÁVEL)");
      expect(pdfAep).toContain("CONCLUSÃO E RESPONSABILIDADE TÉCNICA");
      expect(pdfAep).not.toContain("PorteiroSigiloso");

      // 21: PGR completo e PGR gerencial (22: confidencialidade)
      textosPdf.length = 0;
      const resumo = montarResumoGerencialEmpresa({
        empresa: { id: "e1", codigo: "EMP", nome: "Empresa Completa" },
        todasRespostas: [
          respMock(DIMENSIONS, 4, { id: "p1", setor: "Costura", cargo: "Costureira", versaoId: "v1" }),
          respMock(DIMENSIONS, 4, { id: "p2", setor: "Costura", cargo: "Costureira", versaoId: "v1" }),
          respMock(DIMENSIONS, 4, { id: "p3", setor: "Costura", cargo: "Costureira", versaoId: "v1" }),
          respMock(DIMENSIONS, 2, { id: "p4", setor: "Portaria", cargo: "PorteiroSigiloso", versaoId: "v1" }),
        ],
        dimensoesDaVersao: DIMENSIONS,
        versoesCatalogo: [{ id: "v1", nome: "Interno v1", codigo: "interno-v1" }],
      });
      await gerarPgrPdfGerencial(resumo);
      await gerarPgrPdf(
        { id: "e1", codigo: "EMP", nome: "Empresa Completa" } as any,
        [respMock(DIMENSIONS, 3, { setor: "Costura", versaoId: "v1" })],
        DIMENSIONS,
        "Interno v1",
      );
      expect(textosPdf.join(" ")).not.toContain("PorteiroSigiloso");

      // 23: Auditoria das 38 perguntas e separação dos 5 módulos
      const resumoAud = resumirAuditoria38Perguntas();
      expect(resumoAud.totalAuditado).toBe(38);
      expect(AUDITORIA_38_PERGUNTAS.some((q) => q.codigo === "of6" && q.moduloDestino === "avaliacao_controles_existentes")).toBe(true);
      expect(MODULOS_PSICOSAFETY).toHaveLength(5);
      expect(REFERENCIA_OFICIAL_COPSOQ_II_BR.quantidadeItensEsperada).toBe(40);
    } finally {
      loaderSpy.mockRestore();
    }
  });
});
