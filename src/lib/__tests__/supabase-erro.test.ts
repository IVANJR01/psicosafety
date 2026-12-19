import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ehViolacaoUnica, formatarErroSupabase } from "@/lib/supabase-erro";

describe("formatarErroSupabase", () => {
  it("extrai message, details, hint e code de PostgrestError", () => {
    const err = {
      message: "there is no unique or exclusion constraint matching the ON CONFLICT specification",
      details: "On conflict action cannot be performed",
      hint: "Use a unique index without expressions",
      code: "42P10",
    };
    expect(formatarErroSupabase(err)).toBe(
      "there is no unique or exclusion constraint matching the ON CONFLICT specification — On conflict action cannot be performed — Use a unique index without expressions — (42P10)",
    );
    expect(formatarErroSupabase(err)).not.toContain("[object Object]");
  });

  it("não vira [object Object] quando o catch faz String(err)", () => {
    const err = { message: "Could not find the 'ajustes_p' column", details: "", hint: "", code: "PGRST204" };
    expect(String(err)).toBe("[object Object]");
    expect(formatarErroSupabase(err)).toBe("Could not find the 'ajustes_p' column — (PGRST204)");
  });

  it("aceita Error padrão e string", () => {
    expect(formatarErroSupabase(new Error("falha de rede"))).toBe("falha de rede");
    expect(formatarErroSupabase("timeout")).toBe("timeout");
  });

  it("não devolve [object Object] para objeto vazio ou string inútil", () => {
    expect(formatarErroSupabase({})).toBe("erro desconhecido");
    expect(formatarErroSupabase("[object Object]")).toBe("erro desconhecido");
    expect(formatarErroSupabase(null)).toBe("erro desconhecido");
  });
});

describe("telas de Inventário PGR e Plano de Ação", () => {
  it("não interpolam String(err) nos salvamentos", () => {
    for (const arquivo of [
      "src/components/admin/AvaliacaoCampoEdicao.tsx",
      "src/components/admin/PlanoAcaoEdicao.tsx",
    ]) {
      const src = readFileSync(arquivo, "utf8");
      expect(src).toContain("formatarErroSupabase");
      expect(src).not.toMatch(/err instanceof Error \? err\.message : String\(err\)/);
    }
  });
});

describe("ehViolacaoUnica", () => {
  it("reconhece o código 23505 do Postgres", () => {
    expect(ehViolacaoUnica({ code: "23505", message: "duplicate" })).toBe(true);
    expect(ehViolacaoUnica({ code: "42P10", message: "on conflict" })).toBe(false);
    expect(ehViolacaoUnica(new Error("x"))).toBe(false);
  });
});
