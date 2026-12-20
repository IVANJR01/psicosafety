import { describe, expect, it, vi } from "vitest";
import * as pdfLoader from "@/lib/pdf-loader";
import { DIMENSIONS } from "@/lib/copsoq";
import { gerarRelatorioAEPpdf } from "@/lib/exports/aep-pdf";
import { gerarInventarioPgrPdf } from "@/lib/exports/pgr-inventario-pdf";
import { buildAepDataset, gesMapKey } from "@/lib/exports/aep-data";
import {
  blocosInventario,
  calcularInventario,
  linhasPlano,
} from "@/lib/exports/aep-conteudo";
import {
  ajustesDasAvaliacoes,
  avaliacaoVazia,
  lerAjustesP,
  lerDetalhesPerigo,
  mesclarAvaliacaoCampo,
  type AvaliacoesCampo,
} from "@/lib/avaliacao-campo";
import type { Resposta } from "@/lib/storage";

/* Ajuste de P salvo e relido. DADOS FICTÍCIOS. */

const SOBRECARGA = "Excesso de demandas no trabalho (sobrecarga)";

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
      cargo: "Operador",
      answers,
      criadoEm: "2026-11-10T10:00:00Z",
      versaoId: "v1",
    } as unknown as Resposta;
  });
}

function montar() {
  const respostas = [...grupo("Costura", 6, 5), ...grupo("Loja", 4, 2)];
  const setores = ["Costura", "Loja"];
  return buildAepDataset({
    empresa: null,
    empresaNome: "Empresa Fictícia",
    setorFiltro: "",
    campanhaNome: "",
    responsavelTecnico: "",
    respostas,
    agruparPorGes: true,
    gesPorSetor: Object.fromEntries(setores.map((s, i) => [gesMapKey("FIC", s), String(i + 1).padStart(2, "0")])),
    gesCadastrados: setores.map((s, i) => ({
      codigoEmpresa: "FIC",
      setor: s,
      ges: String(i + 1).padStart(2, "0"),
    })),
    dimensoes: DIMENSIONS,
    rascunho: true,
  });
}

