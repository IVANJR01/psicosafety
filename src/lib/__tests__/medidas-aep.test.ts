import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import * as pdfLoader from "@/lib/pdf-loader";
import { vi } from "vitest";
import { DIMENSIONS } from "@/lib/copsoq";
import { gerarRelatorioAEPpdf } from "@/lib/exports/aep-pdf";
import { buildAepDataset, gesMapKey } from "@/lib/exports/aep-data";
import {
  blocosInventario,
  calcularInventario,
  exposicaoImprimivel,
  linhasPlano,
} from "@/lib/exports/aep-conteudo";
import {
  EXEMPLO_EXPOSICAO,
  EXEMPLO_MEDIDAS_EXISTENTES,
  MODELO_ACOES_PLANO,
  MODELO_MEDIDAS_EXISTENTES,
  MODELOS_SETOR,
  TEXTO_NENHUMA_MEDIDA,
  acoesPlanoDoPerigo,
  aplicarModeloAcoesPlano,
  aplicarModeloMedidasExistentes,
  aplicarModeloMedidasNoSetor,
  medidasExistentesImprimiveis,
  medidasExistentesParaGravar,
  modeloDoGes,
  processoImprimivel,
  semPrefixoManter,
  setorDoGes,
  vazouModeloCostura,
} from "@/lib/medidas-aep";
import {
  avaliacaoDoGes,
  avaliacaoVazia,
  efetivoDasAvaliacoes,
  type AvaliacoesCampo,
} from "@/lib/avaliacao-campo";
import type { Resposta } from "@/lib/storage";

const SOBRECARGA = "Excesso de demandas no trabalho (sobrecarga)";
const AUTONOMIA = "Baixo controle no trabalho/Falta de autonomia";

function grupo(setor: string, n: number, demandas: number) {
  return Array.from({ length: n }, (_, j) => {
    const answers: Record<string, number> = {};
    for (const d of DIMENSIONS) {
      const r = d.id === "demandas" || d.id === "interface" ? demandas : 1;
      for (const q of d.questions) answers[q.id] = q.reverse ? 6 - r : r;
    }
    return {
      id: `${setor}-${j}`,
      codigoEmpresa: "FIC",
      nomeEmpresa: "Empresa Fictícia",
      setor,
      cargo: "Costureira",
      answers,
      criadoEm: "2026-11-10T10:00:00Z",
      versaoId: "v1",
    } as unknown as Resposta;
  });
}

function montar() {
  const setores = ["Costura", "Loja", "Limpeza"];
  return buildAepDataset({
    empresa: null,
    empresaNome: "Empresa Fictícia",
    setorFiltro: "",
    campanhaNome: "",
    responsavelTecnico: "",
    respostas: [...grupo("Costura", 6, 5), ...grupo("Loja", 4, 2), ...grupo("Limpeza", 3, 2)],
    agruparPorGes: true,
    gesPorSetor: Object.fromEntries(
      setores.map((s, i) => [gesMapKey("FIC", s), String(i + 1).padStart(2, "0")]),
    ),
    gesCadastrados: setores.map((s, i) => ({
      codigoEmpresa: "FIC",
      setor: s,
      ges: String(i + 1).padStart(2, "0"),
    })),
    dimensoes: DIMENSIONS,
    rascunho: true,
  });
}

