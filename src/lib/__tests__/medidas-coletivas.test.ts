import { describe, expect, it } from "vitest";
import {
  NOTA_MEDIDAS_COLETIVAS,
  RECOMENDACOES,
  getRecomendacoesPorFaixa,
} from "@/lib/recomendacoes";

// Os indicadores do questionário são coletivos e anônimos. Nenhuma medida
// gerada a partir deles pode encaminhar pessoas a atendimento clínico nem
// pressupor que se sabe quem respondeu.
const todas = RECOMENDACOES.flatMap((r) =>
  Object.entries(r.acoes).flatMap(([faixa, acoes]) =>
    acoes.map((a) => ({ dim: r.dimId, faixa, ...a, texto: `${a.titulo} — ${a.detalhe}` })),
  ),
);

const PROIBIDO: RegExp[] = [
  /individualizad/i,
  /casos com sinais/i,
  /encaminhar ao (médico|SESMT|PCMSO)/i,
  /encaminhamento (à|ao) (SST|SESMT|RH)/i,
  /avaliação clínica/i,
  /triagem/i,
  /\bCAT\b/,
  /casos relatados/i,
];

describe("medidas do plano a partir de indicadores coletivos anônimos", () => {
  it("o banco de medidas não está vazio", () => {
    expect(todas.length).toBeGreaterThan(20);
  });

  it("nenhuma medida gera encaminhamento clínico individual automático", () => {
    for (const a of todas)
      for (const re of PROIBIDO)
        expect(a.texto, `${a.dim}/${a.faixa}: ${a.titulo}`).not.toMatch(re);
  });

  it("nenhum título de medida é um encaminhamento", () => {
    for (const a of todas) expect(a.titulo, `${a.dim}/${a.faixa}`).not.toMatch(/encaminhamento/i);
  });

  it("toda menção a PCMSO/SESMT/médico segue o fluxo regular, sem vínculo com o questionário", () => {
    const comSaude = todas.filter((a) => /PCMSO|SESMT|médico/i.test(a.texto));
    expect(comSaude.length).toBeGreaterThan(0);
    for (const a of comSaude) {
      expect(a.detalhe, `${a.dim}/${a.faixa}`).toMatch(/fluxo regular/);
      expect(a.detalhe, `${a.dim}/${a.faixa}`).toMatch(/sem vinculação automática/);
    }
  });

  it("Interface INTOLERÁVEL: validação organizacional em campo, sem expor respostas", () => {
    const acoes = getRecomendacoesPorFaixa("interface", "INTOLERÁVEL");
    const titulos = acoes.map((a) => a.titulo);
    expect(titulos).toContain("Validação imediata das condições de trabalho");
    expect(titulos).toContain("Canal confidencial de acolhimento");
    expect(titulos.join(" ")).not.toMatch(/SST\/RH/);
    const validacao = acoes.find((a) => a.titulo.startsWith("Validação imediata"))!;
    expect(validacao.detalhe).toMatch(/sem identificação ou exposição de respostas individuais/);
    expect(validacao.detalhe).toMatch(/registrados no PGR/);
  });

  it("Comportamentos ofensivos: apuração de denúncias, não de respondentes", () => {
    const acoes = getRecomendacoesPorFaixa("ofensivos", "INTOLERÁVEL");
    const apuracao = acoes.find((a) => a.titulo === "Investigação imediata")!;
    expect(apuracao.detalhe).toMatch(/denúncias recebidas pelos canais/);
    expect(apuracao.detalhe).toMatch(/sem tentar identificar quem respondeu/);
  });

  it("Interface INTOLERÁVEL: validação e canal são as duas primeiras medidas (as que o plano do PDF imprime)", () => {
    const titulos = getRecomendacoesPorFaixa("interface", "INTOLERÁVEL").map((a) => a.titulo);
    expect(titulos.slice(0, 2)).toEqual([
      "Validação imediata das condições de trabalho",
      "Canal confidencial de acolhimento",
    ]);
  });

  it("a nota impressa sob o plano protege o anonimato e afasta o vínculo clínico", () => {
    expect(NOTA_MEDIDAS_COLETIVAS).toMatch(
      /sem identificação ou exposição de respostas individuais/,
    );
    expect(NOTA_MEDIDAS_COLETIVAS).toMatch(/fluxo regular/);
    expect(NOTA_MEDIDAS_COLETIVAS).toMatch(/sem vinculação automática/);
    for (const re of PROIBIDO) expect(NOTA_MEDIDAS_COLETIVAS).not.toMatch(re);
  });
});
