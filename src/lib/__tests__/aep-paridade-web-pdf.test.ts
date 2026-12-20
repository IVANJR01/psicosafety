import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import * as pdfLoader from "@/lib/pdf-loader";
import type { Dimension } from "@/lib/copsoq";
import { CATALOGO_20 } from "@/lib/aep-catalogo";
import { gerarRelatorioAEPpdf } from "@/lib/exports/aep-pdf";
import { gerarInventarioPgrPdf } from "@/lib/exports/pgr-inventario-pdf";
import { buildAepDataset, gesMapKey, ROTULO_DEMAIS_SETORES } from "@/lib/exports/aep-data";
import {
  blocosInventario,
  celulasPlano,
  avisosPlano,
  calcularInventario,
  indicadoresComplementares,
  linhaLocalEDataAssinatura,
  linhasPlano,
  tabelaResultadoQuestionario,
} from "@/lib/exports/aep-conteudo";
import { avaliacaoVazia, efetivoDasAvaliacoes } from "@/lib/avaliacao-campo";
import {
  EXEMPLO_EXPOSICAO,
  EXEMPLO_MEDIDAS_EXISTENTES,
  MODELO_MEDIDAS_EXISTENTES,
} from "@/lib/medidas-aep";
import type { Resposta } from "@/lib/storage";

const SOBRECARGA = "Excesso de demandas no trabalho (sobrecarga)";

/*
 * Paridade tela × PDF. As abas de Relatórios desenham as linhas de
 * aep-conteudo; o PDF também. Aqui o PDF é gerado de verdade e cada tabela
 * impressa tem de ser IGUAL às linhas que a tela mostra. DADOS FICTÍCIOS.
 */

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

function grupo(setor: string, n: number, risco: number, extra: Record<string, number> = {}) {
  return Array.from({ length: n }, (_, j) => {
    const answers: Record<string, number> = {};
    for (const i of CATALOGO_20) {
      const r = i.dominio === "ofensivos" ? 1 : Math.min(5, Math.max(1, risco + ((j % 3) - 1)));
      answers[i.codigo] = i.sentido === "invertida" ? 6 - r : r;
    }
    return {
      id: `${setor}-${j}`,
      codigoEmpresa: "FIC",
      nomeEmpresa: "Empresa Fictícia",
      setor,
      cargo: "Operador",
      answers: { ...answers, ...(j === 0 ? extra : {}) },
      criadoEm: "2026-11-10T10:00:00Z",
      versaoId: "v20",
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
    dimensoes: dims,
    rascunho: true,
  });
}

async function pdf(
  ds: ReturnType<typeof montar>,
  gerar: () => Promise<unknown> = () => gerarRelatorioAEPpdf(ds, { throwOnError: true }),
) {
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
    await gerar();
  } finally {
    spy.mockRestore();
  }
  const achar = (cab: string) => tabelas.find((t) => t.head.includes(cab))!;
  return {
    texto: textos.join(" ").replace(/\s+/g, " "),
    sec03: achar("GES / Setores"),
    setores: tabelas.filter((t) => t.head.includes("Processo, ambiente ou atividade")),
    sec05: tabelas.filter((t) => t.head.includes("Nível") && t.head.includes("P")),
    sec06: tabelas.find((t) => t.head.includes("Medidas propostas")),
  };
}

// 5 GES: três com nota (um com sobrecarga alta), dois com menos de 3 respostas.
const RESPOSTAS = [
  ...grupo("Costura", 8, 4, { of1: 4 }),
  ...grupo("Separação", 5, 3),
  ...grupo("Loja", 4, 2),
  ...grupo("Administrativo", 2, 3),
  ...grupo("Limpeza", 1, 2),
];

