import { describe, expect, it, vi } from "vitest";
import * as pdfLoader from "@/lib/pdf-loader";
import type { Dimension } from "@/lib/copsoq";
import { gerarRelatorioAEPpdf, type AepPdfOptions } from "@/lib/exports/aep-pdf";
import { buildAepDataset, gesMapKey, MTE_MAPA } from "@/lib/exports/aep-data";
import {
  criticidade,
  montarLinha,
  probabilidade,
  relatosOfensivos,
  resultadosDosItens,
} from "@/lib/aep-calculo";
import {
  AGRAVOS,
  AGRAVO_EVENTOS_VIOLENTOS,
  CATALOGO_20,
  enquadrarItem,
  type Perigo,
} from "@/lib/aep-catalogo";
import type { Resposta } from "@/lib/storage";
import { visaoSecao05 } from "./secao05-pdf";

/* Melhorias do núcleo P × S e do PDF da AEP. DADOS FICTÍCIOS. */

const ASSEDIO: Perigo = "Assédio de qualquer natureza no trabalho";
const VIOLENCIA: Perigo = "Eventos violentos ou traumáticos";
const SOBRECARGA: Perigo = "Excesso de demandas no trabalho (sobrecarga)";

const dims: Dimension[] = ["demandas", "organizacao", "relacoes", "interface", "ofensivos"].map(
  (id) => ({
    id,
    title: id,
    description: "",
    questions: CATALOGO_20.filter((i) => i.dominio === id).map((i) => ({
      id: i.codigo,
      text: i.texto,
      scale: [],
      reverse: i.sentido === "invertida",
    })),
  }),
);

/** Todas as respostas no menor risco, com `extra` por cima. */
function resposta(
  setor: string,
  j: number,
  extra: Record<string, number | undefined> = {},
): Resposta {
  const answers: Record<string, number> = {};
  for (const i of CATALOGO_20) answers[i.codigo] = i.sentido === "invertida" ? 5 : 1;
  // Sobrecarga alta em todo mundo, para haver plano de ação.
  for (const c of ["d1", "d2", "d3", "d4"]) answers[c] = 4;
  return {
    id: `${setor}-${j}`,
    codigoEmpresa: "FIC",
    nomeEmpresa: "Empresa Fictícia",
    setor,
    cargo: "Operador",
    answers: { ...answers, ...extra },
    criadoEm: "2026-11-10T10:00:00Z",
    versaoId: "v20",
  } as unknown as Resposta;
}
const grupo = (
  setor: string,
  n: number,
  extra: (j: number) => Record<string, number | undefined> = () => ({}),
) => Array.from({ length: n }, (_, j) => resposta(setor, j, extra(j)));

function montar(rs: Resposta[]) {
  const setores = [...new Set(rs.map((r) => r.setor))];
  const ges = (s: string) => String(setores.indexOf(s) + 1).padStart(2, "0");
  return buildAepDataset({
    empresa: null,
    empresaNome: "Empresa Fictícia",
    setorFiltro: "",
    campanhaNome: "",
    responsavelTecnico: "",
    respostas: rs,
    agruparPorGes: true,
    gesPorSetor: Object.fromEntries(setores.map((s) => [gesMapKey("FIC", s), ges(s)])),
    gesCadastrados: setores.map((s) => ({ codigoEmpresa: "FIC", setor: s, ges: ges(s) })),
    dimensoes: dims,
    rascunho: true,
  });
}

async function gerar(ds: ReturnType<typeof montar>, opts: AepPdfOptions = {}) {
  const tabelas: Array<{ head: string; body: string[][] }> = [];
  const orig = pdfLoader.carregarJsPdf;
  const spy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
    const { jsPDF: Real, autoTable } = await orig();
    class J extends Real {
      constructor(o?: ConstructorParameters<typeof Real>[0]) {
        super(o);
        this.save = (() => this) as unknown as J["save"];
      }
    }
    const tabela = ((doc: never, o: { head?: unknown; body?: unknown }) => {
      tabelas.push({ head: JSON.stringify(o.head ?? ""), body: (o.body ?? []) as string[][] });
      return (autoTable as (d: never, x: unknown) => unknown)(doc, o);
    }) as unknown as typeof autoTable;
    return { jsPDF: J as unknown as typeof Real, autoTable: tabela };
  });
  try {
    await gerarRelatorioAEPpdf(ds, { throwOnError: true, ...opts });
  } finally {
    spy.mockRestore();
  }
  const achar = (t: string) => tabelas.find((x) => x.head.includes(t))?.body;
  return {
    estatistica: achar("GES / Setores")!,
    estatisticaHead: JSON.parse(tabelas.find((x) => x.head.includes("GES / Setores"))!.head)[0],
    inventario: visaoSecao05(tabelas),
    inventarioBruto: visaoSecao05(tabelas),
    plano: achar("Medidas propostas"),
    justificativas: achar("Justificativa do responsável técnico"),
  };
}

