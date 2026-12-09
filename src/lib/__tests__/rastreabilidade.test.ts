import { describe, expect, it } from "vitest";
import { faixasProbabilidade, probFromScorePct } from "@/lib/risco-matriz";
import { notaAmostraReduzida, probabilidadeFromPct } from "@/lib/exports/aep-data";
import {
  PRAZO_INVESTIGACAO_SAUDE,
  getRecomendacoesPorFaixa,
  investigarOrigemSaude,
  medidasDoDominio,
} from "@/lib/recomendacoes";

describe("2. conversão percentual → Probabilidade (tabela do relatório)", () => {
  it("a tabela impressa é a aprovada: 0–20 P1, 21–40 P2, 41–60 P3, 61–80 P4, 81–100 P5", () => {
    expect(faixasProbabilidade()).toEqual([
      { p: 1, min: 0, max: 20 },
      { p: 2, min: 21, max: 40 },
      { p: 3, min: 41, max: 60 },
      { p: 4, min: 61, max: 80 },
      { p: 5, min: 81, max: 100 },
    ]);
  });

  it.each([
    [0, 1],
    [20, 1],
    [21, 2],
    [40, 2],
    [41, 3],
    [60, 3],
    [61, 4],
    [80, 4],
    [81, 5],
    [100, 5],
  ])("limite %i%% → P%i, igual nas telas e no AEP", (pct, p) => {
    expect(probFromScorePct(pct)).toBe(p);
    expect(probabilidadeFromPct(pct)).toBe(p);
  });

  it("a tabela é derivada da função: todo percentual cai na faixa do seu P", () => {
    const faixas = faixasProbabilidade();
    for (let pct = 0; pct <= 100; pct++) {
      const f = faixas.find((x) => pct >= x.min && pct <= x.max)!;
      expect(f.p, `${pct}%`).toBe(probFromScorePct(pct));
    }
  });
});

describe("3. ressalva de amostra reduzida no ranking executivo", () => {
  it("menos de 3 respostas: ressalva com a quantidade real", () => {
    expect(notaAmostraReduzida(1)).toBe("1 resposta — resultado provisório");
    expect(notaAmostraReduzida(2)).toBe("2 respostas — resultado provisório");
  });

  it("3 ou mais respostas: sem ressalva (mesma regra do inventário)", () => {
    expect(notaAmostraReduzida(3)).toBe("");
    expect(notaAmostraReduzida(18)).toBe("");
  });
});

describe("4. plano de Saúde e bem-estar: investigar o perigo de origem", () => {
  it("a medida aprovada é a primeira em qualquer faixa", () => {
    for (const faixa of ["TOLERÁVEL", "MODERADO", "SUBSTANCIAL", "INTOLERÁVEL"] as const) {
      const [primeira] = getRecomendacoesPorFaixa("saude", faixa);
      expect(primeira.titulo, faixa).toBe(
        "Investigar e confirmar em campo o perigo de origem; reclassificar a linha pelo perigo identificado",
      );
      expect(primeira.prazo, faixa).toBe("Até a validação do inventário (devolutiva técnica)");
    }
  });

  it("'conversa de validação' em até 12 meses saiu da faixa TOLERÁVEL", () => {
    const titulos = getRecomendacoesPorFaixa("saude", "TOLERÁVEL").map((a) => a.titulo);
    expect(titulos.join(" ")).not.toMatch(/Conversa de validação/);
  });

  it("o prazo da investigação não depende da faixa; a prioridade continua pelo P×S", () => {
    expect(PRAZO_INVESTIGACAO_SAUDE).toBe(investigarOrigemSaude.prazo);
    // 30% → P2 × S4 = 8 TOLERÁVEL; 90% → P5 × S4 = 20 INTOLERÁVEL: faixas
    // diferentes, mesmo prazo de investigação.
    expect(medidasDoDominio("saude", 30).risco.label).toBe("TOLERÁVEL");
    expect(medidasDoDominio("saude", 90).risco.label).toBe("INTOLERÁVEL");
    expect(medidasDoDominio("saude", 30).acoes[0].prazo).toBe(PRAZO_INVESTIGACAO_SAUDE);
    expect(medidasDoDominio("saude", 90).acoes[0].prazo).toBe(PRAZO_INVESTIGACAO_SAUDE);
  });

  it("os demais domínios não mudam de medida", () => {
    expect(getRecomendacoesPorFaixa("interface", "TOLERÁVEL")[0].titulo).toBe(
      "Validar jornada e horas extras com o GES",
    );
  });
});