describe("tela e PDF mostram as mesmas linhas", async () => {
  const ds = montar(RESPOSTAS);
  const inv = calcularInventario(ds);
  const p = await pdf(ds);

  it("seção 03 (Respostas): tabela idêntica, com sigilo e ofensivos ocultos no relato", () => {
    const { colunas, linhas } = tabelaResultadoQuestionario(ds);
    expect(p.sec03.head.slice(4)).toEqual(colunas.map(([, t]) => t));
    expect(p.sec03.body).toEqual(
      linhas.map((l) => [l.rotulo, l.funcoes, l.efetivo, l.respostas, ...l.valores]),
    );
    expect(ds.relatoOfensivo).toBe(true);
    const col = colunas.findIndex(([id]) => id === "ofensivos");
    expect(linhas.every((l) => l.valores[col] === "sigilo")).toBe(true);
    expect(linhas.some((l) => l.label.includes(ROTULO_DEMAIS_SETORES))).toBe(false);
    expect(linhas.some((l) => l.sigilo)).toBe(false);
    for (const nome of ["Administrativo", "Limpeza"]) {
      const linha = linhas.find((l) => l.label.includes(nome))!;
      expect(linha.valores.some((v) => /%$/.test(v))).toBe(true);
    }
  });

  it("seção 05 (Inventário PGR): mesmos blocos, um setor por faixa, GES pequeno com P × S", () => {
    const blocos = blocosInventario(inv);
    const riscos = p.sec05.map((t) => t.body);
    expect(riscos).toEqual([
      ...blocos.setores.map((s) =>
        s.perigos.map((l) => [
          l.fonte ? `${l.perigo}\n${l.fonte}` : l.perigo,
          l.agravos,
          l.medidas,
          l.exposicao,
          l.p == null ? "—" : String(l.p),
          l.s == null ? "—" : String(l.s),
          l.nivel ?? "—",
        ]),
      ),
      blocos.relatos.map((l) => [
        l.fonte ? `${l.perigo}\n${l.fonte}` : l.perigo,
        l.agravos,
        l.medidas,
        l.exposicao,
        l.p == null ? "—" : String(l.p),
        l.s == null ? "—" : String(l.s),
        [l.nivel, l.observacao].filter(Boolean).join("\n") || "—",
      ]),
    ]);
    expect(JSON.stringify(blocos)).not.toContain(ROTULO_DEMAIS_SETORES);
    expect(blocos.setores.some((s) => s.pendente)).toBe(false);
    for (const nome of ["Administrativo", "Limpeza"]) {
      const setor = blocos.setores.find((s) => s.setor.includes(nome))!;
      expect(setor.perigos.some((l) => l.p != null && l.s != null && l.nivel)).toBe(true);
    }
    // Com nota: P e S separados, nível só com o nome, sem a marca repetida de provisório.
    for (const l of blocos.setores.flatMap((s) => s.perigos)) {
      expect(l.p).toBeGreaterThanOrEqual(1);
      expect(l.s).toBeGreaterThanOrEqual(1);
      expect(["Trivial", "Tolerável", "Moderado", "Substancial", "Intolerável"]).toContain(l.nivel);
      expect(l.ajustado).toBe(false);
      expect(JSON.stringify(l)).not.toContain("P provisório");
      expect(l.agravos).toMatch(/^Transtorno mental/);
    }
    expect(p.texto).toContain(
      "O P do questionário é provisório até confirmação em campo (NR-01, 1.5.4.4.5.3).",
    );
  });

  it("seção 06 (Plano de Ação): só R ≥ 9 e relato sigiloso, mesmas linhas", () => {
    const linhas = linhasPlano(inv);
    expect(p.sec06!.body).toEqual(
      linhas.map((l) => [
        l.ges,
        l.perigo,
        l.medidas.map((m) => "• " + m).join("\n"),
        l.prazo,
        l.nivelTexto,
        "A definir com a empresa",
        "A definir com a empresa",
        "A definir com a empresa",
      ]),
    );
    for (const l of linhas) {
      if (l.relato) expect(l.ges).toBe("Todos os setores (sigilo)");
      else expect(["Moderado", "Substancial", "Intolerável"]).toContain(l.nivel);
    }
    for (const { perigo, nota } of inv.linhasRelato) {
      const noPlano = linhas.some((l) => l.relato && l.perigo === perigo);
      expect(noPlano).toBe(nota != null && nota.r >= 9);
    }
    // Nada de Trivial/Tolerável nem de Saúde no plano.
    expect(JSON.stringify(linhas)).not.toMatch(/Trivial|Tolerável|Saúde/);
  });

  it("avisos de campo abaixo do plano e indicadores fora do risco, iguais no PDF", () => {
    const norm = (t: string) => t.replace(/\s+/g, " ");
    for (const a of avisosPlano(ds, inv)) expect(p.texto).toContain(norm(a));
    expect(avisosPlano(ds, inv).join(" ")).not.toMatch(/menos de 3 respostas/);
    // Saúde/insatisfação/canal nunca viram coluna de risco (o texto da faixa
    // de indicadores no PDF é coberto em aep-transparencia.test.ts).
    for (const i of indicadoresComplementares(ds)) expect(p.texto).toContain(norm(i));
    const ids = tabelaResultadoQuestionario(ds).colunas.map(([id]) => id);
    expect(ids).toEqual(["demandas", "organizacao", "relacoes", "interface", "ofensivos"]);
  });
});

