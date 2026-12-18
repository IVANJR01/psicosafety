import { writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import * as pdfLoader from "@/lib/pdf-loader";
import { DIMENSIONS, type Dimension } from "@/lib/copsoq";
import { gerarRelatorioAEPpdf } from "@/lib/exports/aep-pdf";
import {
  buildAepDataset,
  dominiosNaoMedidos,
  gesMapKey,
  linhasInventarioDoGes,
  mteParaDimensao,
  textoClassificacaoProvisoria,
} from "@/lib/exports/aep-data";
import type { Resposta } from "@/lib/storage";

/* Inventário com todos os fatores e relato de assédio que a média esconde. DADOS FICTÍCIOS. */

type Riscos = Record<string, number | undefined>;

/** risco 1..5 por domínio (padrão 1 = menor); `undefined` explícito = não respondeu. */
function grupo(setor: string, n: number, riscos: Riscos = {}, dims: Dimension[] = DIMENSIONS) {
  return Array.from({ length: n }, (_, j) => {
    const answers: Record<string, number> = {};
    for (const d of dims) {
      const r = d.id in riscos ? riscos[d.id] : 1;
      if (r) for (const q of d.questions) answers[q.id] = q.reverse ? 6 - r : r;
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
    dimensoes: DIMENSIONS,
    rascunho: true,
  });
}

/**
 * Inventário (8 colunas, NR-01 1.5.7.3.2) na visão semântica usada pelos
 * testes: [GES, perigo, fonte/nota, agravos, medidas existentes, P × S].
 */
const visaoInventario = (body: string[][]) =>
  body.map((l) => {
    const [perigo, ...fonte] = String(l[2] ?? "").split("\n");
    return [l[0], perigo, fonte.join("\n"), l[3], l[5], l[7]];
  });

async function gerar(ds: ReturnType<typeof montar>, arquivo?: string) {
  const textos: string[] = [];
  const tabelas: Array<{ head: string; body: string[][] }> = [];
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
        this.save = (() => {
          if (arquivo) writeFileSync(arquivo, Buffer.from(this.output("arraybuffer")));
          return this;
        }) as unknown as J["save"];
      }
    }
    const tabela = ((doc: never, o: { head?: unknown; body?: unknown }) => {
      tabelas.push({ head: JSON.stringify(o.head ?? ""), body: (o.body ?? []) as string[][] });
      return (autoTable as (d: never, x: unknown) => unknown)(doc, o);
    }) as unknown as typeof autoTable;
    return { jsPDF: J as unknown as typeof Real, autoTable: tabela };
  });
  try {
    await gerarRelatorioAEPpdf(ds, { throwOnError: true, incluirGraficos: false });
  } finally {
    spy.mockRestore();
  }
  return {
    texto: textos.join(" ").replace(/\s+/g, " "),
    inventario: visaoInventario(tabelas.find((t) => t.head.includes("(i) P × S"))!.body),
    inventarioBruto: tabelas.find((t) => t.head.includes("(i) P × S"))!.body,
    plano: tabelas.find((t) => t.head.includes("Medidas sugeridas"))!.body,
  };
}

const ASSEDIO = "Assédio de qualquer natureza no trabalho";
const SOBRECARGA = "Excesso de demandas no trabalho (sobrecarga)";
/** O nome do GES só vem na primeira linha dele; as seguintes herdam. */
const doGes = (linhas: string[][], ges: string) => {
  let atual = "";
  return linhas.filter((l) => (atual = l[0] || atual).includes(ges));
};

describe("inventário e plano trazem todos os fatores do GES", () => {
  const ds = montar(
    grupo("Produção", 18, { demandas: 4, organizacao: 4, relacoes: 5, ofensivos: 4 }),
  );

  it("assédio de 75% não some: vai para a linha sigilosa da empresa, não para o GES", async () => {
    const { inventario, plano } = await gerar(ds);
    const inv = doGes(inventario, "Produção").map((l) => l[1]);
    // Uma linha por perigo do Guia MTE, sem repetir.
    expect(new Set(inv).size).toBe(inv.length);
    expect(inv).toContain(SOBRECARGA);
    // Com relato, o GES não mostra assédio (indicaria o setor do relato)...
    expect(inv).not.toContain(ASSEDIO);
    // ...mas o assédio está no inventário e no plano, na linha da empresa.
    for (const tabela of [inventario, plano]) {
      expect(tabela.some((l) => l[1] === ASSEDIO && /Todos os setores/.test(l[0]))).toBe(true);
    }
  });

  it("Demandas e Interface viram uma linha só de sobrecarga, com o maior risco", () => {
    const linhas = linhasInventarioDoGes(ds.setores[0]);
    const sobrecarga = linhas.filter((l) => mteParaDimensao(l.fator.dim).perigo === SOBRECARGA);
    expect(sobrecarga).toHaveLength(1);
    expect(sobrecarga[0].fator.dim.id).toBe("demandas");
    expect(sobrecarga[0].indicios.map((f) => f.dim.id).sort()).toEqual(["demandas", "interface"]);
  });

  it("Saúde e bem-estar continua fora do inventário", () => {
    expect(linhasInventarioDoGes(ds.setores[0]).some((l) => l.fator.dim.id === "saude")).toBe(
      false,
    );
  });
});

