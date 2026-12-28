import { describe, expect, it } from "vitest";
import {
  erroComMensagemDeLimite,
  estadoComercial,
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
    expect(mensagemDeLimite("ASSINATURA_NAO_ATIVA: ...")).toMatch(/Sem assinatura em dia/);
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

describe("Modelo A: assinatura obrigatória e estado comercial", () => {
  const base = { aplica_limites: false, max_empresas: 3, quota_mensal: 300 };

  it("usa pode_operar do banco quando vem", () => {
    expect(lerEntitlement({ ...base, situacao: "ativa", pode_operar: false }).podeOperar).toBe(
      false,
    );
    expect(lerEntitlement({ ...base, situacao: "cancelada", pode_operar: true }).podeOperar).toBe(
      true,
    );
  });

  it("sem o campo, deduz pela situação e nunca libera sem assinatura", () => {
    expect(lerEntitlement({ situacao: "ativa" }).podeOperar).toBe(true);
    expect(lerEntitlement({ situacao: "tolerancia" }).podeOperar).toBe(true);
    expect(lerEntitlement({ situacao: "admin" }).podeOperar).toBe(true);
    for (const s of ["sem_assinatura", "cancelada", "bloqueada", "qualquer", undefined]) {
      expect(lerEntitlement({ situacao: s }).podeOperar).toBe(false);
    }
    expect(lerEntitlement(null).podeOperar).toBe(false);
  });

  it("o status do perfil não dá acesso: só a situação da assinatura conta", () => {
    const e = lerEntitlement({ situacao: "sem_assinatura", status: "active" });
    expect(e.podeOperar).toBe(false);
    expect(estadoComercial(e)?.titulo).toBe("Assine para começar");
  });

  it("textos de cada estado", () => {
    const t = (situacao: string, extra = {}) =>
      estadoComercial(lerEntitlement({ ...base, situacao, ...extra }))?.titulo ?? null;
    expect(t("sem_assinatura")).toBe("Assine para começar");
    expect(t("tolerancia")).toBe("Pagamento pendente");
    expect(t("cancelada")).toBe("Acesso somente leitura");
    expect(t("bloqueada")).toBe("Assinatura necessária");
    expect(t("ativa")).toBeNull();
    expect(t("ativa", { cancelamento_agendado: true })).toBe("Plano ativo até o fim do ciclo");
    expect(t("admin")).toBeNull();
  });

  it("não promete liberação imediata após o pagamento", () => {
    for (const s of ["sem_assinatura", "tolerancia", "cancelada", "bloqueada"]) {
      const d = estadoComercial(lerEntitlement({ situacao: s }))?.descricao ?? "";
      expect(d).not.toMatch(/imediat/i);
    }
  });

  it("cancelada continua podendo ler e exportar (texto)", () => {
    const d = estadoComercial(lerEntitlement({ situacao: "cancelada" }))?.descricao ?? "";
    expect(d).toMatch(/consultar e exportar/);
  });

  it("traduz VINCULO_CRUZADO e ASSINATURA_NAO_ATIVA", () => {
    expect(mensagemDeLimite({ message: "VINCULO_CRUZADO: x" })).toMatch(/mesma empresa/);
    expect(mensagemDeLimite({ message: "ASSINATURA_NAO_ATIVA: y" })).toMatch(/somente leitura/);
  });
});