describe("PDF do Inventário PGR (aba Inventário PGR) = seções 05 e 06 da AEP", async () => {
  const ds = montar(RESPOSTAS);
  const inv = calcularInventario(ds);
  const aep = await pdf(ds);
  const pgr = await pdf(ds, () => gerarInventarioPgrPdf(ds, inv, { salvar: false }));

  it("mesmo inventário e mesmo plano, célula por célula", () => {
    expect(pgr.sec05.map((t) => t.body)).toEqual(aep.sec05.map((t) => t.body));
    expect(pgr.sec05.map((t) => t.head)).toEqual(aep.sec05.map((t) => t.head));
    expect(pgr.sec06!.head).toEqual(aep.sec06!.head);
    expect(pgr.sec06!.body).toEqual(aep.sec06!.body);
    expect(pgr.sec06!.body).toEqual(linhasPlano(inv).map(celulasPlano));
  });

  it("avisos de campo iguais e nenhum texto antigo", () => {
    for (const a of avisosPlano(ds, inv)) expect(pgr.texto).toContain(a.replace(/\s+/g, " "));
    expect(pgr.texto).not.toMatch(/ref\. met\.|Pendente em campo|Demais setores agrupados/);
  });
});

describe("telas sem textos antigos", () => {
  it("Relatórios não usam mais 'ref. met.' nem 'Pendente em campo'", () => {
    for (const f of [
      "src/routes/admin.relatorio.tsx",
      "src/components/admin/AepTelas.tsx",
      "src/lib/pgr-pdf.ts",
      "src/lib/exports/pgr-inventario-pdf.ts",
    ]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/ref\. met\.|Pendente em campo/);
    }
  });

  it("Inventário PGR edita no bloco do GES, sem o formulário duplicado no rodapé", () => {
    const relatorio = readFileSync("src/routes/admin.relatorio.tsx", "utf8");
    expect(relatorio).not.toContain("AvaliacaoCampoPainel");
    expect(relatorio).not.toContain("Avaliação de campo por setor");
    const telas = readFileSync("src/components/admin/AepTelas.tsx", "utf8");
    expect(telas).toContain("Editar setor");
    expect(telas).toContain("Aplicar modelo do setor");
    expect(telas).toContain("Editar");
    const edicao = readFileSync("src/components/admin/AvaliacaoCampoEdicao.tsx", "utf8");
    expect(edicao).toContain("PLACEHOLDER_MEDIDAS_EXISTENTES");
    expect(edicao).toContain("AJUDA_EXPOSICAO");
    expect(edicao).toContain("AJUDA_MEDIDAS_EXISTENTES");
    expect(edicao).toContain("Efetivo total");
    expect(edicao).toContain("AJUDA_EFETIVO_TOTAL");
    expect(edicao).toContain("Processo, ambiente ou atividade");
    expect(edicao).not.toMatch(/getRecomendacoesPorFaixa/);
  });

  it("abas de Relatórios desenham as linhas de aep-conteudo (fonte única)", () => {
    const telas = readFileSync("src/components/admin/AepTelas.tsx", "utf8");
    for (const fn of [
      "tabelaResultadoQuestionario",
      "blocosInventario",
      "linhasPlano",
      "avisosPlano",
      "indicadoresComplementares",
    ])
      expect(telas).toContain(fn);
    const pdfSrc = readFileSync("src/lib/exports/aep-pdf.ts", "utf8");
    for (const fn of [
      "tabelaResultadoQuestionario",
      "blocosInventario",
      "linhasPlanoDe",
      "avisosPlano",
      "indicadoresComplementares",
    ])
      expect(pdfSrc).toContain(fn);
  });
});

