import { describe, expect, it } from "vitest";
import { ordemPtBr } from "@/lib/utils";
import { dimensaoTravada } from "@/lib/protecao-respostas";
import { NIVEL5_FILL, NIVEL5_TEXTO } from "@/lib/exports/aep-data";

/* Regressões da auditoria visual (dez/2026). */

const lum = ([r, g, b]: [number, number, number]) => {
  const f = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contraste = (a: [number, number, number], b: [number, number, number]) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

describe("ordem de listas em pt-BR", () => {
  it("números pela grandeza e acentos no lugar certo", () => {
    expect(["GES 10", "GES 2", "GES 1"].sort(ordemPtBr)).toEqual(["GES 1", "GES 2", "GES 10"]);
    expect(["Zeladoria", "Ética", "Expedição"].sort(ordemPtBr)).toEqual([
      "Ética",
      "Expedição",
      "Zeladoria",
    ]);
  });
});

describe("questionário: uso das versões em formato inesperado", () => {
  it("trava a edição em vez de quebrar a tela", () => {
    expect(dimensaoTravada({ versao_id: "v1" }, {} as never)).toBe(true);
    expect(dimensaoTravada({ versao_id: null }, { versoesComRespostas: undefined } as never)).toBe(
      true,
    );
    expect(
      dimensaoTravada(
        { versao_id: "v1" },
        { versoesComRespostas: [], temRespostaSemVersao: false },
      ),
    ).toBe(false);
  });
});

describe("PDF: texto dos níveis legível em tela e em preto e branco", () => {
  it("todo nível tem contraste de ao menos 4,5:1 sobre o próprio fundo (WCAG AA)", () => {
    for (const k of Object.keys(NIVEL5_FILL) as Array<keyof typeof NIVEL5_FILL>) {
      expect(contraste(NIVEL5_TEXTO[k], NIVEL5_FILL[k]), k).toBeGreaterThanOrEqual(4.5);
    }
  });
});
