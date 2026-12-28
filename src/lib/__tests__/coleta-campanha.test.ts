import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

// Cliente do questionário: qual função do banco é chamada e o que o
// trabalhador vê quando o banco recusa a coleta. A regra de verdade
// (campanha, assinatura, quota) está no banco e é testada em
// supabase/tests/coleta.test.sql.

const chamadas: Array<{ fn: string; args: Record<string, unknown> }> = [];
let respostaRpc: { error: { message: string } | null } = { error: null };

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (fn: string, args: Record<string, unknown>) => {
      chamadas.push({ fn, args });
      return Promise.resolve(respostaRpc);
    },
  },
}));

const { saveResposta, MENSAGEM_COLETA_INDISPONIVEL } = await import("@/lib/respostas");

const base = {
  codigoEmpresa: "EMP1",
  nomeEmpresa: "Empresa Fictícia",
  setor: "Setor",
  cargo: "Função",
  answers: { q1: 1 },
};

beforeEach(() => {
  chamadas.length = 0;
  respostaRpc = { error: null };
});

describe("envio de resposta", () => {
  it("link assinado vem antes da campanha (a validade do link não pode ser pulada)", async () => {
    await saveResposta({ ...base, exp: 123, sig: "a".repeat(64), campanhaCodigo: "CAMP1" });
    expect(chamadas.map((c) => c.fn)).toEqual(["submeter_resposta_assinada"]);
    expect(chamadas[0].args.p_codigo).toBe("EMP1");
  });

  it("sem assinatura, usa a campanha", async () => {
    await saveResposta({ ...base, campanhaCodigo: "CAMP1" });
    expect(chamadas.map((c) => c.fn)).toEqual(["submeter_resposta_campanha"]);
    expect(chamadas[0].args.p_codigo).toBe("CAMP1");
  });

  it("sem campanha nem assinatura, o banco decide pela campanha vigente", async () => {
    await saveResposta(base);
    expect(chamadas.map((c) => c.fn)).toEqual(["submeter_resposta_publica"]);
  });

  for (const codigo of ["COLETA_SEM_CAMPANHA", "COLETA_BLOQUEADA", "QUOTA_ESGOTADA"]) {
    for (const via of [{ campanhaCodigo: "CAMP1" }, { exp: 1, sig: "b".repeat(64) }, {}] as const) {
      it(`${codigo} vira mensagem neutra (${Object.keys(via).join("+") || "publica"})`, async () => {
        respostaRpc = { error: { message: `${codigo}: detalhe interno` } };
        await expect(saveResposta({ ...base, ...via })).rejects.toThrow(
          MENSAGEM_COLETA_INDISPONIVEL,
        );
      });
    }
  }

  it("a mensagem ao trabalhador não revela assinatura nem quota", () => {
    expect(MENSAGEM_COLETA_INDISPONIVEL).not.toMatch(/assinatura|quota|plano|pagamento/i);
  });
});

describe("questionário", () => {
  const pagina = readFileSync("src/routes/q.$codigo.index.tsx", "utf8");
  const empresas = readFileSync("src/lib/empresas.ts", "utf8");

  it("para antes de começar quando o banco diz que a coleta não está liberada", () => {
    expect(empresas).toContain("d.coleta_disponivel === false");
    expect(pagina).toContain("empresa.coletaDisponivel === false");
    expect(pagina).toContain("<ColetaIndisponivel />");
  });
});
