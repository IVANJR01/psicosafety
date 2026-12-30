// Carrega jsPDF + autotable só quando alguém exporta um PDF.
//
// Os quatro geradores de PDF importavam "jspdf" no topo do arquivo, e o
// empacotador juntou a biblioteca ao pacote principal do site (~1 MB). Com
// isso, toda página — inclusive a do questionário, que o trabalhador abre no
// celular — baixava o gerador de PDF sem nunca usá-lo.
//
// Também é a porta única dos PDFs: na demonstração, a emissão é bloqueada aqui
// (vale para todos os geradores). Nos testes (sem navegador) não há sessão.
import { exigirPdfLiberado } from "@/lib/pdf-liberacao";

export async function carregarJsPdf() {
  if (typeof window !== "undefined") await exigirPdfLiberado();
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  return { jsPDF, autoTable };
}
