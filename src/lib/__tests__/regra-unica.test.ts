import { describe, expect, it } from "vitest";
import { DIMENSIONS } from "@/lib/copsoq";
import * as recomendacoes from "@/lib/recomendacoes";
import { getRecomendacoesPorFaixa, medidasDoDominio } from "@/lib/recomendacoes";
import {
  AVALIACAO_PENDENTE,
  classifyRisco,
  dimensaoCanonica,
  severidadeDaDimensao,
} from "@/lib/risco-matriz";
import { classifyRisco as classifyRiscoTela } from "@/lib/empresa-stats";
import {
  buildAepDataset,
  classificarRisco,
  mteParaDim,
  probabilidadeFromPct,
} from "@/lib/exports/aep-data";
import type { Resposta } from "@/lib/storage";

describe("domínio não mapeado: sem classificação P×S automática", () => {
  it("dimensaoCanonica resolve slugs conhecidos e variações; desconhecido é null", () => {
    expect(dimensaoCanonica("demandas")).toBe("demandas");
    expect(dimensaoCanonica("demandas_trabalho")).toBe("demandas");
    expect(dimensaoCanonica("saude_mental")).toBe("saude");
    expect(dimensaoCanonica("xyz")).toBeNull();
  });

  it("não recebe severidade", () => {
    expect(severidadeDaDimensao("xyz")).toBeNull();
  });

  it("telas e PGR: classificação vira 'avaliação pendente', nível 0", () => {
    expect(classifyRisco(5, null)).toMatchObject({ nivel: 0, label: AVALIACAO_PENDENTE });
    expect(classifyRiscoTela(5, null)).toMatchObject({ nivel: 0, label: AVALIACAO_PENDENTE });
  });

  it("inventário: perigo e consequência a identificar, nada por dedução", () => {
    const m = mteParaDim("xyz");
    expect(m.perigo).toMatch(/perigo a identificar em campo/);
    expect(m.consequencia).toBe("A identificar em campo");
  });

  it("perigo e severidade concordam sobre o que é domínio mapeado", () => {
    for (const id of ["demandas", "demandas_trabalho", "saude_mental", "lideranca", "xyz", "abc"]) {
      const mapeado = !/perigo a identificar em campo/.test(mteParaDim(id).perigo);
      expect(severidadeDaDimensao(id) !== null, id).toBe(mapeado);
    }
  });

  it("AEP: domínio pendente não vira fator principal, não entra no ranking nem nas contagens", () => {
    const desconhecido = {
      id: "xyz",
      title: "Domínio novo",
      description: "",
      questions: [{ id: "x1", text: "?", scale: DIMENSIONS[0].questions[0].scale }],
    };
    const dims = [...DIMENSIONS.filter((d) => d.id === "organizacao"), desconhecido];
    const answers: Record<string, number> = { x1: 5 };
    for (const q of DIMENSIONS.find((d) => d.id === "organizacao")!.questions)
      answers[q.id] = q.reverse ? 5 : 1; // organização: 0%
    const r = { id: "r", setor: "Limpeza", cargo: "Auxiliar", answers } as unknown as Resposta;
    const ds = buildAepDataset({
      empresa: null,
      empresaNome: "T",
      setorFiltro: "",
      campanhaNome: "",
      responsavelTecnico: "",
      respostas: [r],
      agruparPorGes: false,
      dimensoes: dims as typeof DIMENSIONS,
    });
    const pend = ds.fatoresGerais.find((f) => f.dim.id === "xyz")!;
    expect(pend.pendente).toBe(true);
    expect(pend.n).toBe(1);
    expect(ds.setores[0].fatorPrincipal.dim.id).toBe("organizacao");
    expect(ds.top10.some((f) => f.dim.id === "xyz" || f.dim.title.startsWith("Domínio novo"))).toBe(
      false,
    );
    const total = Object.values(ds.contagemNiveis).reduce((a, b) => a + b, 0);
    expect(total).toBe(2); // organização: geral + setor; o pendente não conta
    expect(
      ds.fundamentacaoSeveridade.find((l) => l.dominio === "Domínio novo")?.severidade,
    ).toBeNull();
  });
});

describe("regra única de seleção de medidas (telas = AEP)", () => {
  it("a seleção por percentual (30/50/70) não existe mais", () => {
    expect("getRecomendacoes" in recomendacoes).toBe(false);
  });

  it("medidasDoDominio dá a mesma faixa e as mesmas medidas que o plano do AEP", () => {
    for (const d of DIMENSIONS)
      for (let pct = 0; pct <= 100; pct += 5) {
        const tela = medidasDoDominio(d.id, pct);
        const aep = classificarRisco(probabilidadeFromPct(pct), severidadeDaDimensao(d.id)!);
        expect(tela.risco.label, `${d.id} ${pct}%`).toBe(aep.nivel5);
        expect(tela.acoes, `${d.id} ${pct}%`).toEqual(getRecomendacoesPorFaixa(d.id, aep.nivel5));
      }
  });

  it("TRIVIAL não recebe medida em lugar nenhum", () => {
    // 10%: P1 × S4 = 4 → TOLERÁVEL; não há TRIVIAL com S4. Verifica a regra pela faixa.
    expect(getRecomendacoesPorFaixa("demandas", "TRIVIAL")).toEqual([]);
  });

  it("variação de slug recebe as mesmas medidas do domínio canônico", () => {
    expect(getRecomendacoesPorFaixa("demandas_trabalho", "MODERADO")).toEqual(
      getRecomendacoesPorFaixa("demandas", "MODERADO"),
    );
  });

  it("domínio não mapeado: sem medidas, avaliação pendente", () => {
    const m = medidasDoDominio("xyz", 90);
    expect(m.risco.label).toBe(AVALIACAO_PENDENTE);
    expect(m.acoes).toEqual([]);
  });
});
