import { describe, expect, it } from "vitest";
import { DIMENSIONS, dimensionRiskScoreOuNulo, type Dimension } from "@/lib/copsoq";
import { aggregateBySetor, aggregateDimensions } from "@/lib/empresa-stats";
import { AVALIACAO_PENDENTE } from "@/lib/risco-matriz";
import {
  exigirVersaoUnica,
  grupoSelecionado,
  mensagemVersaoUnica,
  separarPorVersao,
} from "@/lib/versoes-respostas";
import { gerarPgrPdf } from "@/lib/pgr-pdf";
import type { Empresa, Resposta } from "@/lib/storage";

/*
 * Cenário FICTÍCIO com duas versões do questionário.
 *
 * - "v-atual": a estrutura padrão (Interface com os itens aprovados i2/i3).
 * - "v-antiga": os MESMOS códigos com outro conteúdo — i2/i3 perguntavam sobre
 *   salário, e o item "o1" de Organização era pontuado invertido.
 *
 * É o risco apontado na revisão: pontuar uma resposta da v-antiga com a
 * estrutura carregada hoje atribui a ela perguntas que a pessoa não respondeu.
 */
const V_ATUAL = "v-atual";
const V_ANTIGA = "v-antiga";

const estruturaAtual: Dimension[] = DIMENSIONS.map((d) => ({ ...d, questions: [...d.questions] }));
const estruturaAntiga: Dimension[] = DIMENSIONS.map((d) => {
  if (d.id === "interface")
    return {
      ...d,
      questions: d.questions.map((q) =>
        q.id === "i2" || q.id === "i3"
          ? { ...q, text: "Você está satisfeito com o seu salário?" }
          : q,
      ),
    };
  if (d.id === "organizacao")
    return {
      ...d,
      questions: d.questions.map((q, i) => (i === 0 ? { ...q, reverse: !q.reverse } : q)),
    };
  return d;
});

function resposta(id: string, versaoId: string | null, criadoEm: string, setor = "Produção") {
  const answers: Record<string, number> = {};
  for (const d of DIMENSIONS) for (const q of d.questions) answers[q.id] = q.reverse ? 1 : 5;
  return { id, setor, answers, criadoEm, versaoId } as unknown as Resposta;
}

const antigas = [
  resposta("a1", V_ANTIGA, "2025-03-01T10:00:00Z"),
  resposta("a2", V_ANTIGA, "2025-03-02T10:00:00Z"),
];
const atuais = [resposta("n1", V_ATUAL, "2026-10-01T10:00:00Z")];
const semVersao = [resposta("s1", null, "2024-01-01T10:00:00Z")];
const todas = [...antigas, ...semVersao, ...atuais];

describe("separação das respostas por versão do questionário", () => {
  it("agrupa por versaoId, mais recente primeiro, e separa as sem versão", () => {
    const sep = separarPorVersao(todas);
    expect(sep.grupos.map((g) => [g.versaoId, g.respostas.map((r) => r.id)])).toEqual([
      [V_ATUAL, ["n1"]],
      [V_ANTIGA, ["a1", "a2"]],
    ]);
    expect(sep.semVersao.map((r) => r.id)).toEqual(["s1"]);
  });

  it("exibe a versão escolhida; sem escolha válida, a mais recente", () => {
    const sep = separarPorVersao(todas);
    expect(grupoSelecionado(sep, null)?.versaoId).toBe(V_ATUAL);
    expect(grupoSelecionado(sep, V_ANTIGA)?.versaoId).toBe(V_ANTIGA);
    expect(grupoSelecionado(sep, "inexistente")?.versaoId).toBe(V_ATUAL);
    expect(grupoSelecionado(separarPorVersao(semVersao), null)).toBeNull();
  });
});

describe("cada resposta é pontuada com a estrutura da sua versão", () => {
  it("o mesmo código, com outro significado, muda o enquadramento de Interface", () => {
    const comAntiga = aggregateDimensions(antigas, estruturaAntiga).find(
      (a) => a.dim.id === "interface",
    )!;
    // Na versão antiga i2/i3 não são os itens aprovados: sem enquadramento.
    expect(comAntiga.n).toBe(2);
    expect(comAntiga.sev).toBeNull();
    expect(comAntiga.risco.label).toBe(AVALIACAO_PENDENTE);

    // A MESMA resposta lida com a estrutura atual seria enquadrada em
    // sobrecarga — é exatamente o erro que a separação evita.
    const comAtualPorEngano = aggregateDimensions(antigas, estruturaAtual).find(
      (a) => a.dim.id === "interface",
    )!;
    expect(comAtualPorEngano.sev).toBe(4);
  });

  it("o mesmo código com outra regra de pontuação muda o percentual", () => {
    const orgAntiga = estruturaAntiga.find((d) => d.id === "organizacao")!;
    const orgAtual = estruturaAtual.find((d) => d.id === "organizacao")!;
    const r = antigas[0];
    expect(dimensionRiskScoreOuNulo(orgAntiga, r.answers)).not.toBe(
      dimensionRiskScoreOuNulo(orgAtual, r.answers),
    );
  });

  it("a consolidação de uma versão conta só as respostas dela", () => {
    const sep = separarPorVersao(todas);
    const antiga = grupoSelecionado(sep, V_ANTIGA)!;
    const aggs = aggregateDimensions(antiga.respostas, estruturaAntiga);
    expect(Math.max(...aggs.map((a) => a.n))).toBe(2);
    const [setor] = aggregateBySetor(antiga.respostas, estruturaAntiga);
    expect(setor.n).toBe(2);
  });

  it("resposta sem versão não entra em nenhum grupo pontuado", () => {
    const sep = separarPorVersao(todas);
    const pontuadas = sep.grupos.flatMap((g) => g.respostas.map((r) => r.id));
    expect(pontuadas).not.toContain("s1");
  });
});

describe("documentos exigem recorte de uma única versão identificada", () => {
  it("uma versão só: segue", () => {
    expect(exigirVersaoUnica(antigas)).toEqual({
      ok: true,
      versaoId: V_ANTIGA,
      respostas: antigas,
    });
  });

  it("versões misturadas: recusa e diz quantas", () => {
    const r = exigirVersaoUnica([...antigas, ...atuais]);
    expect(r).toEqual({ ok: false, motivo: "varias_versoes", versoes: [V_ATUAL, V_ANTIGA] });
    if (!r.ok) expect(mensagemVersaoUnica(r)).toMatch(/2 versões do questionário/);
  });

  it("alguma resposta sem versão: recusa, sem presumir a estrutura atual", () => {
    const r = exigirVersaoUnica([...atuais, ...semVersao]);
    expect(r).toEqual({ ok: false, motivo: "sem_versao", semVersao: 1 });
    if (!r.ok) expect(mensagemVersaoUnica(r)).toMatch(/não podem ser pontuadas/);
  });

  const empresa = { nome: "Empresa Fictícia", codigo: "FIC" } as Empresa;

  it("PGR em PDF recusa versões misturadas", async () => {
    await expect(
      gerarPgrPdf(empresa, [...antigas, ...atuais], estruturaAtual, "v-atual"),
    ).rejects.toThrow(/versões do questionário/);
  });

  it("PGR em PDF recusa respostas sem versão", async () => {
    await expect(gerarPgrPdf(empresa, semVersao, estruturaAtual, "—")).rejects.toThrow(
      /versão do questionário identificada/,
    );
  });
});
