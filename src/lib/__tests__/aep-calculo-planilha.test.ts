import { describe, expect, it } from "vitest";
import {
  criticidade,
  montarLinha,
  nivelDoRisco,
  perigosDoGrupo,
  probabilidade,
  vaiParaPlano,
} from "@/lib/aep-calculo";
import { CATALOGO_20, enquadrarItem } from "@/lib/aep-catalogo";
import type { Dimension } from "@/lib/copsoq";

/* Valores da planilha "modelo_calculo_psicosafety_aep.xlsx" (exemplo GES 02 – Costura). */
const MEDIAS: Record<string, number> = {
  d1: 2.8,
  d2: 3.2,
  d3: 2.1,
  d4: 2.4,
  o1: 4.3,
  o2: 4,
  o3: 3.8,
  o4: 3.4,
  o5: 3.5,
  r1: 4.2,
  r2: 3.9,
  r3: 3.8,
  r4: 4,
  r5: 4.3,
  r6: 3.6,
  i1: 3,
  i2: 2.78,
  of1: 1.3,
  of2: 1.1,
  of3: 1,
};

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

describe("fórmulas da planilha", () => {
  it("criticidade direta e invertida", () => {
    expect(criticidade(2.8, "direta")).toBeCloseTo(45);
    expect(criticidade(4.3, "invertida")).toBeCloseTo(17.5);
    expect(criticidade(1, "direta")).toBe(0);
    expect(criticidade(1, "invertida")).toBe(100);
  });

  it("faixas de P (comparação no valor exato, como a planilha)", () => {
    expect([0, 20, 20.5, 40, 41, 60, 61, 80, 81, 100].map(probabilidade)).toEqual([
      1, 1, 2, 2, 3, 3, 4, 4, 5, 5,
    ]);
  });

  it("níveis e gatilho do plano (R ≥ 9)", () => {
    expect([3, 4, 8, 9, 12, 13, 15, 16].map(nivelDoRisco)).toEqual([
      "Trivial",
      "Tolerável",
      "Tolerável",
      "Moderado",
      "Moderado",
      "Substancial",
      "Substancial",
      "Intolerável",
    ]);
    expect([8, 9].map(vaiParaPlano)).toEqual([false, true]);
  });

  it("os 20 itens enquadram pelo texto, com o sentido e a S da especificação", () => {
    for (const i of CATALOGO_20) {
      const e = enquadrarItem(i.dominio, { id: i.codigo, text: i.texto });
      expect(e?.perigo).toBe(i.perigo);
      expect(e?.s).toBe(i.s);
    }
    expect(CATALOGO_20).toHaveLength(20);
  });

  it("saúde, satisfação geral e canal seguro ficam fora do risco", () => {
    expect(
      enquadrarItem("saude", { id: "s1", text: "Com que frequência você se sente estressado(a)?" }),
    ).toBeNull();
    expect(
      enquadrarItem("interface", {
        id: "i1",
        text: "Quão satisfeito você está com o seu trabalho de uma forma geral?",
      }),
    ).toBeNull();
    expect(
      enquadrarItem("ofensivos", {
        id: "of6",
        text: "Existe um canal seguro para relatar problemas?",
      }),
    ).toBeNull();
  });

  it("versão antiga: o código não decide, o texto sim", () => {
    // "o1" antigo mede autonomia → Baixo controle, não clareza de papel.
    expect(
      enquadrarItem("organizacao", {
        id: "o1",
        text: "Você tem influência sobre o que faz no seu trabalho?",
        reverse: true,
      })?.perigo,
    ).toBe("Baixo controle no trabalho/Falta de autonomia");
    expect(
      enquadrarItem("ofensivos", {
        id: "of3",
        text: "Você sofreu assédio sexual no trabalho nos últimos 12 meses?",
      })?.s,
    ).toBe(5);
  });
});

describe("GES 02 – Costura (planilha)", () => {
  // Três respostas iguais (mínimo por item) com exatamente as médias da planilha.
  const respostas = Array.from({ length: 3 }, () => ({ answers: MEDIAS }));
  const linhas = perigosDoGrupo(respostas, dims);
  const porPerigo = Object.fromEntries(linhas.map((l) => [l.perigo, l]));

  it("Excesso de demandas: média dos itens d1–d4, i1, i2; S4; DORT como no Guia", () => {
    const l = porPerigo["Excesso de demandas no trabalho (sobrecarga)"];
    const esperado = [2.8, 3.2, 2.1, 2.4, 3, 2.78].map((m) => ((m - 1) / 4) * 100);
    expect(l.criticidade).toBeCloseTo(esperado.reduce((a, b) => a + b) / 6);
    expect(l.p).toBe(3);
    expect(l.s).toBe(4);
    expect(l.r).toBe(12);
    expect(l.nivel).toBe("Moderado");
    expect(l.plano).toBe(true);
    expect(l.agravos).toBe("Transtorno mental; DORT");
  });

  it("Assédio usa a maior S dos itens (of2 = 5)", () => {
    const l = porPerigo["Assédio de qualquer natureza no trabalho"];
    expect(l.s).toBe(5);
    expect(l.p).toBe(1);
    expect(l.r).toBe(5);
    expect(l.plano).toBe(false);
  });

  it("Baixa clareza (o1 = 4,3): P1 × S3 = 3, Trivial, fora do plano", () => {
    const l = porPerigo["Baixa clareza de papel/função"];
    expect([l.p, l.s, l.r, l.nivel, l.plano]).toEqual([1, 3, 3, "Trivial", false]);
  });

  it("ajuste de P em campo recalcula R, nível e plano", () => {
    const l = porPerigo["Baixa clareza de papel/função"];
    const ajustada = montarLinha(l.perigo, l.itens, 4);
    expect([
      ajustada.pQuestionario,
      ajustada.p,
      ajustada.r,
      ajustada.nivel,
      ajustada.plano,
      ajustada.ajustado,
    ]).toEqual([1, 4, 12, "Moderado", true, true]);
  });
});
