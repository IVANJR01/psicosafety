import { describe, expect, it } from "vitest";
import { DIMENSIONS } from "@/lib/copsoq";
import * as recomendacoes from "@/lib/recomendacoes";
import {
  getRecomendacoesPorCriticidade,
  getRecomendacoesPorFaixa,
  medidasDoDominio,
} from "@/lib/recomendacoes";
import {
  AVALIACAO_PENDENTE,
  celulasApuracao,
  classifyRisco,
  linhaApuracao,
  dimensaoCanonica,
  severidadeDaDimensao,
} from "@/lib/risco-matriz";
import { classifyRisco as classifyRiscoTela } from "@/lib/empresa-stats";
import {
  MTE_MAPA,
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
    expect(dimensaoCanonica("saude_e_bem_estar")).toBe("saude");
    expect(dimensaoCanonica("Segurança")).toBe("seguranca");
    expect(dimensaoCanonica("comportamentos-ofensivos")).toBe("ofensivos");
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

  it("perigo e severidade concordam: S só para domínio com perigo da relação do Guia", () => {
    const nomes = new Set(MTE_MAPA.map((m) => m.perigo));
    for (const id of [
      "demandas",
      "demandas_trabalho",
      "saude_e_bem_estar",
      "classificacao",
      "xyz",
      "abc",
    ]) {
      expect(severidadeDaDimensao(id) !== null, id).toBe(nomes.has(mteParaDim(id).perigo));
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
    expect(ds.setores[0].fatorPrincipal!.dim.id).toBe("organizacao");
    expect(ds.top10.some((f) => f.dim.id === "xyz" || f.dim.title.startsWith("Domínio novo"))).toBe(
      false,
    );
    const total = Object.values(ds.contagemNiveis).reduce((a, b) => a + b, 0);
    expect(total).toBe(0);
    expect(ds.imp).toMatchObject({ score: null, nivel: "Avaliação pendente" });

    // Sem `avaliacoesOcupacionais` de campo, mesmo com `avaliacaoOcupacionalConfirmada: true`,
    // percentual do questionário NÃO vira Probabilidade (P) automaticamente.
    const dsSemCampo = buildAepDataset({
      empresa: null,
      empresaNome: "T",
      setorFiltro: "",
      campanhaNome: "",
      responsavelTecnico: "",
      respostas: [r],
      agruparPorGes: false,
      dimensoes: dims as typeof DIMENSIONS,
      avaliacaoOcupacionalConfirmada: true,
    });
    expect(Object.values(dsSemCampo.contagemNiveis).reduce((a, b) => a + b, 0)).toBe(0);

    // Quando há avaliação ocupacional em campo (`avaliacoesOcupacionais`), somente o mapeado entra na contagem.
    const dsConfirmado = buildAepDataset({
      empresa: null,
      empresaNome: "T",
      setorFiltro: "",
      campanhaNome: "",
      responsavelTecnico: "",
      respostas: [r],
      agruparPorGes: false,
      dimensoes: dims as typeof DIMENSIONS,
      avaliacaoOcupacionalConfirmada: true,
      avaliacoesOcupacionais: {
        organizacao: { prob: 2, sev: 4, justificativa: "Confirmado em campo" },
      },
    });
    const totalConfirmado = Object.values(dsConfirmado.contagemNiveis).reduce((a, b) => a + b, 0);
    expect(totalConfirmado).toBe(2); // organização: geral + setor; o pendente não conta
    expect(
      ds.fundamentacaoSeveridade.find((l) => l.dominio === "Domínio novo")?.severidade,
    ).toBeUndefined(); // domínio não mapeado não entra no Anexo II
  });
});

