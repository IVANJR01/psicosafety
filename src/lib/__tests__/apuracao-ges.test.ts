import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALERTA_AMOSTRA_REDUZIDA_GES,
  ALERTA_UNICO_TRABALHADOR_GES,
  AVISO_CONFIDENCIALIDADE_APURACAO_GES,
  calcularIndicadoresParticipacaoGes,
  rotuloTriagemQuestionario,
} from "@/lib/apuracao-ges";
import { DIMENSIONS } from "@/lib/copsoq";
import { celulasApuracao, linhaApuracao } from "@/lib/risco-matriz";

describe("Apuração por GES / Setores sem bloqueio por amostra pequena", () => {
  it("exibe alertas e participação para GES com 1 trabalhador e 1 resposta válida", () => {
    const ind = calcularIndicadoresParticipacaoGes({
      nRespostas: 1,
      trabalhadoresCadastrados: 1,
    });
    expect(ind.trabalhadoresCadastrados).toBe(1);
    expect(ind.respostasValidas).toBe(1);
    expect(ind.participacaoPct).toBe(100);
    expect(ind.amostraReduzida).toBe(true);
    expect(ind.grupoUnicoTrabalhador).toBe(true);
    expect(ind.alertas).toEqual([
      ALERTA_AMOSTRA_REDUZIDA_GES,
      ALERTA_UNICO_TRABALHADOR_GES,
    ]);
  });

  it("exibe alerta descritivo sem alerta de trabalhador único quando GES tem 5 trabalhadores e 2 respostas", () => {
    const ind = calcularIndicadoresParticipacaoGes({
      nRespostas: 2,
      trabalhadoresCadastrados: 5,
    });
    expect(ind.trabalhadoresCadastrados).toBe(5);
    expect(ind.respostasValidas).toBe(2);
    expect(ind.participacaoPct).toBe(40);
    expect(ind.baixaParticipacaoInterna).toBe(true);
    expect(ind.amostraReduzida).toBe(true);
    expect(ind.grupoUnicoTrabalhador).toBe(false);
    expect(ind.alertas).toEqual([ALERTA_AMOSTRA_REDUZIDA_GES]);
  });

  it("calcula participação nula quando efetivo cadastrado não foi informado e mantém alertas em n = 1", () => {
    const ind = calcularIndicadoresParticipacaoGes({
      nRespostas: 1,
      trabalhadoresCadastrados: null,
    });
    expect(ind.trabalhadoresCadastrados).toBeNull();
    expect(ind.respostasValidas).toBe(1);
    expect(ind.participacaoPct).toBeNull();
    expect(ind.alertas).toEqual([
      ALERTA_AMOSTRA_REDUZIDA_GES,
      ALERTA_UNICO_TRABALHADOR_GES,
    ]);
  });

  it("não emite alertas de amostra reduzida quando GES possui 3 ou mais respostas", () => {
    const ind = calcularIndicadoresParticipacaoGes({
      nRespostas: 18,
      trabalhadoresCadastrados: 20,
    });
    expect(ind.participacaoPct).toBe(90);
    expect(ind.amostraReduzida).toBe(false);
    expect(ind.grupoUnicoTrabalhador).toBe(false);
    expect(ind.alertas).toEqual([]);
  });

  it("substitui nomenclatura ambígua por rótulo explícito de triagem do questionário sem P1–P5", () => {
    for (const faixa of ["Baixo", "Médio", "Alto"]) {
      const rotulo = rotuloTriagemQuestionario(faixa);
      expect(rotulo).toContain("Triagem");
      expect(rotulo).toContain("questionário");
      expect(rotulo).not.toMatch(/P[1-5]|prelim\./i);
    }
  });

  it("separa Etapa 1 (questionário) da Etapa 3 (P×S) mesmo para 1 resposta válida", () => {
    const org = DIMENSIONS.find((d) => d.id === "organizacao")!;
    const semCampo = linhaApuracao(org, 25, 1);
    expect(semCampo.prob).toBeNull();
    expect(semCampo.avaliacaoOcupacionalConfirmada).toBe(false);
    expect(celulasApuracao(semCampo)).toMatchObject({
      pct: "25%",
      p: "—",
      nivel: "Pendente em campo",
    });

    const comCampo = linhaApuracao(org, 25, 1, { prob: 3, sev: 4 });
    expect(comCampo.avaliacaoOcupacionalConfirmada).toBe(true);
    expect(comCampo.risco.nivel).toBe(12);
    expect(celulasApuracao(comCampo)).toMatchObject({
      pct: "25%",
      p: "3",
      s: "4",
      nivel: "MODERADO",
    });
  });

  it("admin.relatorio.tsx e RelatorioApuracaoTable removem bloqueio de supressão < 3 na Apuração por GES / Setores e preservam sigilo gerencial", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/routes/admin.relatorio.tsx"),
      "utf8",
    );
    const tableSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/admin/RelatorioApuracaoTable.tsx"),
      "utf8",
    );
    expect(src).not.toContain(
      "Amostra com menos de 3 respostas válidas. Resultados quantitativos suprimidos para preservar o sigilo individual",
    );
    expect(src).toContain("RelatorioApuracaoTable");
    expect(src).toContain("calcularIndicadoresParticipacaoGes");
    expect(tableSrc).toContain("rotuloTriagemQuestionario");
    expect(src).toContain("AVISO_CONFIDENCIALIDADE_APURACAO_GES");
    expect(AVISO_CONFIDENCIALIDADE_APURACAO_GES).toContain("nenhum nome de respondente");
  });
});
