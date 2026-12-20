import { describe, expect, it, vi } from "vitest";
import * as pdfLoader from "@/lib/pdf-loader";
import { DIMENSIONS } from "@/lib/copsoq";
import {
  formatarCnae,
  formatarCnpj,
  gerarRelatorioAEPpdf,
  type AepPdfOptions,
} from "@/lib/exports/aep-pdf";
import { buildAepDataset, gesMapKey } from "@/lib/exports/aep-data";
import {
  calcularInventario,
  exposicaoImprimivel,
  formatarDataEmissaoAep,
  formatarLocalAssinaturaAep,
  justificativaImprimivel,
  linhaLocalEDataAssinatura,
  LOCAL_E_DATA_ASSINATURA,
  pendenciasEmissaoAep,
} from "@/lib/exports/aep-conteudo";
import { efetivoDasAvaliacoes, avaliacaoVazia } from "@/lib/avaliacao-campo";
import { MODELOS_SETOR } from "@/lib/medidas-aep";
import type { Resposta } from "@/lib/storage";

/* Layout enxuto de campo da AEP (NR-01 / NR-17). DADOS FICTÍCIOS. */

type Riscos = Record<string, number | undefined>;

/** risco 1..5 por domínio (padrão 1); `undefined` explícito = não respondeu. */
function grupo(setor: string, n: number, riscos: Riscos = {}) {
  return Array.from({ length: n }, (_, j) => {
    const answers: Record<string, number> = {};
    for (const d of DIMENSIONS) {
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

function montar(rs: Resposta[], empresa: Record<string, unknown> | null = null) {
  const setores = [...new Set(rs.map((r) => r.setor))];
  const ges = (s: string) => String(setores.indexOf(s) + 1).padStart(2, "0");
  return buildAepDataset({
    empresa: empresa as never,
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

async function gerar(ds: ReturnType<typeof montar>, opts: AepPdfOptions = {}) {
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
    await gerarRelatorioAEPpdf(ds, { throwOnError: true, ...opts });
  } finally {
    spy.mockRestore();
  }
  const achar = (cab: string) => tabelas.find((t) => t.head.includes(cab));
  return {
    texto: textos.join(" ").replace(/\s+/g, " "),
    tabelas,
    estatistica: achar("GES / Setores")!,
    inventario: tabelas.find((t) => t.head.includes("Perigo e fonte"))!,
    setores: tabelas.filter((t) => t.head.includes("Processo, ambiente ou atividade")),
    plano: achar("Medidas propostas"),
  };
}

const base = () => [
  ...grupo("Costura", 6, { demandas: 4, saude: 3 }),
  ...grupo("Loja", 4, { demandas: 4, saude: 3 }),
  ...grupo("Limpeza", 2),
];

describe("seção 01: CNPJ e CNAE formatados", () => {
  it("só dígitos ganham máscara; já formatado ou vazio fica como está", () => {
    expect(formatarCnpj("37791119000130")).toBe("37.791.119/0001-30");
    expect(formatarCnpj(" 00000000000191 ")).toBe("00.000.000/0001-91");
    expect(formatarCnpj("00.000.000/0001-00")).toBe("00.000.000/0001-00");
    expect(formatarCnpj("123")).toBe("123");
    expect(formatarCnpj(null)).toBe("—");
    expect(formatarCnae("1412603")).toBe("1412-6/03");
    expect(formatarCnae("25.39-0-01")).toBe("25.39-0-01");
    expect(formatarCnae("")).toBe("—");
  });

  it("no PDF", async () => {
    const ds = montar(base(), {
      id: "x",
      nome: "Fictícia",
      cnpj: "00000000000191",
      cnae: "2539001",
    });
    const { tabelas } = await gerar(ds);
    const ident = tabelas.find((t) => t.body.some((l) => l[0] === "CNPJ"))!.body;
    expect(ident.find((l) => l[0] === "CNPJ")![1]).toBe("00.000.000/0001-91");
    expect(ident.find((l) => l[0] === "CNAE")![1]).toBe("2539-0/01");
  });
});

describe("seção 03: efetivo e indicadores complementares", () => {
  const ds = montar(base());

  it("coluna Efetivo total: traço sem cadastro; número quando informado", async () => {
    const sem = await gerar(ds);
    const col = sem.estatistica.head.indexOf("Efetivo total");
    expect(col).toBe(2);
    expect(sem.estatistica.body.every((l) => l[col] === "—")).toBe(true);
    expect(sem.texto).not.toContain("[Preencher]");

    const rotuloCostura = ds.gesInventario.find((g) => /Costura/.test(g.label))!.label;
    const com = await gerar(ds, { efetivoPorGes: { [rotuloCostura]: 25 } });
    const costura = com.estatistica.body.find((l) => /Costura/.test(l[0]))!;
    expect(costura[col]).toBe("25");
    // Nº de respostas continua na própria coluna, separado do efetivo.
    expect(costura[col + 1]).toBe("6");
  });

  it("indicadores descritivos ficam fora da tabela de risco, numa linha própria", async () => {
    const { texto, estatistica } = await gerar(ds);
    expect(texto).toMatch(
      /Indicadores complementares \(descritivos, empresa toda; não entram no cálculo de risco\): Saúde e bem-estar: criticidade \d+%/,
    );
    expect(estatistica.head.join(" ")).not.toMatch(/Saúde/);
  });

  it("sem 3+ respostas não há indicador", async () => {
    const { texto } = await gerar(montar(grupo("Costura", 2, { saude: 3 })));
    expect(texto).not.toContain("Indicadores complementares");
  });
});

describe("seção 05: os 9 itens da NR-01 em colunas próprias", () => {
  const ds = montar(base());

  it("cabeçalho curto, sem letras entre parênteses", async () => {
    const { inventario, setores } = await gerar(ds);
    expect(setores[0].head).toEqual(["Setor", "Expostos", "Processo, ambiente ou atividade"]);
    expect(inventario.head).toEqual([
      "Perigo e fonte",
      "Agravos",
      "Medidas existentes",
      "Exposição",
      "P",
      "S",
      "Nível",
    ]);
    expect(JSON.stringify([setores[0].head, inventario.head])).not.toMatch(/\([a-i]\)/);
  });

  it("sem avaliação de campo, o PDF usa traço e o GES pequeno também tem P × S", async () => {
    const { setores, tabelas, texto } = await gerar(ds);
    const costura = setores.find((s) => /Costura/.test(s.body[0][0]))!;
    expect(costura.body[0][1]).toBe("—");
    expect(costura.body[0][2]).toBe(MODELOS_SETOR.costura.processo);
    expect(texto).not.toContain("[Descrever em campo]");
    expect(texto).not.toContain("total: [X]");
    expect(texto).not.toContain('[Informar controles ou "Nenhuma"]');
    const limpeza = setores.find((s) => /Limpeza/.test(s.body[0][0]))!;
    const idx = setores.indexOf(limpeza);
    const riscos = tabelas.filter((t) => t.head.includes("Perigo e fonte"));
    expect(riscos[idx].body[0][0]).not.toMatch(/Pendente de avaliação em campo/);
    expect(riscos[idx].body.some((l) => /^[1-5]$/.test(l[4]) && /^[1-5]$/.test(l[5]))).toBe(true);
    expect(riscos[idx].body.some((l) => /^(Trivial|Tolerável|Moderado|Substancial|Intolerável)$/.test(l[6]))).toBe(true);
    expect(texto).toContain(
      "O P do questionário é provisório até confirmação em campo (NR-01, 1.5.4.4.5.3).",
    );
    expect(texto).not.toContain("(P provisório)");
    expect(texto).not.toContain("Pendente de avaliação em campo (sigilo — n < 3)");

    const rotulo = ds.gesInventario.find((g) => /Limpeza/.test(g.label))!.label;
    const com = await gerar(ds, { efetivoPorGes: { [rotulo]: 7 } });
    expect(com.setores.find((s) => /Limpeza/.test(s.body[0][0]))!.body[0][1]).toBe("7");
  });

  it("com avaliação de campo, imprime o que foi salvo e não a pendência", async () => {
    const rotulo = ds.gesInventario.find((g) => /Limpeza/.test(g.label))!.label;
    const { texto, setores, tabelas } = await gerar(ds, {
      avaliacaoCampo: {
        [rotulo]: {
          gesChave: rotulo,
          processo: "Higienização do piso e dos sanitários",
          expostos: 4,
          medidas: "Rodízio de tarefas",
          exposicao: "Diária, jornada integral",
          perigos: [
            {
              perigo: "Excesso de demandas no trabalho (sobrecarga)",
              fonte: "Ritmo observado na visita de 10/12",
              p: 3,
              s: 4,
              medidas: "Pausa a cada 2 horas",
              exposicao: "Contínua",
            },
          ],
        },
      },
    });
    const limpeza = setores.find((s) => /Limpeza/.test(s.body[0][0]))!;
    expect(limpeza.body[0][1]).toBe("4");
    expect(limpeza.body[0][2]).toBe("Higienização do piso e dos sanitários");
    const riscos = tabelas.filter((t) => t.head.includes("Perigo e fonte"));
    const salva = riscos[setores.indexOf(limpeza)].body.find((l) =>
      l[0].includes("Excesso de demandas no trabalho (sobrecarga)"),
    )!;
    expect(salva[0]).toContain("Ritmo observado na visita de 10/12");
    expect(salva[2]).toBe("Pausa a cada 2 horas");
    expect(salva[4]).toMatch(/^[1-5]$/);
    expect(salva[5]).toMatch(/^[1-5]$/);
    expect(salva[6]).toMatch(/^(Trivial|Tolerável|Moderado|Substancial|Intolerável)$/);
    expect(texto).toContain("Higienização do piso e dos sanitários");
    expect(texto).not.toMatch(/Limpeza[\s\S]{0,80}Pendente de avaliação em campo/);
  });

  it("Editar setor: efetivo/expostos/processo saem nas seções 03 e 05 mesmo com traço diferente", async () => {
    const rotulo = ds.gesInventario.find((g) => /Limpeza/.test(g.label))!.label;
    const chave = rotulo.replace(/[—–]/g, "-");
    expect(chave).not.toBe(rotulo);
    const avaliacaoCampo = {
      [chave]: {
        ...avaliacaoVazia(chave),
        processo: "Higienização de piso, sanitários e áreas comuns",
        expostos: 2,
      },
    };
    const { estatistica, setores } = await gerar(ds, {
      avaliacaoCampo,
      efetivoPorGes: efetivoDasAvaliacoes(avaliacaoCampo),
    });
    const col = estatistica.head.indexOf("Efetivo total");
    expect(estatistica.body.find((l) => /Limpeza/.test(l[0]))?.[col]).toBe("2");
    const limpeza = setores.find((s) => /Limpeza/.test(s.body[0][0]))!;
    expect(limpeza.body[0][1]).toBe("2");
    expect(limpeza.body[0][2]).toBe("Higienização de piso, sanitários e áreas comuns");
    expect(limpeza.body[0][1]).not.toBe("—");
    expect(limpeza.body[0][2]).not.toBe("—");
  });

  it("difícil comunicação fica numa só linha de 7 colunas, sem bloco vazio", async () => {
    const { tabelas } = await gerar(ds);
    const riscos = tabelas.filter((t) => t.head.includes("Perigo e fonte"));
    const linhas = riscos.flatMap((t) => t.body).filter((l) => /difícil comunicação/.test(l[0]));
    expect(linhas.length).toBeGreaterThan(0);
    for (const l of linhas) {
      expect(l).toHaveLength(7);
      expect(l[0].split("Trabalho em condições de difícil comunicação").length - 1).toBe(1);
      expect(l.every((c) => c !== undefined)).toBe(true);
    }
  });

  it("nota de DORT e demais áreas da NR-17 abaixo da tabela", async () => {
    const { texto } = await gerar(ds);
    expect(texto).toContain(
      "O potencial físico de DORT e as demais áreas da NR-17 (mobiliário, cargas, máquinas/ferramentas e conforto ambiental) devem ser avaliados na parte física da NR-17 no PGR.",
    );
  });

  it("sigilo mantido: com relato, Ofensivos = sigilo e uma linha da empresa, sem número de expostos (uma linha por perigo relatado)", async () => {
    const comRelato = montar([...base(), ...grupo("Costura", 1, { ofensivos: 5 })]);
    expect(comRelato.relatoOfensivo).toBe(true);
    const { estatistica, tabelas, texto } = await gerar(comRelato);
    const col = estatistica.head.indexOf("Ofensivos");
    expect(estatistica.body.every((l) => l[col] === "sigilo")).toBe(true);
    const relato = tabelas
      .filter((t) => t.head.includes("Perigo e fonte"))
      .flatMap((t) => t.body)
      .filter((l) => /Assédio|Eventos violentos/.test(l[0]));
    expect(relato.map((l) => l[0].split("\n")[0]).sort()).toEqual(
      [...comRelato.relatosOfensivos].sort(),
    );
    expect(texto).toContain("Verificação sigilosa — Comportamentos ofensivos (empresa toda)");
  });
});

describe("seção 06: acompanhamento e aferição separados", () => {
  it("duas colunas explícitas, sem 'Como conferir'", async () => {
    const { plano } = await gerar(montar(base()));
    expect(plano!.head.slice(-3)).toEqual([
      "Responsável",
      "Acompanhamento",
      "Aferição de eficácia",
    ]);
    expect(plano!.head).not.toContain("Como conferir");
    for (const l of plano!.body)
      expect(l.slice(-3)).toEqual(Array(3).fill("A definir com a empresa"));
  });

  it("domínio não medido gera lembrete de verificação em campo", async () => {
    const ds = montar([
      ...grupo("Costura", 6, { demandas: undefined, organizacao: 4 }),
      ...grupo("Loja", 4, { demandas: undefined, organizacao: 4 }),
    ]);
    const { texto } = await gerar(ds);
    expect(texto).toMatch(
      /Lembrete: .*Demandas.* não foi medido nesta coleta\. Verificar esse\(s\) domínio\(s\) em campo/i,
    );
  });
});

describe("seção 07: local e data", () => {
  const agora = new Date("2026-12-20T18:00:00.000Z");

  it("fonte única: Cidade/UF e data America/Fortaleza; em branco só sob flag", () => {
    expect(formatarLocalAssinaturaAep({ cidade: "Fortaleza", estado: "ce" })).toBe("Fortaleza/CE");
    expect(
      formatarLocalAssinaturaAep({ endereco: "Rua das Flores, 10, Centro, Juazeiro do Norte - CE" }),
    ).toBe("Juazeiro do Norte/CE");
    expect(formatarLocalAssinaturaAep({ cidade: "  ", estado: "" })).toBe("");
    expect(formatarDataEmissaoAep(agora)).toBe("20/12/2026");
    expect(formatarDataEmissaoAep("20/12/2026")).toBe("20/12/2026");
    expect(
      linhaLocalEDataAssinatura({ cidade: "Fortaleza", estado: "CE" }, { agora }),
    ).toBe("Local e data: Fortaleza/CE, 20/12/2026");
    expect(linhaLocalEDataAssinatura({ cidade: "Fortaleza", estado: "CE" }, { emBranco: true })).toBe(
      LOCAL_E_DATA_ASSINATURA,
    );
    expect(linhaLocalEDataAssinatura(null, { agora })).toBe(
      "Local e data: ________________________, 20/12/2026",
    );
  });

  it("preenche cidade/UF e data de emissão acima das assinaturas", async () => {
    const ds = montar(base(), { nome: "Fictícia", cidade: "Fortaleza", estado: "ce" });
    const { texto } = await gerar(ds, { dataEmissao: agora });
    expect(texto).toContain("Local e data: Fortaleza/CE, 20/12/2026");
    expect(texto).not.toContain("____/____/________");
    expect(texto).not.toContain("/20__");
    const i = texto.indexOf("Local e data: Fortaleza/CE, 20/12/2026");
    expect(i).toBeGreaterThan(texto.indexOf("ENCERRAMENTO, ASSINATURAS E GUARDA"));
    expect(i).toBeLessThan(texto.indexOf("Responsável técnico — elaboração"));
  });

  it("flag em branco deixa a linha para assinatura manual", async () => {
    const { texto } = await gerar(montar(base(), { cidade: "Fortaleza", estado: "CE" }), {
      dataAssinaturaEmBranco: true,
    });
    expect(texto).toContain(LOCAL_E_DATA_ASSINATURA);
  });
});

describe("fórmulas, faixas de P e exposição sem vazamento de R", () => {
  it("seção 02 usa x 100 e 100% = máximo, sem o sinal ×", async () => {
    const { texto, tabelas } = await gerar(montar(base()));
    expect(texto).toContain("((média - 1) / 4) x 100");
    expect(texto).toContain("((5 - média) / 4) x 100");
    expect(texto).toContain("100% = máximo da escala");
    expect(texto).not.toContain("\u00d7");
    expect(texto).not.toMatch(/rR\s*=|\bTc\b/);
    const faixas = tabelas.find((t) => t.head.includes("Faixa de criticidade"));
    expect(faixas?.body.map((l) => l[1])).toEqual([
      "P1 — Rara",
      "P2 — Pouco provável",
      "P3 — Possível",
      "P4 — Provável",
      "P5 — Muito provável",
    ]);
    expect(tabelas.some((t) => t.head[0] === "P x S")).toBe(true);
  });

  it("número isolado (R) não ocupa a coluna Exposição", async () => {
    const ds = montar(base());
    const rotulo = ds.gesInventario.find((g) => /Costura/.test(g.label))!.label;
    const { tabelas } = await gerar(ds, {
      avaliacaoCampo: {
        [rotulo]: {
          gesChave: rotulo,
          processo: "Costura de peças",
          expostos: 18,
          medidas: "",
          exposicao: "8",
          perigos: [],
          ajustesP: {
            "Excesso de demandas no trabalho (sobrecarga)": {
              p: 2,
              justificativa: "Medida em campo",
              medidas: "Controle de jornada",
              exposicao: "8",
            },
          },
        },
      },
    });
    const riscos = tabelas.filter((t) => t.head.includes("Perigo e fonte"));
    const setores = tabelas.filter((t) => t.head.includes("Processo, ambiente ou atividade"));
    const idx = setores.findIndex((s) => /Costura/.test(s.body[0][0]));
    const sobrecarga = riscos[idx].body.find((l) => /Excesso de demandas/.test(l[0]))!;
    expect(sobrecarga[3]).toBe("—");
    expect(sobrecarga[3]).not.toBe("8");
  });
});

describe("checklist de pré-emissão", () => {
  it("lista efetivo, processo/expostos, justificativa genérica e cidade/UF", () => {
    const ds = montar(base());
    const inv = calcularInventario(ds);
    const pend = pendenciasEmissaoAep(ds, inv);
    expect(pend.some((p) => p.tipo === "efetivo")).toBe(true);
    expect(pend.some((p) => p.tipo === "processo_expostos")).toBe(true);
    expect(pend.filter((p) => p.tipo === "processo_expostos").every((p) => p.detalhe.startsWith("Expostos:"))).toBe(
      true,
    );
    expect(pend.some((p) => p.tipo === "assinatura")).toBe(true);
    expect(pend.find((p) => p.tipo === "assinatura")?.detalhe).toMatch(/Cidade\/UF/);
    expect(pend.map((p) => p.detalhe).join("\n")).not.toMatch(/\[Preencher\]|\/20__/);
    const comLocal = montar(base(), { nome: "Fictícia", cidade: "Fortaleza", estado: "CE" });
    expect(pendenciasEmissaoAep(comLocal, calcularInventario(comLocal)).some((p) => p.tipo === "assinatura")).toBe(
      false,
    );
  });

  it("justificativaImprimivel recusa genérico e rR=/Tc; exposicaoImprimivel recusa 8", () => {
    expect(justificativaImprimivel("Medida em campo")).toBe(false);
    expect(justificativaImprimivel("Verificado em campo")).toBe(false);
    expect(justificativaImprimivel("rR= Tc")).toBe(false);
    expect(
      justificativaImprimivel("Visita em 10/11: metas trocadas sem aviso, relatado por toda a equipe."),
    ).toBe(true);
    expect(exposicaoImprimivel("8", 8)).toBe("—");
    expect(exposicaoImprimivel("8 horas/dia")).toBe("8 horas/dia");
    expect(exposicaoImprimivel("Manter controle de jornada")).toBe("—");
  });
});
