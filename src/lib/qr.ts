import qrcode from "qrcode-generator";

/**
 * QR code gerado no próprio navegador. Antes o canal de denúncia montava a
 * imagem em api.qrserver.com: o link da empresa ia para um terceiro e, sem
 * internet, o QR não aparecia.
 */
export type MatrizQr = { tamanho: number; escuro: (linha: number, coluna: number) => boolean };

export function matrizQr(texto: string): MatrizQr {
  const qr = qrcode(0, "M");
  qr.addData(texto, "Byte");
  qr.make();
  return { tamanho: qr.getModuleCount(), escuro: (l, c) => qr.isDark(l, c) };
}

/** Desenho SVG (um `path` só), com margem de `margem` módulos em branco. */
export function qrSvg(texto: string, margem = 4): string {
  const { tamanho, escuro } = matrizQr(texto);
  const total = tamanho + margem * 2;
  let d = "";
  for (let l = 0; l < tamanho; l++)
    for (let c = 0; c < tamanho; c++) if (escuro(l, c)) d += `M${c + margem} ${l + margem}h1v1h-1z`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">` +
    `<rect width="${total}" height="${total}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`
  );
}

export function qrSvgDataUrl(texto: string, margem = 4): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(texto, margem))}`;
}

/** PNG para download (desenhado em canvas, sem rede). */
export function qrPngDataUrl(texto: string, px = 720, margem = 4): string {
  const { tamanho, escuro } = matrizQr(texto);
  const total = tamanho + margem * 2;
  const celula = Math.max(1, Math.floor(px / total));
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = celula * total;
  const ctx = canvas.getContext("2d");
  if (!ctx) return qrSvgDataUrl(texto, margem);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  for (let l = 0; l < tamanho; l++)
    for (let c = 0; c < tamanho; c++)
      if (escuro(l, c)) ctx.fillRect((c + margem) * celula, (l + margem) * celula, celula, celula);
  return canvas.toDataURL("image/png");
}