async function textoPdf(ajustesP: Record<string, Record<string, number>>, justificativasP: Record<string, Record<string, string>>) {
  const textos: string[] = [];
  const tabelas: Array<{ head: string[]; body: string[][] }> = [];
  const orig = pdfLoader.carregarJsPdf;
  const spy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
    const { jsPDF: Real, autoTable } = await orig();
    class J extends Real {
      constructor(o?: ConstructorParameters<typeof Real>[0]) {
        super(o);
        const t = this.text.bind(this) as (...a: unknown[]) => J;
        this.text = ((s: string | string[], ...r: unknown[]) => {
          textos.push(...(Array.isArray(s) ? s : [s]).map(String));
          return t(s, ...r);
        }) as unknown as J["text"];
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
    await gerarRelatorioAEPpdf(montar(), {
      throwOnError: true,
      incluirGraficos: false,
      ajustesP,
      justificativasP,
    });
  } finally {
    spy.mockRestore();
  }
  return {
    texto: textos.join(" ").replace(/\s+/g, " "),
    plano: tabelas.find((t) => t.head.includes("Medidas propostas"))?.body ?? [],
    inventario: tabelas.filter((t) => t.head.includes("Perigo e fonte")).flatMap((t) => t.body),
  };
}

describe("ajuste de P persistido", () => {
  const ds = montar();
  const rotulo = ds.gesInventario.find((g) => /Costura/.test(g.label))!.label;
  const linha = ds.gesInventario.find((g) => g.label === rotulo)!.perigos!.find((l) => l.perigo === SOBRECARGA)!;
  const justificativa = "Visita em 10/12: ritmo menor do que o questionário indicou.";

  it("o questionário deixa a sobrecarga no plano antes do ajuste", () => {
    expect(linha.r).toBeGreaterThanOrEqual(9);
    expect(linhasPlano(calcularInventario(ds)).some((l) => l.perigo === SOBRECARGA && l.ges.includes("Costura"))).toBe(true);
  });

  it("salvar e recarregar o JSON devolve o mesmo P e a mesma justificativa", () => {
    const gravado = {
      [SOBRECARGA]: { p: 1, justificativa },
      "Perigo inventado": { p: 2, justificativa },
      "Baixa clareza de papel/função": { p: 9, justificativa: "curta" },
    };
    const relido = lerAjustesP(JSON.parse(JSON.stringify(gravado)));
    expect(relido[SOBRECARGA]).toMatchObject({ p: 1, justificativa });
    expect(relido["Baixa clareza de papel/função"]).toBeUndefined();
    const avaliacoes: AvaliacoesCampo = {
      [rotulo]: {
        gesChave: rotulo,
        processo: "",
        expostos: null,
        medidas: "",
        exposicao: "",
        perigos: [],
        ajustesP: relido,
      },
    };
    const mapas = ajustesDasAvaliacoes(avaliacoes);
    expect(mapas.ajustes[rotulo]?.[SOBRECARGA]).toBe(1);
    expect(mapas.justificativas[rotulo]?.[SOBRECARGA]).toBe(justificativa);
  });

  it("medidas e exposição do perigo voltam do JSON, sem copiar o plano de ação", () => {
    const gravado = {
      [SOBRECARGA]: {
        p: 1,
        justificativa,
        medidas: "Pausas já existentes",
        exposicao: "Jornada diurna",
      },
    };
    const relido = lerDetalhesPerigo(JSON.parse(JSON.stringify(gravado)));
    expect(relido[SOBRECARGA]).toEqual({
      p: 1,
      justificativa,
      medidas: "Pausas já existentes",
      exposicao: "Jornada diurna",
    });
    const inv = calcularInventario(ds);
    const semCampo = blocosInventario(inv).setores.find((s) => s.label === rotulo)!;
    const vazio = semCampo.perigos.find((p) => p.perigo === SOBRECARGA)!;
    expect(vazio.medidas).toBe("Nenhuma medida implementada");
    const plano = linhasPlano(inv).flatMap((l) => l.medidas);
    expect(plano.length).toBeGreaterThan(0);
    expect(plano).not.toContain("—");
    expect(plano.some((m) => vazio.medidas === m)).toBe(false);
    const comCampo = blocosInventario(inv, undefined, {
      [rotulo]: {
        gesChave: rotulo,
        processo: "",
        expostos: null,
        medidas: "Manter e recordar práticas do plano",
        exposicao: "",
        perigos: [],
        ajustesP: relido,
      },
    });
    const linha = comCampo.setores.find((s) => s.label === rotulo)!.perigos.find((p) => p.perigo === SOBRECARGA)!;
    expect(linha.medidas).toBe("Pausas já existentes");
    expect(linha.exposicao).toBe("Jornada diurna");
    expect(linha.medidas).not.toContain("Manter e recordar");
  });

  it("rascunho sem ajustesP não apaga o ajuste já salvo", () => {
    const salva = {
      ...avaliacaoVazia(rotulo),
      ajustesP: { [SOBRECARGA]: { p: 1, justificativa } },
    };
    const rascunhoAntigo = { ...avaliacaoVazia(rotulo), processo: "Costura em linha" };
    delete rascunhoAntigo.ajustesP;
    const mesclado = mesclarAvaliacaoCampo(salva, rascunhoAntigo, rotulo);
    expect(mesclado.processo).toBe("Costura em linha");
    expect(mesclado.ajustesP?.[SOBRECARGA]).toEqual({ p: 1, justificativa });
  });

  it("ajuste que baixa para Tolerável sai do plano e aparece no inventário", () => {
    const salvos = ajustesDasAvaliacoes({
      [rotulo]: {
        gesChave: rotulo,
        processo: "",
        expostos: null,
        medidas: "",
        exposicao: "",
        perigos: [],
        ajustesP: { [SOBRECARGA]: { p: 1, justificativa } },
      },
    });
    const inv = calcularInventario(ds, salvos.ajustes, salvos.justificativas);
    const ajustada = inv.gesInventario.find((g) => g.label === rotulo)!.perigos!.find((l) => l.perigo === SOBRECARGA)!;
    expect(ajustada.p).toBe(1);
    expect(ajustada.r).toBeLessThan(9);
    expect(ajustada.nivel).toBe("Tolerável");
    expect(ajustada.ajustado).toBe(true);
    expect(linhasPlano(inv).some((l) => l.perigo === SOBRECARGA && /Costura/.test(l.ges))).toBe(false);
    const bloco = blocosInventario(inv).setores.find((s) => s.label === rotulo)!;
    const perigo = bloco.perigos.find((p) => p.perigo === SOBRECARGA)!;
    expect(perigo.p).toBe(1);
    expect(perigo.ajustado).toBe(true);
    expect(perigo.nivel).toBe("Tolerável");
  });

  it("o PDF da AEP imprime o ajuste salvo, a justificativa e tira a linha do plano", async () => {
    const salvos = ajustesDasAvaliacoes({
      [rotulo]: {
        gesChave: rotulo,
        processo: "",
        expostos: null,
        medidas: "",
        exposicao: "",
        perigos: [],
        ajustesP: { [SOBRECARGA]: { p: 1, justificativa } },
      },
    });
    const pdf = await textoPdf(salvos.ajustes, salvos.justificativas);
    expect(pdf.texto).toContain(justificativa);
    expect(pdf.texto).toContain("ajustado");
    const linhaPdf = pdf.inventario.find((l) => l[0].includes(SOBRECARGA) && l[4] === "1\najustado");
    expect(linhaPdf?.[6]).toBe("Tolerável");
    expect(pdf.plano.some((l) => l[1] === SOBRECARGA && /Costura/.test(l[0]))).toBe(false);
  });

  it("o PDF do Inventário PGR imprime a mesma justificativa e tira a linha do plano", async () => {
    const salvos = ajustesDasAvaliacoes({
      [rotulo]: {
        gesChave: rotulo,
        processo: "",
        expostos: null,
        medidas: "",
        exposicao: "",
        perigos: [],
        ajustesP: { [SOBRECARGA]: { p: 1, justificativa } },
      },
    });
    const inv = calcularInventario(ds, salvos.ajustes, salvos.justificativas);
    const textos: string[] = [];
    const tabelas: Array<{ head: string[]; body: string[][] }> = [];
    const orig = pdfLoader.carregarJsPdf;
    const spy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: Real, autoTable } = await orig();
      class J extends Real {
        constructor(o?: ConstructorParameters<typeof Real>[0]) {
          super(o);
          const t = this.text.bind(this) as (...a: unknown[]) => J;
          this.text = ((s: string | string[], ...r: unknown[]) => {
            textos.push(...(Array.isArray(s) ? s : [s]).map(String));
            return t(s, ...r);
          }) as unknown as J["text"];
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
      await gerarInventarioPgrPdf(ds, inv, { salvar: false });
    } finally {
      spy.mockRestore();
    }
    const texto = textos.join(" ").replace(/\s+/g, " ");
    expect(texto).toContain(justificativa);
    expect(texto).toContain("ajustado");
    const plano = tabelas.find((t) => t.head.includes("Medidas propostas"))?.body ?? [];
    expect(plano.some((l) => l[1] === SOBRECARGA && /Costura/.test(l[0]))).toBe(false);
  });
});
