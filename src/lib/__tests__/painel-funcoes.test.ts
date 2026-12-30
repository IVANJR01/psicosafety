import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("painel: resultado por função", () => {
  const src = readFileSync("src/routes/admin.index.tsx", "utf8");
  const bloco = src.slice(src.indexOf("const porFuncao"), src.indexOf("// Histórico"));

  it("mostra cada função na própria linha, como os setores", () => {
    expect(bloco).toMatch(/ROTULO_DEMAIS_FUNCOES,[\s\S]*false,\s*\)/);
    const card = src.slice(src.indexOf('titulo="Resultado por função"'));
    expect(card.slice(0, 300)).toContain("ocultarNomesSigilo={false}");
    expect(card.slice(0, 300)).toContain("protegerAmostraPequena={false}");
  });
});