describe("P com tolerância de ponto flutuante", () => {
  it("média de itens que dá 20,000000000000004% é P1 (antes virava P2)", () => {
    // Perigo com 3 itens diretos de médias 1; 2,2; 2,2 → criticidade 20% exata.
    const itens = [1, 2.2, 2.2].map((m) => criticidade(m, "direta"));
    const media = itens.reduce((a, b) => a + b, 0) / itens.length;
    expect(media).toBeGreaterThan(20); // o erro de IEEE-754 que causava o bug
    expect(probabilidade(media)).toBe(1);
    // A média 1,8 de um item isolado também fica em P1.
    expect(probabilidade(criticidade(1.8, "direta"))).toBe(1);
  });

  it("no cálculo do perigo (montarLinha), não só na função isolada", () => {
    const linha = montarLinha(
      SOBRECARGA,
      [1, 2.2, 2.2].map((m, i) => ({
        item: { ...CATALOGO_20[i], perigo: SOBRECARGA },
        media: m,
        n: 3,
        criticidade: criticidade(m, "direta"),
      })),
    );
    expect(linha.pQuestionario).toBe(1);
    expect(linha.r).toBe(4);
  });

  it("o mesmo nos outros cortes e no item invertido", () => {
    expect(probabilidade(criticidade(2.6, "direta"))).toBe(2); // 40%
    expect(probabilidade(criticidade(3.4, "direta"))).toBe(3); // 60%
    expect(probabilidade(criticidade(4.2, "direta"))).toBe(4); // 80%
    expect(probabilidade(40.00000000000001)).toBe(2); // média de 1; 2,4; 4,4
    expect(probabilidade(criticidade(4.2, "invertida"))).toBe(1); // 20%
    // Acima do corte de verdade continua subindo.
    expect(probabilidade(20.001)).toBe(2);
  });
});

describe("item com resposta válida tem nota", () => {
  it("2 respostas no item entram na média; resposta fora da escala não conta", () => {
    const dois = [
      { answers: { d1: 5 } },
      { answers: { d1: 5 } },
      { answers: {} },
      { answers: { d1: 0 } }, // fora da escala, não conta
    ];
    const d1 = resultadosDosItens(dois, dims).find((r) => r.item.codigo === "d1")!;
    expect(d1.n).toBe(2);
    expect(d1.criticidade).toBe(100);
  });
});

describe("relato: assédio separado de eventos violentos", () => {
  const base = Array.from({ length: 5 }, () => ({
    answers: Object.fromEntries(CATALOGO_20.map((i) => [i.codigo, 1])),
  }));

  it("só ameaça/violência (of3) → eventos violentos, não assédio", () => {
    const rs = base.map((r, j) => (j === 0 ? { answers: { ...r.answers, of3: 4 } } : r));
    expect(relatosOfensivos(rs, dims)).toEqual([VIOLENCIA]);
  });

  it("gradação: Raramente/Às vezes isolado não é relato; Frequentemente/Sempre é", () => {
    for (const v of [2, 3]) {
      const rs = base.map((r, j) => (j === 0 ? { answers: { ...r.answers, of1: v, of3: v } } : r));
      expect(relatosOfensivos(rs, dims)).toEqual([]);
    }
    for (const v of [4, 5]) {
      const rs = base.map((r, j) => (j === 0 ? { answers: { ...r.answers, of1: v } } : r));
      expect(relatosOfensivos(rs, dims)).toEqual([ASSEDIO]);
    }
  });

  it("gradação: média do tema em 50% ou mais é relato, mesmo só com Às vezes", () => {
    const rs = base.map((r) => ({ answers: { ...r.answers, of1: 3, of2: 3 } }));
    expect(relatosOfensivos(rs, dims)).toEqual([ASSEDIO]);
  });

  it("só humilhação (of1) ou discriminação (of2) → assédio", () => {
    for (const c of ["of1", "of2"]) {
      const rs = base.map((r, j) => (j === 0 ? { answers: { ...r.answers, [c]: 4 } } : r));
      expect(relatosOfensivos(rs, dims)).toEqual([ASSEDIO]);
    }
  });

  it("menos de 3 respondentes: nenhum relato", () => {
    expect(relatosOfensivos([{ answers: { of1: 5, of3: 5 } }], dims)).toEqual([]);
  });

  it("no PDF, cada relato tem sua linha; violência não é rotulada como assédio", async () => {
    const ds = montar([
      ...grupo("Costura", 6, (j) => (j === 0 ? { of3: 4 } : {})),
      ...grupo("Loja", 4),
    ]);
    expect(ds.relatosOfensivos).toEqual([VIOLENCIA]);
    const { inventario, plano } = await gerar(ds);
    const relato = inventario.filter((l) => /Verificação sigilosa/.test(l[0]));
    expect(relato.map((l) => l[1])).toEqual([VIOLENCIA]);
    expect(inventario.some((l) => l[1] === ASSEDIO)).toBe(false);
    // Relato diluído abaixo de R 9 fica só na verificação sigilosa.
    expect((plano ?? []).some((l) => l[1] === VIOLENCIA || l[1] === ASSEDIO)).toBe(false);
  });
});

