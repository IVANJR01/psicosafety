import { describe, expect, it } from "vitest";
import { mensagemSemGesCadastrado } from "../exports/aep-ges-mensagens";

describe("mensagemSemGesCadastrado", () => {
  it("lista os setores cadastrados sem GES", () => {
    const msg = mensagemSemGesCadastrado(["Setor Alfa", "Setor Beta", "Setor Gama"]);
    expect(msg).toBe(
      "3 setores cadastrados, nenhum com GES preenchido: Setor Alfa, Setor Beta, Setor Gama. Preencha o GES de cada setor em Admin → Setores antes de exportar.",
    );
  });

  it("usa o singular com um setor e ignora repetidos e vazios", () => {
    const msg = mensagemSemGesCadastrado(["Setor Alfa", " Setor Alfa ", ""]);
    expect(msg.startsWith("1 setor cadastrado, nenhum com GES preenchido: Setor Alfa.")).toBe(true);
  });

  it("corta a lista em 5 nomes", () => {
    const msg = mensagemSemGesCadastrado(["S1", "S2", "S3", "S4", "S5", "S6"]);
    expect(msg).toContain("6 setores cadastrados");
    expect(msg).toContain("S1, S2, S3, S4, S5…");
    expect(msg).not.toContain("S6");
  });

  it("sem nenhum setor, pede o cadastro de setores", () => {
    expect(mensagemSemGesCadastrado([])).toContain("Não há setores cadastrados para esta empresa");
  });
});
