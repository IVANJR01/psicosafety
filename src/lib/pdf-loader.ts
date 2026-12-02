// Carrega jsPDF + autotable só quando alguém exporta um PDF.
//
// Os quatro geradores de PDF importavam "jspdf" no topo do arquivo, e o
// empacotador juntou a biblioteca ao pacote principal do site (~1 MB). Com
// isso, toda página — inclusive a do questionário, que o trabalhador abre no
// celular — baixava o gerador de PDF sem nunca usá-lo.
export async function carregarJsPdf() {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  return { jsPDF, autoTable };
}
