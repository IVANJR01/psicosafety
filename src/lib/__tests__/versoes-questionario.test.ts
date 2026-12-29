import { describe, expect, it } from "vitest";
import { DIMENSIONS, dimensionRiskScoreOuNulo, type Dimension } from "@/lib/copsoq";
import { aggregateBySetor, aggregateDimensions } from "@/lib/empresa-stats";
import { AVALIACAO_PENDENTE } from "@/lib/risco-matriz";
import { buildAepDataset } from "@/lib/exports/aep-data";
import {
  contagemComEstrutura,
  haRespostasNaoUtilizadas,
  quatroContagens,
  textoContagemRelatorio,
  contarPorVersao,
  descreverContagem,
  mensagemRecorteDaVersao,
  recorteDaVersao,
  TEXTO_SEM_VERSAO,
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
  return { id, setor, cargo: "Operador", answers, criadoEm, versaoId } as unknown as Resposta;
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

  it("exibe a versão escolhida; sem escolha válida, a com mais respostas", () => {
    const sep = separarPorVersao(todas);
    // V_ANTIGA tem 2 respostas e V_ATUAL 1.
    expect(grupoSelecionado(sep, null)?.versaoId).toBe(V_ANTIGA);
    expect(grupoSelecionado(sep, V_ATUAL)?.versaoId).toBe(V_ATUAL);
    expect(grupoSelecionado(sep, "inexistente")?.versaoId).toBe(V_ANTIGA);
    expect(grupoSelecionado(separarPorVersao(semVersao), null)).toBeNull();
  });

  it("empate no número de respostas: a versão mais recente", () => {
    const sep = separarPorVersao(todas.filter((r) => r.id !== "a2"));
    expect(grupoSelecionado(sep, null)?.versaoId).toBe(V_ATUAL);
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

describe("respostas históricas (sem versão): preservadas, nunca pontuadas", () => {
  it("todas sem versão: nenhuma classificação e aviso de recuperar o questionário", () => {
    const historicas = [semVersao[0], resposta("s2", null, "2024-02-01T10:00:00Z")];
    const r = recorteDaVersao(historicas, null);
    expect(r).toEqual({ ok: false, motivo: "somente_sem_versao", semVersao: 2 });
    if (!r.ok) expect(mensagemRecorteDaVersao(r)).toMatch(/recuperar a estrutura do questionário/);
    expect(contarPorVersao(historicas, null)).toEqual({
      total: 2,
      comVersao: 0,
      semVersao: 2,
      outrasVersoes: 0,
      utilizadas: 0,
    });
    expect(grupoSelecionado(separarPorVersao(historicas), null)).toBeNull();
  });

  it("versionadas + sem versão: usa só as versionadas e conta as históricas", () => {
    const r = recorteDaVersao([...atuais, ...semVersao], null);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.respostas.map((x) => x.id)).toEqual(["n1"]);
    expect(r.contagem).toEqual({
      total: 2,
      comVersao: 1,
      semVersao: 1,
      outrasVersoes: 0,
      utilizadas: 1,
    });
  });

  it("duas versões no recorte: cada documento usa uma só, sem misturar", () => {
    const padrao = recorteDaVersao(todas, null);
    const antiga = recorteDaVersao(todas, V_ANTIGA);
    expect(padrao.ok && padrao.versaoId).toBe(V_ANTIGA);
    expect(antiga.ok && antiga.respostas.every((x) => x.versaoId === V_ANTIGA)).toBe(true);
    if (antiga.ok)
      expect(antiga.contagem).toEqual({
        total: 4,
        comVersao: 3,
        semVersao: 1,
        outrasVersoes: 1,
        utilizadas: 2,
      });
    expect(recorteDaVersao(atuais, V_ANTIGA)).toEqual({
      ok: false,
      motivo: "versao_nao_encontrada",
      versaoId: V_ANTIGA,
    });
  });

  it("AEP da versão selecionada: históricas excluídas da pontuação e informadas", () => {
    const r = recorteDaVersao(todas, V_ANTIGA);
    if (!r.ok) throw new Error("recorte deveria ser válido");
    const dataset = buildAepDataset({
      empresa: null,
      empresaNome: "Empresa Fictícia",
      setorFiltro: "",
      campanhaNome: "",
      responsavelTecnico: "",
      respostas: r.respostas,
      agruparPorGes: false,
      dimensoes: estruturaAntiga,
      versaoQuestionario: { nome: "Versão 2025 (fictícia)", contagem: r.contagem },
    });
    // Só as 2 respostas da versão antiga entram; a histórica e a da versão
    // atual não são pontuadas, mas aparecem na contagem do relatório.
    expect(dataset.totalRespostas).toBe(2);
    expect(dataset.versaoQuestionario?.contagem.semVersao).toBe(1);
    expect(dataset.versaoQuestionario?.contagem.outrasVersoes).toBe(1);
    // E Interface segue a estrutura da versão antiga: sem enquadramento.
    const itf = dataset.setores[0].fatores.find((f) => f.dim.id === "interface")!;
    expect(itf.n).toBe(2);
    expect(itf.semEnquadramento).toBe("sem_itens_correspondentes");
    expect(descreverContagem(r.contagem, "Versão 2025")).toContain(
      "1 sem versão identificada (histórica, não pontuada)",
    );
  });

  it("preserva integralmente o histórico: nada é alterado, perdido ou duplicado", () => {
    const antes = structuredClone(todas);
    const sep = separarPorVersao(todas);
    contarPorVersao(todas, V_ANTIGA);
    recorteDaVersao(todas, V_ANTIGA);
    exigirVersaoUnica(todas);
    // Entrada intacta (inclusive versaoId nulo das históricas).
    expect(todas).toEqual(antes);
    expect(todas.find((r) => r.id === "s1")?.versaoId).toBeNull();
    // Cada resposta aparece exatamente uma vez entre grupos e históricas.
    const ids = [...sep.grupos.flatMap((g) => g.respostas), ...sep.semVersao].map((r) => r.id);
    expect(ids.sort()).toEqual(todas.map((r) => r.id).sort());
  });

  it("rótulo padrão das respostas históricas", () => {
    expect(TEXTO_SEM_VERSAO).toBe(
      "Resposta histórica — versão do questionário não identificada — não pontuada.",
    );
  });
});

describe("as quatro contagens aparecem sempre", () => {
  it("uma versão só, sem históricas: quatro números, inclusive o zero, sem aviso", () => {
    const c = contarPorVersao(antigas, null);
    expect(quatroContagens(c)).toEqual([
      { rotulo: "Respostas existentes", valor: 2 },
      { rotulo: "Com versão identificada", valor: 2 },
      { rotulo: "Sem versão identificada (históricas, não pontuadas)", valor: 0 },
      { rotulo: "Utilizadas na classificação", valor: 2 },
    ]);
    expect(haRespostasNaoUtilizadas(c)).toBe(false);
    const texto = textoContagemRelatorio(c);
    expect(texto).toBe(
      "2 existente(s); 2 com versão identificada; 0 sem versão identificada " +
        "(respostas históricas — não pontuadas); 2 utilizada(s) na classificação.",
    );
  });

  it("com históricas: mesmas quatro contagens e aviso de atenção", () => {
    const c = contarPorVersao([...atuais, ...semVersao], null);
    expect(quatroContagens(c).map((x) => x.valor)).toEqual([2, 1, 1, 1]);
    expect(haRespostasNaoUtilizadas(c)).toBe(true);
    expect(textoContagemRelatorio(c)).toContain("1 sem versão identificada");
  });

  it("com outra versão não somada: contagem extra e aviso de atenção", () => {
    const c = contarPorVersao(todas, V_ANTIGA);
    expect(quatroContagens(c).map((x) => x.valor)).toEqual([4, 3, 1, 2]);
    expect(haRespostasNaoUtilizadas(c)).toBe(true);
    expect(textoContagemRelatorio(c)).toContain("1 de outra(s) versão(ões), não somadas");
  });

  it("só uma versão: as regras de pontuação não mudam (todas utilizadas)", () => {
    const r = recorteDaVersao(antigas, null);
    expect(r.ok && r.respostas).toEqual(antigas);
    expect(r.ok && r.contagem.utilizadas).toBe(antigas.length);
  });
});

describe("estrutura da versão não carregada (ou com erro)", () => {
  it("'utilizadas' fica em 0: nada foi classificado; o resto da contagem não muda", () => {
    const c = contarPorVersao(antigas, null);
    expect(contagemComEstrutura(c, false)).toEqual({ ...c, utilizadas: 0 });
    expect(contagemComEstrutura(c, true)).toEqual(c);
  });

  it("erro de carregamento não aciona o destaque de atenção sem respostas excluídas", () => {
    const c = contagemComEstrutura(contarPorVersao(antigas, null), false);
    expect(haRespostasNaoUtilizadas(c)).toBe(false);
  });

  it("com respostas excluídas, o destaque continua mesmo durante o carregamento", () => {
    const c = contagemComEstrutura(contarPorVersao([...antigas, ...semVersao], null), false);
    expect(haRespostasNaoUtilizadas(c)).toBe(true);
    expect(c.outrasVersoes).toBe(0);
    expect(c.semVersao).toBe(1);
  });
});
