import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { matrizQr, qrSvg, qrSvgDataUrl } from "@/lib/qr";

/* QR code do canal de denúncia gerado localmente (sem serviço externo). */

const LINK = "https://www.piscosafety.com/denuncia?c=FIC123";

describe("QR code local", () => {
  it("gera a matriz com os três padrões de localização nos cantos", () => {
    const { tamanho, escuro } = matrizQr(LINK);
    expect(tamanho).toBeGreaterThanOrEqual(21);
    expect((tamanho - 17) % 4).toBe(0); // versões válidas: 21, 25, 29…
    // Canto de cada padrão 7×7: borda escura, anel claro, miolo escuro.
    for (const [l, c] of [
      [0, 0],
      [0, tamanho - 7],
      [tamanho - 7, 0],
    ]) {
      expect(escuro(l, c)).toBe(true);
      expect(escuro(l + 1, c + 1)).toBe(false);
      expect(escuro(l + 3, c + 3)).toBe(true);
    }
  });

  it("SVG e data URL são locais (nenhum endereço externo)", () => {
    const svg = qrSvg(LINK);
    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 \d+ \d+"/);
    expect(svg).toContain('<path d="M');
    expect(qrSvgDataUrl(LINK)).toMatch(/^data:image\/svg\+xml;/);
  });

  it("o canal de denúncia não usa mais serviço externo de QR", () => {
    const tela = readFileSync("src/routes/admin.denuncias.tsx", "utf8");
    expect(tela).not.toMatch(/qrserver|chart\.googleapis|quickchart/);
    expect(tela).toContain("qrSvgDataUrl");
  });
});
