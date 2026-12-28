import { describe, expect, it } from "vitest";
import {
  erroComMensagemDeLimite,
  lerEntitlement,
  mensagemDeLimite,
  temUsoParaMostrar,
} from "@/lib/entitlement";

const ativa = {
  situacao: "ativa",
  aplica_limites: true,
  pode_coletar: true,
  pode_criar_empresa: false,
  plano_nome: "Starter",
  ciclo_inicio: "2027-01-01T00:00:00+00:00",
  ciclo_fim: "2027-02-01T00:00:00+00:00",
  max_empresas: 1,
  empresas_ocupadas: 1,
  quota_mensal: 100,
  respostas_consumidas: 40,
  respostas_restantes: 60,
  cancelamento_agendado: false,
};

describe("lerEntitlement", () => {
  it("lê o JSON da função do banco", () => {
    const e = lerEntitlement(ativa);
    expect(e).toMatchObject({
      situacao: "ativa",
      aplicaLimites: true,
      podeColetar: true,
      podeCriarEmpresa: false,
      maxEmpresas: 1,
      empresasOcupadas: 1,
      quotaMensal: 100,
      respostasConsumidas: 40,
      respostasRestantes: 60,
    });
  });

  it("situação desconhecida ou ausente vira a leitura mais restritiva", () => {
    expect(lerEntitlement({ situacao: "premium_infinito" }).situacao).toBe("bloqueada");
    expect(lerEntitlement(null).situacao).toBe("bloqueada");
    expect(lerEntitlement("erro").podeColetar).toBe(false);
  });

  it("só aceita true literal nas permissões (nada de 'true' em texto)", () => {
    const e = lerEntitlement({ ...ativa, pode_coletar: "true", pode_criar_empresa: 1 });
    expect(e.podeColetar).toBe(false);
    expect(e.podeCriarEmpresa).toBe(false);
  });

  it("aceita números vindos como texto e rejeita lixo", () => {
    const e = lerEntitlement({ ...ativa, quota_mensal: "300", respostas_consumidas: "abc" });
    expect(e.quotaMensal).toBe(300);
    expect(e.respostasConsumidas).toBeNull();
  });
});

describe("temUsoParaMostrar", () => {
  it("mostra para conta com assinatura e plano", () => {
    expect(temUsoParaMostrar(lerEntitlement(ativa))).toBe(true);
  });
  it("não mostra para admin nem para conta sem assinatura", () => {
    expect(temUsoParaMostrar(lerEntitlement({ situacao: "admin" }))).toBe(false);
    expect(temUsoParaMostrar(lerEntitlement({ situacao: "sem_assinatura" }))).toBe(false);
  });
});

describe("mensagens de limite", () => {
  it("traduz cada código do banco", () => {
    expect(mensagemDeLimite({ message: "LIMITE_EMPRESAS: o plano permite 1 empresa(s)" })).toMatch(
      /limite de empresas/,
    );
    expect(mensagemDeLimite({ message: "QUOTA_ESGOTADA: as respostas do ciclo acabaram" })).toMatch(
      /respostas incluídas/,
    );
    expect(mensagemDeLimite("ASSINATURA_NAO_ATIVA: ...")).toMatch(/não está em dia/);
  });

  it("outros erros passam sem mudança", () => {
    const original = { message: "duplicate key value" };
    expect(mensagemDeLimite(original)).toBeNull();
    expect(erroComMensagemDeLimite(original)).toBe(original);
  });

  it("erro de limite vira Error com a mensagem amigável", () => {
    const e = erroComMensagemDeLimite({ message: "QUOTA_ESGOTADA: x" });
    expect(e).toBeInstanceOf(Error);
    expect((e as Error).message).not.toContain("QUOTA_ESGOTADA");
  });
});