describe("relato de comportamento ofensivo", () => {
  it("1 relato em 22 gera verificação sigilosa, sem setor nem contagem", async () => {
    const ds = montar([
      ...grupo("Costura", 18),
      ...grupo("Loja", 1, { ofensivos: 5 }),
      ...grupo("Limpeza", 3),
    ]);
    expect(ds.relatoOfensivo).toBe(true);
    const { inventario, plano } = await gerar(ds);
    for (const tabela of [inventario, plano]) {
      // A linha do RELATO é uma só e não diz de onde veio.
      const linhas = tabela.filter((l) => l[1] === ASSEDIO && /sigilo/.test(l[0]));
      expect(linhas).toHaveLength(1);
      expect(linhas[0].join(" ")).not.toMatch(/Costura|Loja|Limpeza|\d+ (pessoa|resposta)/);
    }
    expect(plano[0][1]).toBe(ASSEDIO); // primeira do plano
    // O relato veio de um GES com menos de 3 respostas (Loja). A nota geral só
    // conta GES com 3+ respostas e daria 0% ao lado de "houve relato": o
    // contraste apontaria o GES pequeno. Por isso sai sem nota e sem P × S.
    const inv = inventario.find((l) => l[1] === ASSEDIO && /sigilo/.test(l[0]))!;
    expect(inv[2]).not.toMatch(/Nota geral|\d+%/);
    expect(inv[5]).not.toMatch(/P\d × S\d/);
    expect(inv[5]).toContain("VERIFICAÇÃO SIGILOSA");
  });

  it("sem nenhum relato, ou com menos de 3 respondentes, não gera verificação", () => {
    expect(montar(grupo("Costura", 18)).relatoOfensivo).toBe(false);
    expect(montar(grupo("Loja", 2, { ofensivos: 5 })).relatoOfensivo).toBe(false);
  });

  it("percentual de comportamentos ofensivos por GES não é impresso", () => {
    const s = montar(grupo("Costura", 18, { ofensivos: 4 })).setores[0];
    const txt = textoClassificacaoProvisoria(s.fatores.find((f) => f.dim.id === "ofensivos")!)!;
    expect(txt).toContain("omitido por sigilo");
    expect(txt).not.toContain("75%");
  });
});

describe("domínio sem nenhuma resposta", () => {
  // Mesma forma da coleta que originou a correção: 22 respostas, 5 GES, sem Demandas.
  const sem = { demandas: undefined };
  const ds = montar([
    ...grupo("Costura", 18, { ...sem, interface: 3, relacoes: 2 }),
    ...grupo("Administrativo", 1, { ...sem, interface: 2 }),
    ...grupo("Separação", 1, { ...sem, ofensivos: 2 }),
    ...grupo("Loja", 1, sem),
    ...grupo("Limpeza", 1, sem),
  ]);

  it("é avisado no início do relatório", async () => {
    const titulo = DIMENSIONS.find((d) => d.id === "demandas")!.title;
    expect(dominiosNaoMedidos(ds)).toEqual([titulo]);
    const { texto } = await gerar(ds, process.env.AEP_PDF_EXEMPLO);
    const aviso = texto.indexOf(`não medido nesta coleta: ${titulo}`);
    expect(aviso).toBeGreaterThan(0);
    expect(aviso).toBeLessThan(texto.indexOf("INVENTÁRIO DE RISCOS"));
  });

  it("todas as respostas existentes são usadas", () => {
    expect(ds.totalRespostas).toBe(22);
    expect(ds.setores.reduce((n, s) => n + s.n, 0)).toBe(22);
  });

  it("medida de risco TOLERÁVEL é a do fator da linha, não um texto fixo", async () => {
    const { plano } = await gerar(ds);
    expect(plano.flat().join(" ")).not.toContain("Verificar autonomia e organização da atividade");
  });

  it("setores pequenos têm uma linha cada no inventário, sem nota, e são listados para avaliação em campo", async () => {
    const { inventario, plano, texto } = await gerar(ds);
    for (const nome of ["Administrativo", "Separação", "Loja", "Limpeza"]) {
      const inv = inventario.filter((l) => l[0].includes(nome));
      expect(inv).toHaveLength(1);
      expect(inv[0][5]).toBe("Avaliar em campo (sigilo)");
      expect(inv[0].join(" ")).not.toMatch(/P\d × S\d|\d+%/);
      // Sem nota, não há R ≥ 9: fica fora da tabela do plano, listado para avaliação em campo.
      expect(plano.filter((l) => l[0].includes(nome))).toHaveLength(0);
      expect(texto).toMatch(new RegExp(`Avaliar em campo \\(menos de 3 respostas[^.]*${nome}`));
    }
    expect(inventario.some((l) => l[0].includes("Demais setores agrupados"))).toBe(false);
  });
});