describe("regra única de seleção de medidas (telas = AEP)", () => {
  it("a seleção por percentual (30/50/70) não existe mais", () => {
    expect("getRecomendacoes" in recomendacoes).toBe(false);
  });

  it("medidasDoDominio seleciona sugestões pela criticidade quando P×S está pendente e por faixa quando confirmado", () => {
    for (const d of DIMENSIONS)
      for (let pct = 0; pct <= 100; pct += 5) {
        const tela = medidasDoDominio(d, pct);
        const sev = severidadeDaDimensao(d.id);
        if (sev === null) {
          expect(tela.enquadrado).toBe(false);
          expect(tela.acoes).toEqual([]);
          continue;
        }
        expect(tela.enquadrado).toBe(true);
        expect(tela.risco.label, `${d.id} ${pct}%`).toBe(AVALIACAO_PENDENTE);
        expect(tela.acoes, `${d.id} ${pct}%`).toEqual(getRecomendacoesPorCriticidade(d.id, pct));

        const confirmado = medidasDoDominio(d, pct, { prob: probabilidadeFromPct(pct), sev });
        const aep = classificarRisco(probabilidadeFromPct(pct), sev);
        expect(confirmado.risco.label, `${d.id} ${pct}% confirmado`).toBe(aep.nivel5);
        expect(confirmado.acoes, `${d.id} ${pct}% confirmado`).toEqual(
          getRecomendacoesPorFaixa(d.id, aep.nivel5),
        );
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
    const m = medidasDoDominio({ id: "xyz", questions: [] }, 90);
    expect(m.risco.label).toBe(AVALIACAO_PENDENTE);
    expect(m.acoes).toEqual([]);
  });
});

describe("bordas da revisão técnica do PR #52", () => {
  it("aliases legítimos continuam reconhecidos", () => {
    for (const d of DIMENSIONS) expect(dimensaoCanonica(d.id), d.id).toBe(d.id);
    expect(dimensaoCanonica("interface_trabalho_individuo")).toBe("interface");
    expect(dimensaoCanonica("relacoes_sociais_lideranca")).toBe("relacoes");
    expect(dimensaoCanonica("organizacao_conteudo")).toBe("organizacao");
  });

  it.each([
    "classificacao", // continha "ass" → virava Comportamentos ofensivos
    "massa_salarial",
    "passos",
    "relatorio", // continha "rela" → virava Relações
    "bem_vindo", // continha "bem" → virava Saúde
    "vida_util", // continha "vida" → virava Interface
    "controle_estoque", // continha "control" → virava Organização
    "geral",
    "outros",
    "",
  ])("slug genérico %j permanece não mapeado (pendente)", (slug) => {
    expect(dimensaoCanonica(slug)).toBeNull();
    expect(severidadeDaDimensao(slug)).toBeNull();
    expect(mteParaDim(slug).perigo).toMatch(/perigo a identificar em campo/);
    expect(medidasDoDominio({ id: slug, questions: [] }, 90).acoes).toEqual([]);
  });

  it("GES só com domínios não mapeados: sem fator principal, sem faixa", () => {
    const desconhecido = {
      id: "classificacao",
      title: "Classificação interna",
      description: "",
      questions: [{ id: "c1", text: "?", scale: DIMENSIONS[0].questions[0].scale }],
    };
    const r = {
      id: "r",
      setor: "Limpeza",
      cargo: "Auxiliar",
      answers: { c1: 5 },
    } as unknown as Resposta;
    const ds = buildAepDataset({
      empresa: null,
      empresaNome: "T",
      setorFiltro: "",
      campanhaNome: "",
      responsavelTecnico: "",
      respostas: [r],
      agruparPorGes: false,
      dimensoes: [desconhecido] as unknown as typeof DIMENSIONS,
    });
    const ges = ds.setores[0];
    expect(ges.fatores[0].pendente).toBe(true);
    expect(ges.fatorPrincipal).toBeNull();
    expect(ges.riscoMaior).toBeNull();
    expect(ds.setorMaisCritico).toBeUndefined();
    expect(ds.top10).toEqual([]);
    expect(Object.values(ds.contagemNiveis).every((v) => v === 0)).toBe(true);
    expect(ds.imp).toMatchObject({ score: null, nivel: "Avaliação pendente" });
  });

  it("apuração do admin: domínio sem respostas não vira 0% → P1 × S4", () => {
    const d = DIMENSIONS.find((x) => x.id === "demandas")!;
    const l = linhaApuracao(d, 0, 0);
    expect(celulasApuracao(l)).toEqual({
      pct: "Sem respostas",
      p: "—",
      s: "—",
      sRef: "—",
      nivel: "—",
      semRespostas: true,
      pendente: false,
    });
  });

  it("apuração do admin: domínio respondido não gera P nem faixa sem avaliação em campo", () => {
    const d = DIMENSIONS.find((x) => x.id === "demandas")!;
    expect(celulasApuracao(linhaApuracao(d, 55, 3))).toMatchObject({
      pct: "55%",
      p: "—",
      s: "—",
      sRef: "4",
      nivel: "Pendente em campo",
    });
    expect(celulasApuracao(linhaApuracao(d, 55, 3, { prob: 3, sev: 4 }))).toMatchObject({
      pct: "55%",
      p: "3",
      s: "4",
      sRef: "4",
      nivel: "MODERADO",
    });
  });

  it("apuração do admin: domínio não mapeado respondido fica pendente", () => {
    const l = linhaApuracao(
      { id: "classificacao", title: "X", description: "", questions: [] },
      80,
      2,
    );
    expect(celulasApuracao(l)).toMatchObject({
      p: "—",
      s: "—",
      nivel: "Avaliação técnica pendente",
    });
  });
});
