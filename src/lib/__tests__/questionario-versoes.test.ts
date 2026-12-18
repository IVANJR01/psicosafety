import { describe, expect, it } from "vitest";
import { agruparDimsPorVersao, rotuloGrupoVersao, vigenteId } from "@/lib/questionario-versoes";
import {
  gerarCsvQuestionario,
  montarLinhasQuestionario,
  resumoVersoes,
  type PerguntaExport,
} from "@/lib/exports/questionario-export";

// Retrato do banco atual: duas versões, ambas com tudo ativo, mesmos códigos.
const versoes = [
  { id: "vInt", codigo: "interno-v1", nome: "Interno", vigente: false },
  { id: "vVig", codigo: "PSICOSAFETY-2026-01", nome: "Vigente", vigente: true },
];
const dims = [
  { id: "i-org", slug: "org", titulo: "Organização", ordem: 1, ativo: true, versao_id: "vInt" },
  { id: "v-dem", slug: "dem", titulo: "Demandas", ordem: 2, ativo: true, versao_id: "vVig" },
  { id: "v-org", slug: "org", titulo: "Organização", ordem: 1, ativo: true, versao_id: "vVig" },
  {
    id: "i-dem",
    slug: "dem",
    titulo: "Exigências laborais",
    ordem: 2,
    ativo: true,
    versao_id: "vInt",
  },
];
const p = (id: string, dim: string, codigo: string): PerguntaExport => ({
  id,
  dimensao_id: dim,
  codigo,
  texto: `${dim} ${codigo}`,
  escala: "freq",
  reverse: false,
  ordem: 1,
  ativo: true,
});
const pergs = [
  p("1", "i-org", "o1"),
  p("2", "v-org", "o1"),
  p("3", "v-dem", "d1"),
  p("4", "i-dem", "d1"),
];

describe("banco de perguntas separado por versão", () => {
  it("põe a vigente primeiro e não intercala as versões", () => {
    const g = agruparDimsPorVersao(dims, versoes);
    expect(g.map((x) => x.versao?.codigo)).toEqual(["PSICOSAFETY-2026-01", "interno-v1"]);
    expect(g[0].emUso).toBe(true);
    expect(g[1].emUso).toBe(false);
    expect(g[0].dims.map((d) => d.id)).toEqual(["v-org", "v-dem"]);
    expect(vigenteId(versoes)).toBe("vVig");
    expect(rotuloGrupoVersao(g[1])).toContain("fora do link");
  });

  it("não perde nenhuma pergunta: a antiga continua listada", () => {
    const linhas = montarLinhasQuestionario(dims, pergs, [], versoes);
    expect(linhas).toHaveLength(4);
    expect(linhas.map((l) => l.emUso)).toEqual([true, true, false, false]);
  });

  it("deixa claro quais perguntas aparecem no link", () => {
    const linhas = montarLinhasQuestionario(dims, pergs, [], versoes);
    expect(resumoVersoes(linhas)).toBe(
      "No link: PSICOSAFETY-2026-01 (2 perguntas). Fora do link, guardadas para ler respostas antigas: interno-v1 (2).",
    );
    const csv = gerarCsvQuestionario(linhas).split("\r\n");
    expect(csv[0]).toContain("Aparece no link");
    expect(csv[1].endsWith(";Sim")).toBe(true);
    expect(csv[3].endsWith(";Não")).toBe(true);
  });

  it("sem versão vigente, avisa em vez de dizer que tudo está no link", () => {
    const sem = versoes.map((v) => ({ ...v, vigente: false }));
    const linhas = montarLinhasQuestionario(dims, pergs, [], sem);
    expect(resumoVersoes(linhas)).toContain("nenhuma versão vigente (0 perguntas)");
  });
});
