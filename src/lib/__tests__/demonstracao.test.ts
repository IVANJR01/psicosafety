import { describe, expect, it } from "vitest";
import { lerEntitlement } from "@/lib/entitlement";
import { demoVigente } from "@/lib/admin-clientes";

describe("demonstração com prazo", () => {
  it("lê a marca de demonstração e o prazo vindos do banco", () => {
    const e = lerEntitlement({
      situacao: "ativa",
      pode_operar: true,
      demonstracao: true,
      demonstracao_ate: "2027-01-06T12:00:00Z",
    });
    expect(e.situacao).toBe("ativa");
    expect(e.podeOperar).toBe(true);
    expect(e.demonstracao).toBe(true);
    expect(e.demonstracaoAte).toBe("2027-01-06T12:00:00Z");
  });

  it("sem o campo (banco antigo), não é demonstração", () => {
    const e = lerEntitlement({ situacao: "ativa", pode_operar: true });
    expect(e.demonstracao).toBe(false);
    expect(e.demonstracaoAte).toBeNull();
  });

  it("valor inesperado não libera nada", () => {
    const e = lerEntitlement({ situacao: "demonstracao", demonstracao: "sim" });
    expect(e.situacao).toBe("bloqueada");
    expect(e.demonstracao).toBe(false);
  });

  it("demoVigente respeita o prazo", () => {
    const agora = new Date("2027-01-01T00:00:00Z");
    expect(demoVigente({ demo_ate: "2027-01-06T00:00:00Z" }, agora)).toBe(true);
    expect(demoVigente({ demo_ate: "2026-12-31T00:00:00Z" }, agora)).toBe(false);
    expect(demoVigente({ demo_ate: null }, agora)).toBe(false);
  });
});
