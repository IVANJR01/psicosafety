import { describe, expect, it } from "vitest";
import { buscarTodas } from "@/lib/paginacao";

describe("buscarTodas", () => {
  const base = Array.from({ length: 2503 }, (_, i) => i);
  const fonte = (de: number, ate: number) =>
    Promise.resolve({ data: base.slice(de, ate + 1), error: null });

  it("busca além do limite de 1.000 linhas", async () => {
    expect(await buscarTodas(fonte)).toEqual(base);
  });

  it("propaga o erro do banco", async () => {
    await expect(
      buscarTodas(() => Promise.resolve({ data: null, error: new Error("falhou") })),
    ).rejects.toThrow("falhou");
  });
});
