import { describe, expect, it } from "vitest";
import { mrrCentavos, valorMensalCentavos } from "@/lib/receita";

describe("receita real dos clientes", () => {
  it("converte o preço do Stripe para mês", () => {
    expect(valorMensalCentavos(100, "month", 1)).toBe(100);
    expect(valorMensalCentavos(4990, "month", 1)).toBe(4990);
    expect(valorMensalCentavos(59880, "year", 1)).toBe(4990);
    expect(valorMensalCentavos(29940, "month", 6)).toBe(4990);
    expect(valorMensalCentavos(100, "month", null)).toBe(100);
  });

  it("MRR soma só assinaturas reais (live) e ignora preço desconhecido", () => {
    expect(
      mrrCentavos([
        { user_id: "a", modo: "live", mensalCentavos: 100 },
        { user_id: "b", modo: "live", mensalCentavos: 4990 },
        { user_id: "c", modo: "test", mensalCentavos: 9990 },
        { user_id: "d", modo: "live", mensalCentavos: null },
      ]),
    ).toBe(5090);
  });
});