describe("sigilo de comportamentos ofensivos por GES", () => {
  // Relato em GES com 3+ respostas (Costura).
  const ds = montar([
    ...grupo("Costura", 6, (j) => (j === 0 ? { of1: 5, of3: 5 } : {})),
    ...grupo("Loja", 4),
  ]);

  it("nenhum GES traz linha de assédio ou de eventos violentos", () => {
    expect(ds.relatoOfensivo).toBe(true);
    for (const g of ds.gesInventario) {
      expect(g.perigos?.map((l) => l.perigo)).not.toContain(ASSEDIO);
      expect(g.perigos?.map((l) => l.perigo)).not.toContain(VIOLENCIA);
      expect(g.perigos?.map((l) => l.perigo)).toContain(SOBRECARGA);
    }
  });

  it("seção 03 imprime % de ofensivos por GES (decisão do responsável técnico)", async () => {
    const { estatistica, estatisticaHead } = await gerar(ds);
    const col = estatisticaHead.indexOf("Ofensivos");
    expect(col).toBeGreaterThan(0);
    for (const linha of estatistica) expect(linha[col]).toMatch(/%$/);
  });

  it("seção 05: relato vindo de GES com 3+ respostas mostra a nota geral", async () => {
    const { inventario } = await gerar(ds);
    const linhas = inventario.filter((l) => /Verificação sigilosa/.test(l[0]));
    expect(linhas.map((l) => l[1])).toEqual([ASSEDIO, VIOLENCIA]);
    for (const l of linhas) {
      expect(l[2]).toMatch(/Nota geral do questionário: \d+(,\d)?%\. Houve relato\./);
      expect(l[0]).not.toMatch(/Costura|Loja/);
    }
  });

  it("seção 05: relato só de GES com menos de 3 respostas sai sem nota (sem contraste)", async () => {
    const pequeno = montar([
      ...grupo("Costura", 6),
      ...grupo("Loja", 2, (j) => (j ? {} : { of1: 5 })),
    ]);
    // 8 respondentes no total: o relato vale para a empresa.
    expect(pequeno.relatosOfensivos).toEqual([ASSEDIO]);
    const { inventario } = await gerar(pequeno);
    const l = inventario.find((x) => /Verificação sigilosa/.test(x[0]))!;
    expect(l[2]).toMatch(/Nota geral do questionário: \d+(,\d)?%\. Houve relato\./);
    expect(l[0]).not.toMatch(/Costura|Loja/);
    expect(l[7]).toContain("VERIFICAÇÃO SIGILOSA");
  });

  it("o percentual de ofensivos por GES é impresso, com ou sem relato", async () => {
    const semRelato = montar([...grupo("Costura", 6), ...grupo("Loja", 4)]);
    expect(semRelato.relatoOfensivo).toBe(false);
    const { estatistica, estatisticaHead } = await gerar(semRelato);
    const col = estatisticaHead.indexOf("Ofensivos");
    expect(estatistica.every((l) => /%$/.test(l[col]))).toBe(true);
  });
});

