import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  bloqueioExclusaoEmpresa,
  camposEditaveisPergunta,
  dimensaoTravada,
  gerarCsvRespostas,
} from "@/lib/protecao-respostas";
import { lerCsv } from "@/lib/planilha";
import type { Resposta } from "@/lib/respostas";

/* Respostas coletadas são definitivas. DADOS FICTÍCIOS. */

const ler = (p: string) => readFileSync(p, "utf8");

describe("excluir empresa", () => {
  it("bloqueia com respostas e quando a contagem falha; libera só com zero", () => {
    expect(bloqueioExclusaoEmpresa(22)).toContain("22 resposta(s)");
    expect(bloqueioExclusaoEmpresa(NaN)).not.toBeNull();
    expect(bloqueioExclusaoEmpresa(0)).toBeNull();
  });

  it("a tela confere no servidor antes de excluir e não promete mais manter as respostas", () => {
    const tela = ler("src/routes/admin.empresas.tsx");
    expect(tela).not.toContain("Respostas existentes serão mantidas");
    expect(tela.indexOf("await contarRespostasEmpresa(")).toBeGreaterThan(0);
    expect(tela.indexOf("await contarRespostasEmpresa(")).toBeLessThan(
      tela.indexOf("await deleteEmpresa("),
    );
  });
});

describe("editor do questionário", () => {
  const uso = { versoesComRespostas: ["v1"], temRespostaSemVersao: false };
  const p = { codigo: "d1", texto: "T", escala: "freq", reverse: true, ordem: 2, ativo: false };

  it("trava a versão respondida e, na dúvida, trava", () => {
    expect(dimensaoTravada({ versao_id: "v1" }, uso)).toBe(true);
    expect(dimensaoTravada({ versao_id: "v2" }, uso)).toBe(false);
    expect(dimensaoTravada({ versao_id: null }, uso)).toBe(true);
    expect(dimensaoTravada({ versao_id: "v2" }, null)).toBe(true);
  });

  it("versão travada só grava ordem e ativo", () => {
    expect(camposEditaveisPergunta(p, true)).toEqual({ ordem: 2, ativo: false });
    expect(camposEditaveisPergunta(p, false)).toEqual(p);
  });
});

describe("cópia de segurança das respostas", () => {
  const r = (id: string, answers: Record<string, number>, extra = {}) =>
    ({
      id,
      codigoEmpresa: "FIC",
      nomeEmpresa: "Fictícia; Ltda",
      setor: 'Costura "A"',
      cargo: "=CMD()",
      answers,
      criadoEm: "2026-12-08T10:00:00Z",
      versaoId: "v1",
      ...extra,
    }) as Resposta;

  it("preserva todas as respostas, sem perder código de pergunta", () => {
    const dados = [r("1", { o2: 3, o10: 1 }), r("2", { o2: 5, d1: 4 })];
    const csv = gerarCsvRespostas(dados);
    const [cab, ...linhas] = lerCsv(new TextEncoder().encode(csv).buffer as ArrayBuffer);
    expect(linhas).toHaveLength(2);
    expect(cab.slice(8, -1)).toEqual(["d1", "o2", "o10"]);
    linhas.forEach((l, i) => expect(JSON.parse(l[l.length - 1])).toEqual(dados[i].answers));
    expect(linhas[0][6]).toBe('Costura "A"');
    expect(linhas[0][7]).toBe("'=CMD()"); // fórmula neutralizada
  });
});

describe("migration proposta", () => {
  it("fica fora de supabase/migrations e não apaga nem altera linhas", () => {
    const sql = ler("supabase/propostas/respostas_impedir_exclusao_em_cascata.sql")
      .split("\n")
      .filter((l) => !l.startsWith("--"))
      .join("\n");
    expect(sql).toMatch(/on delete restrict/i);
    expect(sql).not.toMatch(/delete from|truncate|drop table|update public/i);
  });
});
