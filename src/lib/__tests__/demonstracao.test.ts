import { describe, expect, it } from "vitest";
import { demonstracaoEncerrada, estadoComercial, lerEntitlement } from "@/lib/entitlement";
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

describe("aviso da demonstração no painel", () => {
  it("durante a demonstração avisa o prazo e que PDF depende de plano", () => {
    const e = lerEntitlement({
      situacao: "ativa",
      pode_operar: true,
      demonstracao: true,
      demonstracao_ate: "2027-01-06T15:00:00Z",
    });
    const a = estadoComercial(e);
    expect(a?.titulo).toBe("Você está em demonstração");
    expect(a?.descricao).toMatch(/06\/01\/2027/);
    expect(a?.descricao).toMatch(/PDF/);
    expect(a?.acao).toBe("Ver planos");
  });

  it("depois que acaba, manda escolher um plano", () => {
    const e = lerEntitlement({
      situacao: "sem_assinatura",
      pode_operar: false,
      demonstracao_encerrada_em: "2027-01-03T15:00:00Z",
    });
    expect(demonstracaoEncerrada(e)).toBe(true);
    expect(estadoComercial(e)?.titulo).toBe("Sua demonstração terminou");
    expect(estadoComercial(e)?.acao).toBe("Escolher um plano");
  });

  it("quem pagou depois da demonstração não vê o aviso", () => {
    const e = lerEntitlement({
      situacao: "ativa",
      pode_operar: true,
      demonstracao: false,
      demonstracao_encerrada_em: "2027-01-03T15:00:00Z",
    });
    expect(demonstracaoEncerrada(e)).toBe(false);
    expect(estadoComercial(e)).toBeNull();
  });

  it("conta sem demonstração continua com o aviso de sempre", () => {
    const e = lerEntitlement({ situacao: "sem_assinatura", pode_operar: false });
    expect(demonstracaoEncerrada(e)).toBe(false);
    expect(estadoComercial(e)?.titulo).toBe("Assine para começar");
  });
});