describe("justificativa do P ajustado em campo", () => {
  const ds = montar([...grupo("Costura", 6), ...grupo("Loja", 4)]);
  const rotulo = ds.gesInventario[0].label;
  const ajustesP = { [rotulo]: { "Baixa clareza de papel/função": 4 } };

  it("sem justificativa, o PDF não é gerado", async () => {
    await expect(gerar(ds, { ajustesP })).rejects.toThrow(/sem justificativa/);
    await expect(
      gerar(ds, {
        ajustesP,
        justificativasP: { [rotulo]: { "Baixa clareza de papel/função": "  " } },
      }),
    ).rejects.toThrow(/sem justificativa/);
  });

  it("com justificativa, ela sai impressa na seção 05", async () => {
    const texto = "Visita em 10/11: metas trocadas sem aviso, relatado por toda a equipe.";
    const { inventario, justificativas } = await gerar(ds, {
      ajustesP,
      justificativasP: { [rotulo]: { "Baixa clareza de papel/função": texto } },
    });
    expect(justificativas).toHaveLength(1);
    expect(justificativas![0]).toEqual([
      expect.stringContaining("Costura"),
      "Baixa clareza de papel/função",
      "P1",
      "P4",
      "12",
      "Moderado",
      texto,
    ]);
    const linha = inventario.find((l) => l[1] === "Baixa clareza de papel/função")!;
    expect(linha[5]).toBe("4\najustado");
    expect(linha[7]).toBe("Moderado");
  });

  it("justificativa genérica ou corrompida não entra na tabela", async () => {
    const { justificativas, inventario } = await gerar(ds, {
      ajustesP,
      justificativasP: { [rotulo]: { "Baixa clareza de papel/função": "Medida em campo" } },
    });
    expect(justificativas ?? []).toHaveLength(0);
    const linha = inventario.find((l) => l[1] === "Baixa clareza de papel/função")!;
    expect(linha[5]).toBe("4\najustado");

    const corrompida = await gerar(ds, {
      ajustesP,
      justificativasP: { [rotulo]: { "Baixa clareza de papel/função": "rR= Tc ajuste" } },
    });
    expect(corrompida.justificativas ?? []).toHaveLength(0);
  });
});

describe("plano de ação opcional", () => {
  it("incluirPlanoAcao: false não gera a tabela do plano", async () => {
    const ds = montar([...grupo("Costura", 6), ...grupo("Loja", 4)]);
    expect((await gerar(ds)).plano).toBeDefined();
    expect((await gerar(ds, { incluirPlanoAcao: false })).plano).toBeUndefined();
  });
});

describe("catálogo coerente com o Guia MTE", () => {
  it("agravos = coluna de consequências do Guia (MTE_MAPA), palavra por palavra, salvo eventos violentos", () => {
    for (const [perigo, agravo] of Object.entries(AGRAVOS)) {
      const mte = MTE_MAPA.find((m) => m.perigo === perigo);
      expect(mte, perigo).toBeDefined();
      if (perigo === "Eventos violentos ou traumáticos") {
        // Acréscimo aprovado: lesão física além do texto do Guia, que continua literal.
        expect(mte!.consequencia).toBe("Transtorno mental");
        expect(agravo).toBe("Lesões físicas traumáticas; Transtorno mental");
      } else {
        expect(agravo).toBe(mte!.consequencia);
      }
    }
  });

  it("of3 mostra lesões físicas no inventário, sem mudar S", () => {
    const of3 = CATALOGO_20.find((i) => i.codigo === "of3")!;
    expect(of3.perigo).toBe("Eventos violentos ou traumáticos");
    expect(of3.s).toBe(5);
    expect(AGRAVOS[of3.perigo]).toBe(AGRAVO_EVENTOS_VIOLENTOS);
  });

  it("match exato por texto preserva código, domínio e sentido da pergunta aplicada", () => {
    const d2 = CATALOGO_20.find((i) => i.codigo === "d2")!;
    const e = enquadrarItem("exigencias", { id: "q7", text: d2.texto, reverse: true });
    expect(e).toMatchObject({
      codigo: "q7",
      dominio: "demandas", // alias canônico
      sentido: "invertida",
      perigo: d2.perigo,
      s: d2.s,
    });
    // Sem `reverse` informado, vale o sentido do catálogo.
    expect(enquadrarItem("organizacao", { id: "x", text: CATALOGO_20[4].texto })?.sentido).toBe(
      "invertida",
    );
  });
});
