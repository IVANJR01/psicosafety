import { describe, expect, it } from "vitest";
import {
  MENSAGEM_PDF_DEMONSTRACAO,
  PdfBloqueadoNaDemonstracao,
  pdfBloqueadoPeloEntitlement,
} from "@/lib/pdf-liberacao";

describe("PDF bloqueado na demonstração", () => {
  it("bloqueia quando o entitlement é de demonstração", () => {
    expect(pdfBloqueadoPeloEntitlement({ situacao: "ativa", demonstracao: true })).toBe(true);
  });
  it("libera assinatura paga, admin e leitura vazia", () => {
    expect(pdfBloqueadoPeloEntitlement({ situacao: "ativa", demonstracao: false })).toBe(false);
    expect(pdfBloqueadoPeloEntitlement({ situacao: "admin" })).toBe(false);
    expect(pdfBloqueadoPeloEntitlement(null)).toBe(false);
  });
  it("o erro traz a mensagem para o cliente", () => {
    const e = new PdfBloqueadoNaDemonstracao();
    expect(e).toBeInstanceOf(Error);
    expect(e.message).toBe(MENSAGEM_PDF_DEMONSTRACAO);
  });
});