describe("Editar setor: efetivo, processo e exposição iguais na tela e nos PDFs", async () => {
  const ds = montar(RESPOSTAS);
  const rotulo = ds.gesInventario.find((g) => /Costura/.test(g.label))!.label;
  const processo = "Costura de peças em linha, com máquina reta e overloque";
  const avaliacaoCampo = {
    [rotulo]: {
      ...avaliacaoVazia(rotulo),
      processo,
      expostos: 18,
      ajustesP: {
        [SOBRECARGA]: {
          justificativa: "",
          medidas: MODELO_MEDIDAS_EXISTENTES[SOBRECARGA]!,
          exposicao: EXEMPLO_EXPOSICAO,
        },
      },
    },
  };
  const efetivoPorGes = efetivoDasAvaliacoes(avaliacaoCampo);
  const inv = calcularInventario(ds);
  const blocos = blocosInventario(inv, efetivoPorGes, avaliacaoCampo);
  const web = blocos.setores.find((s) => s.label === rotulo)!;
  const perigo = web.perigos.find((p) => p.perigo === SOBRECARGA)!;
  const aep = await pdf(ds, () =>
    gerarRelatorioAEPpdf(ds, {
      throwOnError: true,
      avaliacaoCampo,
      efetivoPorGes,
    }),
  );
  const pgr = await pdf(ds, () =>
    gerarInventarioPgrPdf(ds, inv, { salvar: false, avaliacaoCampo, efetivoPorGes }),
  );

  it("Efetivo total da seção 03 e processo/expostos do inventário vêm do Editar setor", () => {
    expect(web.expostos).toBe("18");
    expect(web.processo).toBe(processo);
    expect(tabelaResultadoQuestionario(ds, efetivoPorGes).linhas.find((l) => l.label === rotulo)?.efetivo).toBe(
      "18",
    );
    const setorAep = aep.setores.find((t) => t.body.some((l) => /Costura/.test(l[0])))!;
    const setorPgr = pgr.setores.find((t) => t.body.some((l) => /Costura/.test(l[0])))!;
    expect(setorAep.body[0]).toEqual([web.setor, web.expostos, web.processo]);
    expect(setorPgr.body[0]).toEqual(setorAep.body[0]);
    expect(aep.sec03.body.find((l) => /Costura/.test(l[0]))?.[2]).toBe("18");
  });

  it("Exposição aceita só jornada e medidas existentes saem sem Manter", () => {
    expect(perigo.exposicao).toBe(EXEMPLO_EXPOSICAO);
    expect(perigo.medidas).toContain(EXEMPLO_MEDIDAS_EXISTENTES);
    expect(perigo.medidas).not.toMatch(/^Manter/i);
    const linhaAep = aep.sec05.flatMap((t) => t.body).find((l) => l[0].includes(SOBRECARGA))!;
    const linhaPgr = pgr.sec05.flatMap((t) => t.body).find((l) => l[0].includes(SOBRECARGA))!;
    expect(linhaAep[2]).toBe(perigo.medidas);
    expect(linhaAep[3]).toBe(EXEMPLO_EXPOSICAO);
    expect(linhaPgr[2]).toBe(linhaAep[2]);
    expect(linhaPgr[3]).toBe(linhaAep[3]);
  });
});

describe("paridade: Local e data do encerramento", () => {
  it("PDF imprime a mesma linha da fonte única", async () => {
    const agora = new Date("2026-12-20T18:00:00.000Z");
    const empresa = { cidade: "Fortaleza", estado: "CE" };
    const esperado = linhaLocalEDataAssinatura(empresa, { agora });
    expect(esperado).toBe("Local e data: Fortaleza/CE, 20/12/2026");
    const ds = { ...montar(RESPOSTAS), empresa: empresa as never };
    const aep = await pdf(ds, () =>
      gerarRelatorioAEPpdf(ds, { throwOnError: true, dataEmissao: agora }),
    );
    expect(aep.texto).toContain(esperado);
    expect(aep.texto).not.toContain("____/____/________");
  });
});
