import { afterEach, describe, expect, it } from "vitest";
import { DIMENSIONS, type Dimension } from "@/lib/copsoq";
import {
  AVALIACAO_PENDENTE,
  celulasApuracao,
  linhaApuracao,
  motivoSemClassificacao,
  severidadeEfetiva,
} from "@/lib/risco-matriz";
import { aggregateDimensions, riscoDaDimensao, rotuloRisco } from "@/lib/empresa-stats";
import { medidasDoDominio } from "@/lib/recomendacoes";
import { enquadramentoDaDimensao, mteParaDimensao } from "@/lib/exports/aep-data";
import type { Resposta } from "@/lib/storage";

// Variações FICTÍCIAS do domínio Interface para testar a regra.
const padrao = DIMENSIONS.find((d) => d.id === "interface")!;
const soSatisfacao: Dimension = {
  ...padrao,
  questions: padrao.questions.filter((q) => q.id === "i1"),
};
const codigoReaproveitado: Dimension = {
  ...padrao,
  questions: [{ ...padrao.questions[1], text: "Você está satisfeito com seu salário?" }],
};
const textoAprovadoOutroCodigo: Dimension = {
  ...padrao,
  questions: [{ ...padrao.questions[2], id: "Q17" }],
};

describe("regra única de Interface: telas e PGR iguais ao AEP", () => {
  it.each([
    ["padrão (i1, i2, i3)", padrao, 4],
    ["texto aprovado com outro código", textoAprovadoOutroCodigo, 4],
    ["só o item de satisfação", soSatisfacao, null],
    ["código i2 com outro conteúdo", codigoReaproveitado, null],
  ] as const)("%s → S efetiva %s", (_nome, dim, esperado) => {
    expect(severidadeEfetiva(dim)).toBe(esperado);
    // AEP e telas concordam sobre o enquadramento.
    expect("fator" in enquadramentoDaDimensao(dim)).toBe(esperado !== null);
  });

  it("sem itens correspondentes: telas mostram o motivo, sem P×S", () => {
    expect(motivoSemClassificacao(soSatisfacao)).toBe("sem_itens_correspondentes");
    const r = riscoDaDimensao(soSatisfacao, 95);
    expect(r.label).toBe(AVALIACAO_PENDENTE);
    expect(rotuloRisco(r, soSatisfacao)).toBe("Sem itens correspondentes — sem P×S");
  });

  it("apuração do admin: P, S e nível em branco, perigo '—'", () => {
    const c = celulasApuracao(linhaApuracao(soSatisfacao, 95, 3));
    expect(c).toMatchObject({
      pct: "95%",
      p: "—",
      s: "—",
      nivel: "Sem itens correspondentes — sem P×S",
    });
    expect(mteParaDimensao(soSatisfacao).perigo).toBe("—");
  });

  it("medidas: Interface sem itens correspondentes não recebe medida", () => {
    const m = medidasDoDominio(soSatisfacao, 95);
    expect(m.risco.label).toBe(AVALIACAO_PENDENTE);
    expect(m.acoes).toEqual([]);
    expect(medidasDoDominio(padrao, 95).acoes.length).toBeGreaterThan(0);
  });

  it("o percentual não muda o resultado: sem itens, nenhuma faixa em 0% ou 100%", () => {
    for (const pct of [0, 50, 100])
      expect(riscoDaDimensao(soSatisfacao, pct).label).toBe(AVALIACAO_PENDENTE);
  });
});

describe("PGR e painéis: usam o questionário carregado (DIMENSIONS)", () => {
  const original = padrao.questions;
  afterEach(() => {
    // Restaura o questionário padrão.
    (DIMENSIONS.find((d) => d.id === "interface") as Dimension).questions = original;
  });

  function resposta(): Resposta {
    const answers: Record<string, number> = {};
    for (const d of DIMENSIONS) for (const q of d.questions) answers[q.id] = q.reverse ? 1 : 5;
    return { setor: "X", answers } as unknown as Resposta;
  }

  it("versão sem itens de interferência: Interface sai da classificação do PGR", () => {
    const versao = DIMENSIONS.map((d) => (d.id === "interface" ? soSatisfacao : d));
    const itf = aggregateDimensions([resposta()], versao).find((a) => a.dim.id === "interface")!;
    expect(itf.n).toBe(1);
    expect(itf.sev).toBeNull();
    expect(itf.risco.label).toBe(AVALIACAO_PENDENTE);
  });

  it("versão padrão: Interface enquadrada (S4 de referência), com P×S pendente até campo", () => {
    const itf = aggregateDimensions([resposta()], DIMENSIONS).find(
      (a) => a.dim.id === "interface",
    )!;
    expect(itf.sevReferencia).toBe(4);
    expect(itf.criticidade.label).toBe("ALTO");
    expect(itf.classificacaoOcupacionalConfirmada).toBe(false);
    expect(itf.risco.label).toBe(AVALIACAO_PENDENTE);
  });
});
