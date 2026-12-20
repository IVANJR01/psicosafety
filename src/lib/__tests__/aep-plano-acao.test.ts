import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DIMENSIONS } from "@/lib/copsoq";
import { buildAepDataset, gesMapKey } from "@/lib/exports/aep-data";
import {
  calcularInventario,
  celulasPlano,
  linhasPlano,
  tabelaResultadoQuestionario,
} from "@/lib/exports/aep-conteudo";
import { avaliacaoVazia, efetivoDasAvaliacoes } from "@/lib/avaliacao-campo";
import { chaveAcaoPlano, type AcoesPlano } from "@/lib/plano-acao";
import type { Resposta } from "@/lib/storage";

const SOBRECARGA = "Excesso de demandas no trabalho (sobrecarga)";

function grupo(setor: string, n: number, demandas: number) {
  return Array.from({ length: n }, (_, j) => {
    const answers: Record<string, number> = {};
    for (const d of DIMENSIONS) {
      const r = d.id === "demandas" || d.id === "interface" ? demandas : 1;
      for (const q of d.questions) answers[q.id] = q.reverse ? 6 - r : r;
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

function montar() {
  const setores = ["Costura", "Loja"];
  return buildAepDataset({
    empresa: null,
    empresaNome: "Empresa Fictícia",
    setorFiltro: "",
    campanhaNome: "",
    responsavelTecnico: "",
    respostas: [...grupo("Costura", 6, 5), ...grupo("Loja", 4, 2)],
    agruparPorGes: true,
    gesPorSetor: Object.fromEntries(setores.map((s, i) => [gesMapKey("FIC", s), String(i + 1).padStart(2, "0")])),
    gesCadastrados: setores.map((s, i) => ({
      codigoEmpresa: "FIC",
      setor: s,
      ges: String(i + 1).padStart(2, "0"),
    })),
    dimensoes: DIMENSIONS,
    rascunho: true,
  });
}

describe("plano de ação editável", () => {
  const ds = montar();
  const rotulo = ds.gesInventario.find((g) => /Costura/.test(g.label))!.label;

  it("expostos da avaliação de campo preenchem Efetivo total", () => {
    const efetivo = efetivoDasAvaliacoes({
      [rotulo]: { ...avaliacaoVazia(rotulo), expostos: 12 },
    });
    const { linhas } = tabelaResultadoQuestionario(ds, efetivo);
    expect(linhas.find((l) => l.label === rotulo)?.efetivo).toBe("12");
  });

  it("ação salva substitui 'A definir com a empresa' nas células do PDF", () => {
    const inv = calcularInventario(ds);
    const sem = linhasPlano(inv).find((l) => l.perigo === SOBRECARGA && /Costura/.test(l.ges))!;
    expect(sem.medidas.join(" ")).toMatch(/Revisar|Acompanhar|Aferir/);
    expect(sem.medidas.some((m) => /^Manter\b/i.test(m))).toBe(false);
    expect(celulasPlano(sem).slice(-3)).toEqual(Array(3).fill("A definir com a empresa"));
    const acoes: AcoesPlano = {
      [chaveAcaoPlano(rotulo, SOBRECARGA)]: {
        gesChave: rotulo,
        perigo: SOBRECARGA,
        medidas: "Pausas programadas\nRevezamento de tarefas",
        responsavel: "Supervisão da costura",
        prazo: "60 dias",
        acompanhamento: "Reunião quinzenal",
        afericao: "Questionário de ritmo em 90 dias",
        status: "em_andamento",
      },
    };
    const com = linhasPlano(inv, acoes).find((l) => l.perigo === SOBRECARGA && /Costura/.test(l.ges))!;
    expect(com.medidas).toEqual(["Pausas programadas", "Revezamento de tarefas"]);
    expect(com.responsavel).toBe("Supervisão da costura");
    expect(com.status).toBe("em_andamento");
    const celulas = celulasPlano(com);
    expect(celulas).toContain("Supervisão da costura");
    expect(celulas).toContain("Reunião quinzenal");
    expect(celulas).toContain("Questionário de ritmo em 90 dias");
    expect(celulas.join(" ")).not.toMatch(/A definir com a empresa/);
  });

  it("Relatórios tem 4 abas objetivas, sem AEP Premium vazia", () => {
    const src = readFileSync("src/routes/admin.relatorio.tsx", "utf8");
    expect(src).not.toMatch(/TabsTrigger value="aep"/);
    expect(src).not.toContain("Clique no botão azul");
    expect(src).toContain('value="apuracao"');
    expect(src).toContain('value="respostas"');
    expect(src).toContain('value="pgr"');
    expect(src).toContain('value="plano"');
  });

  it("Medidas de controle não pede redigitar domínio, nível e perigo", () => {
    const src = readFileSync("src/routes/admin.medidas-controle.tsx", "utf8");
    expect(src).not.toContain("Nova medida");
    expect(src).not.toContain("Nível de risco PGR");
    expect(src).not.toContain("resumo do inventário");
    expect(src).toContain("Plano de Ação");
    expect(src).toContain("/admin/relatorio");
  });
});