describe("NR-01: medidas existentes × plano de ação", () => {
  it("tira o prefixo Manter e o texto vazio vira Nenhuma medida implementada", () => {
    expect(semPrefixoManter("Manter controle de jornada e banco de horas")).toBe(
      "controle de jornada e banco de horas",
    );
    expect(semPrefixoManter("Manter e recordar práticas do plano")).toBe("");
    expect(medidasExistentesImprimiveis("")).toBe(TEXTO_NENHUMA_MEDIDA);
    expect(medidasExistentesImprimiveis("—")).toBe(TEXTO_NENHUMA_MEDIDA);
    expect(medidasExistentesImprimiveis("Revisar distribuição de lotes de produção com a supervisão")).toBe(
      TEXTO_NENHUMA_MEDIDA,
    );
    expect(medidasExistentesParaGravar("Manter pausas já existentes")).toBe("pausas já existentes");
    expect(medidasExistentesParaGravar("Nenhuma medida implementada")).toBe("");
  });

  it("GES 05 Limpeza não imprime rascunho vazado da Costura", () => {
    const clareza =
      "as atribuições definidas por função (costureira/auxiliar), a orientação inicial na admissão e o repasse de especificações das peças pela supervisão.";
    const sobrecarga =
      "o controle de jornada e banco de horas, o respeito ao intervalo intrajornada e a distribuição de lotes de produção acompanhada pela supervisão.";
    expect(vazouModeloCostura(clareza)).toBe(true);
    expect(vazouModeloCostura(sobrecarga)).toBe(true);
    expect(
      medidasExistentesImprimiveis(clareza, "GES 05 — LIMPEZA", "Baixa clareza de papel/função"),
    ).toBe(MODELOS_SETOR.limpeza.medidas["Baixa clareza de papel/função"]);
    expect(
      medidasExistentesImprimiveis(clareza, "GES 05 — LIMPEZA", "Baixa clareza de papel/função"),
    ).not.toMatch(/costureira|especificações das peças/i);
    expect(medidasExistentesImprimiveis(clareza, "GES 02 — COSTURA", "Baixa clareza de papel/função")).toMatch(
      /costureira/i,
    );
    expect(medidasExistentesImprimiveis(sobrecarga, "GES 05 — LIMPEZA", SOBRECARGA)).toContain(
      "higienização",
    );
    expect(medidasExistentesImprimiveis("", "GES 05 — LIMPEZA", SOBRECARGA)).toBe(TEXTO_NENHUMA_MEDIDA);
  });

  it("cabeçalho do GES acha efetivo/processo mesmo com traço diferente na chave", () => {
    const ds = montar();
    const rotulo = ds.gesInventario.find((g) => /Limpeza/.test(g.label))!.label;
    const chaveSalva = rotulo.replace(/[—–]/g, "-");
    expect(chaveSalva).not.toBe(rotulo);
    const avaliacaoCampo: AvaliacoesCampo = {
      [chaveSalva]: {
        ...avaliacaoVazia(chaveSalva),
        processo: "Higienização de piso, sanitários e áreas comuns",
        expostos: 2,
      },
    };
    expect(avaliacaoDoGes(avaliacaoCampo, rotulo)?.expostos).toBe(2);
    const efetivo = efetivoDasAvaliacoes(avaliacaoCampo);
    const limpeza = blocosInventario(calcularInventario(ds), efetivo, avaliacaoCampo).setores.find((s) =>
      /Limpeza/.test(s.label),
    )!;
    expect(limpeza.expostos).toBe("2");
    expect(limpeza.processo).toBe("Higienização de piso, sanitários e áreas comuns");
  });

  it("modelos de medidas existentes não usam Manter nem verbo de ação", () => {
    expect(MODELO_MEDIDAS_EXISTENTES[SOBRECARGA]).toBe(`${EXEMPLO_MEDIDAS_EXISTENTES}.`);
    for (const [perigo, texto] of Object.entries(MODELO_MEDIDAS_EXISTENTES)) {
      expect(texto, perigo).not.toMatch(/^(?:Manter|Revisar|Acompanhar|Aferir)\b/i);
      const acoes = MODELO_ACOES_PLANO[perigo as keyof typeof MODELO_ACOES_PLANO]!;
      expect(acoes.join("\n")).toMatch(/^Revisar/m);
      expect(acoes.join("\n")).toMatch(/^Acompanhar/m);
      expect(acoes.join("\n")).toMatch(/^Aferir/m);
      expect(acoes.some((a) => /^Manter\b/i.test(a))).toBe(false);
    }
  });

  it("exposição recusa medida copiada e número isolado de R", () => {
    expect(exposicaoImprimivel("8", 8)).toBe("—");
    expect(exposicaoImprimivel("8 horas/dia")).toBe("8 horas/dia");
    expect(exposicaoImprimivel(EXEMPLO_EXPOSICAO)).toBe(EXEMPLO_EXPOSICAO);
    expect(exposicaoImprimivel(MODELO_MEDIDAS_EXISTENTES[SOBRECARGA])).toBe("—");
    expect(exposicaoImprimivel("Manter controle de jornada")).toBe("—");
    expect(exposicaoImprimivel("Jornada diurna, 8h, segunda a sexta")).toBe(
      "Jornada diurna, 8h, segunda a sexta",
    );
  });

  it("aplicar modelo não sobrescreve o que o técnico já salvou", () => {
    const vazio = aplicarModeloMedidasExistentes({
      perigo: SOBRECARGA,
      atual: "",
      salvo: "",
    });
    expect(vazio.aplicou).toBe(true);
    expect(vazio.texto).toBe(MODELO_MEDIDAS_EXISTENTES[SOBRECARGA]);

    const salvo = aplicarModeloMedidasExistentes({
      perigo: SOBRECARGA,
      atual: "Pausas já existentes",
      salvo: "Pausas já existentes",
    });
    expect(salvo.aplicou).toBe(false);
    expect(salvo.recusou).toBe(true);
    expect(salvo.texto).toBe("Pausas já existentes");

    const rascunho = aplicarModeloMedidasExistentes({
      perigo: AUTONOMIA,
      atual: "Diálogo com a supervisão (rascunho)",
      salvo: "",
    });
    expect(rascunho.recusou).toBe(true);
    expect(rascunho.texto).toContain("rascunho");

    const planoSalvo = aplicarModeloAcoesPlano({
      perigo: SOBRECARGA,
      atual: "Sugestão automática",
      salvo: "Pausas programadas\nRevezamento",
    });
    expect(planoSalvo.recusou).toBe(true);
    expect(planoSalvo.texto).toBe("Sugestão automática");

    const planoVazio = aplicarModeloAcoesPlano({
      perigo: SOBRECARGA,
      atual: "Sugestão automática",
      salvo: "",
    });
    expect(planoVazio.aplicou).toBe(true);
    expect(planoVazio.texto).toContain("Revisar distribuição de lotes");
  });

  it("aplicar no setor preenche só campos vazios", () => {
    const r = aplicarModeloMedidasNoSetor({
      gesChave: "GES 02 — COSTURA",
      perigos: [SOBRECARGA, AUTONOMIA],
      extras: [],
      ajustesP: {
        [AUTONOMIA]: { justificativa: "", medidas: "Pausas fisiológicas já combinadas" },
      },
      salvo: {
        ajustesP: {
          [AUTONOMIA]: { medidas: "Pausas fisiológicas já combinadas" },
        },
        perigos: [],
      },
    });
    expect(r.aplicados).toBeGreaterThanOrEqual(1);
    expect(r.recusados).toBeGreaterThanOrEqual(1);
    expect(r.ajustesP[SOBRECARGA]?.medidas).toBe(MODELO_MEDIDAS_EXISTENTES[SOBRECARGA]);
    expect(r.ajustesP[AUTONOMIA]?.medidas).toBe("Pausas fisiológicas já combinadas");
    expect(r.processo).toBe(MODELOS_SETOR.costura.processo);
    expect(r.ajustesP[SOBRECARGA]?.exposicao).toBe(EXEMPLO_EXPOSICAO);
  });

  it("rascunho dos demais GES da Holanda não copia Costura e não inventa efetivo", () => {
    expect(setorDoGes("GES 01 — ADMINISTRATIVO")).toBe("administrativo");
    expect(setorDoGes("GES 03 — SEPARAÇÃO")).toBe("separacao");
    expect(setorDoGes("GES 04 — LOJA")).toBe("loja");
    expect(setorDoGes("GES 05 — LIMPEZA")).toBe("limpeza");

    const limpeza = aplicarModeloMedidasNoSetor({
      gesChave: "GES 05 — LIMPEZA",
      perigos: [SOBRECARGA, AUTONOMIA],
      extras: [],
      ajustesP: {},
      salvo: undefined,
    });
    expect(limpeza.processo).toBe(MODELOS_SETOR.limpeza.processo);
    expect(limpeza.ajustesP[SOBRECARGA]?.medidas).toContain("rotinas de higienização");
    expect(JSON.stringify(limpeza)).not.toMatch(/costureira/i);
    expect(JSON.stringify(limpeza)).not.toContain("efetivo");

    const loja = modeloDoGes("GES 04 — LOJA");
    expect(loja.medidas[SOBRECARGA]).toContain("fila e do atendimento");
    expect(loja.acoes[SOBRECARGA]!.join("\n")).toMatch(/^Revisar/m);
    expect(loja.processo).toContain("Atendimento ao público");

    const adm = modeloDoGes("GES 01 — ADMINISTRATIVO");
    expect(adm.medidas["Baixa clareza de papel/função"]).toContain("auxiliar administrativo");
    expect(adm.medidas["Baixa clareza de papel/função"]).not.toMatch(/costureira/i);

    const sep = modeloDoGes("GES 03 — SEPARAÇÃO");
    expect(sep.processo).toContain("Separação e conferência");
    expect(sep.medidas[SOBRECARGA]).toContain("lotes de separação");
    expect(acoesPlanoDoPerigo(SOBRECARGA, "GES 05 — LIMPEZA")).toEqual(
      MODELOS_SETOR.limpeza.acoes[SOBRECARGA],
    );
    expect(acoesPlanoDoPerigo(SOBRECARGA, "GES 02 — COSTURA")).toEqual(MODELO_ACOES_PLANO[SOBRECARGA]);

    for (const [setor, modelo] of Object.entries(MODELOS_SETOR)) {
      expect(modelo.exposicao, setor).toBe(EXEMPLO_EXPOSICAO);
      for (const [perigo, texto] of Object.entries(modelo.medidas)) {
        expect(texto, `${setor} ${perigo}`).not.toMatch(/^(?:Manter|Revisar|Acompanhar|Aferir)\b/i);
      }
      for (const [perigo, acoes] of Object.entries(modelo.acoes)) {
        expect(acoes.join("\n"), `${setor} ${perigo}`).toMatch(/^Revisar/m);
        expect(acoes.join("\n"), `${setor} ${perigo}`).toMatch(/^Acompanhar/m);
        expect(acoes.join("\n"), `${setor} ${perigo}`).toMatch(/^Aferir/m);
      }
    }
  });

  it("cabeçalho vazio dos GES da Holanda recebe o processo do modelo, sem inventar efetivo", async () => {
    expect(processoImprimivel("", "GES 01 — ADMINISTRATIVO")).toBe(MODELOS_SETOR.administrativo.processo);
    expect(processoImprimivel("  ", "GES 03 — SEPARAÇÃO")).toBe(MODELOS_SETOR.separacao.processo);
    expect(processoImprimivel("", "GES 04 — LOJA")).toBe(MODELOS_SETOR.loja.processo);
    expect(processoImprimivel("", "GES 05 — LIMPEZA")).toBe(MODELOS_SETOR.limpeza.processo);
    expect(processoImprimivel("", "GES 02 — COSTURA")).toBe(MODELOS_SETOR.costura.processo);
    expect(processoImprimivel("Processo já salvo em campo", "GES 05 — LIMPEZA")).toBe(
      "Processo já salvo em campo",
    );
    expect(processoImprimivel("", "GES 99 — Apoio")).toBe("");

    const setoresHolanda = [
      ["Administrativo", "01"],
      ["Costura", "02"],
      ["Separação", "03"],
      ["Loja", "04"],
      ["Limpeza", "05"],
    ] as const;
    const ds = buildAepDataset({
      empresa: null,
      empresaNome: "M G HOLANDA",
      setorFiltro: "",
      campanhaNome: "",
      responsavelTecnico: "",
      respostas: setoresHolanda.flatMap(([setor], i) => grupo(setor, i === 1 ? 6 : 3, 2)),
      agruparPorGes: true,
      gesPorSetor: Object.fromEntries(
        setoresHolanda.map(([setor, ges]) => [gesMapKey("FIC", setor), ges]),
      ),
      gesCadastrados: setoresHolanda.map(([setor, ges]) => ({
        codigoEmpresa: "FIC",
        setor,
        ges: `GES ${ges}`,
      })),
      dimensoes: DIMENSIONS,
      rascunho: true,
    });
    const blocos = blocosInventario(calcularInventario(ds), undefined, {});
    for (const s of blocos.setores) {
      expect(s.processo, s.label).toBe(modeloDoGes(s.label).processo);
      expect(s.processo, s.label).not.toBe("—");
      expect(s.expostos, s.label).toBe("—");
    }

    const tabelas: Array<{ head: string[]; body: string[][] }> = [];
    const orig = pdfLoader.carregarJsPdf;
    const spy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: Real, autoTable } = await orig();
      class J extends Real {
        constructor(o?: ConstructorParameters<typeof Real>[0]) {
          super(o);
          this.save = (() => this) as unknown as J["save"];
        }
      }
      const tabela = ((doc: never, o: { head?: string[][]; body?: unknown }) => {
        tabelas.push({ head: o.head?.[0] ?? [], body: (o.body ?? []) as string[][] });
        return (autoTable as (d: never, x: unknown) => unknown)(doc, o);
      }) as unknown as typeof autoTable;
      return { jsPDF: J as unknown as typeof Real, autoTable: tabela };
    });
    try {
      await gerarRelatorioAEPpdf(ds, { throwOnError: true, incluirGraficos: false });
    } finally {
      spy.mockRestore();
    }
    const setoresPdf = tabelas.filter((t) => t.head.includes("Processo, ambiente ou atividade"));
    expect(setoresPdf.length).toBe(blocos.setores.length);
    for (const t of setoresPdf) {
      expect(t.body[0][1]).toBe("—");
      expect(t.body[0][2]).not.toBe("—");
    }
    expect(setoresPdf.find((t) => /Administrativo/.test(t.body[0][0]))!.body[0][2]).toBe(
      MODELOS_SETOR.administrativo.processo,
    );
    expect(setoresPdf.find((t) => /Costura/.test(t.body[0][0]))!.body[0][2]).toBe(MODELOS_SETOR.costura.processo);
    expect(setoresPdf.find((t) => /Separação/.test(t.body[0][0]))!.body[0][2]).toBe(MODELOS_SETOR.separacao.processo);
    expect(setoresPdf.find((t) => /Loja/.test(t.body[0][0]))!.body[0][2]).toBe(MODELOS_SETOR.loja.processo);
    expect(setoresPdf.find((t) => /Limpeza/.test(t.body[0][0]))!.body[0][2]).toBe(MODELOS_SETOR.limpeza.processo);
    const sec03 = tabelas.find((t) => t.head.includes("Efetivo total"))!;
    expect(sec03.body.every((l) => l[2] === "—")).toBe(true);
  });

  it("inventário vazio mostra Nenhuma; salvo aparece igual na tela e no plano não copia", () => {
    const ds = montar();
    const rotulo = ds.gesInventario.find((g) => /Costura/.test(g.label))!.label;
    const inv = calcularInventario(ds);
    const vazio = blocosInventario(inv).setores
      .find((s) => s.label === rotulo)!
      .perigos.find((p) => p.perigo === SOBRECARGA)!;
    expect(vazio.medidas).toBe(TEXTO_NENHUMA_MEDIDA);
    expect(vazio.exposicao).toBe("—");

    const avaliacoes: AvaliacoesCampo = {
      [rotulo]: {
        ...avaliacaoVazia(rotulo),
        ajustesP: {
          [SOBRECARGA]: {
            justificativa: "",
            medidas: "Manter controle de jornada e banco de horas",
            exposicao: "Jornada diurna, 8h",
          },
        },
      },
    };
    const com = blocosInventario(inv, undefined, avaliacoes)
      .setores.find((s) => s.label === rotulo)!
      .perigos.find((p) => p.perigo === SOBRECARGA)!;
    expect(com.medidas).toBe("controle de jornada e banco de horas");
    expect(com.exposicao).toBe("Jornada diurna, 8h");
    expect(com.medidas).not.toMatch(/^Manter/i);

    const plano = linhasPlano(inv).find((l) => l.perigo === SOBRECARGA && /Costura/.test(l.ges))!;
    expect(plano.medidas).toEqual(MODELO_ACOES_PLANO[SOBRECARGA]);
    expect(plano.medidas.join(" ")).toMatch(/Revisar|Acompanhar|Aferir/);
    expect(plano.medidas.some((m) => /^Manter\b/i.test(m))).toBe(false);
    expect(plano.medidas).not.toContain(com.medidas);
  });

  it("PDF da AEP imprime o texto salvo no banco, não o modelo", async () => {
    const ds = montar();
    const rotulo = ds.gesInventario.find((g) => /Costura/.test(g.label))!.label;
    const salvo = "Pausas já existentes na costura";
    const avaliacaoCampo: AvaliacoesCampo = {
      [rotulo]: {
        ...avaliacaoVazia(rotulo),
        processo: "Costura de peças em linha",
        expostos: 18,
        ajustesP: {
          [SOBRECARGA]: {
            justificativa: "",
            medidas: salvo,
            exposicao: "Jornada diurna, 8h",
          },
        },
      },
    };
    const web = blocosInventario(calcularInventario(ds), undefined, avaliacaoCampo)
      .setores.find((s) => s.label === rotulo)!
      .perigos.find((p) => p.perigo === SOBRECARGA)!;
    expect(web.medidas).toBe(salvo);
    expect(web.exposicao).toBe("Jornada diurna, 8h");

    const tabelas: Array<{ head: string[]; body: string[][] }> = [];
    const orig = pdfLoader.carregarJsPdf;
    const spy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: Real, autoTable } = await orig();
      class J extends Real {
        constructor(o?: ConstructorParameters<typeof Real>[0]) {
          super(o);
          this.save = (() => this) as unknown as J["save"];
        }
      }
      const tabela = ((doc: never, o: { head?: string[][]; body?: unknown }) => {
        tabelas.push({ head: o.head?.[0] ?? [], body: (o.body ?? []) as string[][] });
        return (autoTable as (d: never, x: unknown) => unknown)(doc, o);
      }) as unknown as typeof autoTable;
      return { jsPDF: J as unknown as typeof Real, autoTable: tabela };
    });
    try {
      await gerarRelatorioAEPpdf(ds, {
        throwOnError: true,
        incluirGraficos: false,
        avaliacaoCampo,
        efetivoPorGes: efetivoDasAvaliacoes(avaliacaoCampo),
      });
    } finally {
      spy.mockRestore();
    }
    const riscos = tabelas.filter((t) => t.head.includes("Perigo e fonte"));
    const linha = riscos.flatMap((t) => t.body).find((l) => l[0].includes(SOBRECARGA));
    expect(linha?.[2]).toBe(salvo);
    expect(linha?.[3]).toBe("Jornada diurna, 8h");
    expect(linha?.[2]).not.toBe(MODELO_MEDIDAS_EXISTENTES[SOBRECARGA]);
    const setorPdf = tabelas.find(
      (t) => t.head.includes("Processo, ambiente ou atividade") && t.body.some((l) => /Costura/.test(l[0])),
    );
    expect(setorPdf?.body[0][1]).toBe("18");
    expect(setorPdf?.body[0][2]).toBe("Costura de peças em linha");
    const sec03 = tabelas.find((t) => t.head.includes("Efetivo total"));
    expect(sec03?.body.find((l) => /Costura/.test(l[0]))?.[2]).toBe("18");
  });

  it("PDF da Loja imprime processo e medidas do GES 04, sem texto de Costura", async () => {
    const ds = montar();
    const rotulo = ds.gesInventario.find((g) => /Loja/.test(g.label))!.label;
    const modelo = MODELOS_SETOR.loja;
    const avaliacaoCampo: AvaliacoesCampo = {
      [rotulo]: {
        ...avaliacaoVazia(rotulo),
        processo: modelo.processo,
        expostos: 3,
        ajustesP: {
          [SOBRECARGA]: {
            justificativa: "",
            medidas: modelo.medidas[SOBRECARGA],
            exposicao: modelo.exposicao,
          },
        },
      },
    };
    const web = blocosInventario(calcularInventario(ds), efetivoDasAvaliacoes(avaliacaoCampo), avaliacaoCampo)
      .setores.find((s) => s.label === rotulo)!;
    expect(web.processo).toBe(modelo.processo);
    expect(web.expostos).toBe("3");
    expect(web.perigos.find((p) => p.perigo === SOBRECARGA)?.medidas).not.toMatch(/costureira|lotes de produção/i);

    const tabelas: Array<{ head: string[]; body: string[][] }> = [];
    const orig = pdfLoader.carregarJsPdf;
    const spy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: Real, autoTable } = await orig();
      class J extends Real {
        constructor(o?: ConstructorParameters<typeof Real>[0]) {
          super(o);
          this.save = (() => this) as unknown as J["save"];
        }
      }
      const tabela = ((doc: never, o: { head?: string[][]; body?: unknown }) => {
        tabelas.push({ head: o.head?.[0] ?? [], body: (o.body ?? []) as string[][] });
        return (autoTable as (d: never, x: unknown) => unknown)(doc, o);
      }) as unknown as typeof autoTable;
      return { jsPDF: J as unknown as typeof Real, autoTable: tabela };
    });
    try {
      await gerarRelatorioAEPpdf(ds, {
        throwOnError: true,
        incluirGraficos: false,
        avaliacaoCampo,
        efetivoPorGes: efetivoDasAvaliacoes(avaliacaoCampo),
      });
    } finally {
      spy.mockRestore();
    }
    const setorPdf = tabelas.find(
      (t) => t.head.includes("Processo, ambiente ou atividade") && t.body.some((l) => /Loja/.test(l[0])),
    );
    expect(setorPdf?.body[0][1]).toBe("3");
    expect(setorPdf?.body[0][2]).toBe(modelo.processo);
    expect(tabelas.find((t) => t.head.includes("Efetivo total"))?.body.find((l) => /Loja/.test(l[0]))?.[2]).toBe("3");
    const sobrecargaLoja = web.perigos.find((p) => p.perigo === SOBRECARGA)!;
    const riscos = tabelas.filter((t) => t.head.includes("Perigo e fonte"));
    const idx = tabelas
      .filter((t) => t.head.includes("Processo, ambiente ou atividade"))
      .findIndex((t) => t.body.some((l) => /Loja/.test(l[0])));
    expect(riscos[idx]?.body.find((l) => l[0].includes(SOBRECARGA))?.[2]).toBe(sobrecargaLoja.medidas);
    expect(riscos[idx]?.body.find((l) => l[0].includes(SOBRECARGA))?.[3]).toBe(EXEMPLO_EXPOSICAO);
  });

  it("PDF da Limpeza não imprime costureira/peças; cabeçalho usa a chave equivalente", async () => {
    const ds = montar();
    const rotulo = ds.gesInventario.find((g) => /Limpeza/.test(g.label))!.label;
    const chaveSalva = rotulo.replace(/[—–]/g, "-");
    const clareza = "Baixa clareza de papel/função";
    const avaliacaoCampo: AvaliacoesCampo = {
      [chaveSalva]: {
        ...avaliacaoVazia(chaveSalva),
        processo: MODELOS_SETOR.limpeza.processo,
        expostos: 2,
        ajustesP: {
          [clareza]: {
            justificativa: "",
            medidas:
              "Atribuições definidas por função (costureira/auxiliar); orientação inicial na admissão e repasse de especificações das peças pela supervisão.",
          },
        },
      },
    };
    const web = blocosInventario(
      calcularInventario(ds),
      efetivoDasAvaliacoes(avaliacaoCampo),
      avaliacaoCampo,
    ).setores.find((s) => /Limpeza/.test(s.label))!;
    expect(web.expostos).toBe("2");
    expect(web.processo).toBe(MODELOS_SETOR.limpeza.processo);
    expect(web.perigos.find((p) => p.perigo === clareza)?.medidas).toBe(
      MODELOS_SETOR.limpeza.medidas[clareza],
    );
    expect(web.perigos.find((p) => p.perigo === clareza)?.medidas).not.toMatch(/costureira/i);

    const tabelas: Array<{ head: string[]; body: string[][] }> = [];
    const orig = pdfLoader.carregarJsPdf;
    const spy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: Real, autoTable } = await orig();
      class J extends Real {
        constructor(o?: ConstructorParameters<typeof Real>[0]) {
          super(o);
          this.save = (() => this) as unknown as J["save"];
        }
      }
      const tabela = ((doc: never, o: { head?: string[][]; body?: unknown }) => {
        tabelas.push({ head: o.head?.[0] ?? [], body: (o.body ?? []) as string[][] });
        return (autoTable as (d: never, x: unknown) => unknown)(doc, o);
      }) as unknown as typeof autoTable;
      return { jsPDF: J as unknown as typeof Real, autoTable: tabela };
    });
    try {
      await gerarRelatorioAEPpdf(ds, {
        throwOnError: true,
        incluirGraficos: false,
        avaliacaoCampo,
        efetivoPorGes: efetivoDasAvaliacoes(avaliacaoCampo),
      });
    } finally {
      spy.mockRestore();
    }
    const setorPdf = tabelas.find(
      (t) => t.head.includes("Processo, ambiente ou atividade") && t.body.some((l) => /Limpeza/.test(l[0])),
    );
    expect(setorPdf?.body[0][1]).toBe("2");
    expect(setorPdf?.body[0][2]).toBe(MODELOS_SETOR.limpeza.processo);
    expect(tabelas.find((t) => t.head.includes("Efetivo total"))?.body.find((l) => /Limpeza/.test(l[0]))?.[2]).toBe(
      "2",
    );
    const riscos = tabelas.filter((t) => t.head.includes("Perigo e fonte"));
    const idx = tabelas
      .filter((t) => t.head.includes("Processo, ambiente ou atividade"))
      .findIndex((t) => t.body.some((l) => /Limpeza/.test(l[0])));
    const linha = riscos[idx]?.body.find((l) => l[0].includes(clareza));
    expect(linha?.[2]).toContain("auxiliar de limpeza");
    expect(linha?.[2]).not.toMatch(/costureira|especificações das peças/i);
    const dificil = riscos.flatMap((t) => t.body).filter((l) => /difícil comunicação/.test(l[0]));
    expect(dificil.length).toBeGreaterThan(0);
    expect(dificil.every((l) => (l[0].match(/Trabalho em condições de difícil comunicação/g) ?? []).length === 1)).toBe(
      true,
    );
  });

  it("botão Aplicar modelo do setor existe e o inventário não puxa recomendações do plano", () => {
    const telas = readFileSync("src/components/admin/AepTelas.tsx", "utf8");
    const edicao = readFileSync("src/components/admin/AvaliacaoCampoEdicao.tsx", "utf8");
    expect(telas).toContain("Aplicar modelo do setor");
    expect(edicao).toContain("Aplicar modelo do setor");
    expect(edicao).not.toMatch(/getRecomendacoesPorFaixa/);
    expect(edicao).toContain("aplicarModeloMedidasNoSetor");
  });
});
