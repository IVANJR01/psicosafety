import { describe, expect, it } from "vitest";
import { agruparPendencias, type PendenciaEmissao } from "@/lib/exports/aep-conteudo";

describe("pendências da AEP agrupadas por setor", () => {
  it("junta os campos do mesmo setor e conta as justificativas", () => {
    const p: PendenciaEmissao[] = [
      {
        tipo: "efetivo",
        detalhe: "Efetivo total: GES 01 — ADM",
        grupo: "GES 01 — ADM",
        item: "efetivo total",
      },
      {
        tipo: "efetivo",
        detalhe: "Efetivo total: GES 02 — OPE",
        grupo: "GES 02 — OPE",
        item: "efetivo total",
      },
      {
        tipo: "processo_expostos",
        detalhe: "Expostos: GES 01 — ADM",
        grupo: "GES 01 — ADM",
        item: "expostos",
      },
      { tipo: "justificativa", detalhe: "J: GES 02 — OPE — A", grupo: "GES 02 — OPE" },
      { tipo: "justificativa", detalhe: "J: GES 02 — OPE — B", grupo: "GES 02 — OPE" },
      { tipo: "assinatura", detalhe: "Cidade", grupo: "Empresa", item: "cidade/UF" },
    ];
    expect(agruparPendencias(p)).toEqual([
      { grupo: "GES 01 — ADM", resumo: "efetivo total, expostos" },
      { grupo: "GES 02 — OPE", resumo: "efetivo total, justificativa do P ajustado (2 perigos)" },
      { grupo: "Empresa", resumo: "cidade/UF" },
    ]);
  });

  it("sem grupo, cai em Outros com o texto original", () => {
    expect(agruparPendencias([{ tipo: "efetivo", detalhe: "X" }])).toEqual([
      { grupo: "Outros", resumo: "X" },
    ]);
  });
});
