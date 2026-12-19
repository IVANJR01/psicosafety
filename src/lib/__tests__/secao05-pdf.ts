/** Junta os blocos da seção 05 num formato [setor, perigo, fonte, agravos, medidas, p, s, nível]. */

export function visaoSecao05(
  tabelas: Array<{ head: string | string[]; body: string[][] }>,
): string[][] {
  const cab = (h: string | string[]) => (Array.isArray(h) ? h.join(" ") : h);
  const setores = tabelas.filter((t) => cab(t.head).includes("Processo, ambiente ou atividade"));
  const riscos = tabelas.filter((t) => cab(t.head).includes("Perigo e fonte"));
  const linhas: string[][] = [];
  let i = 0;
  for (const s of setores) {
    const [setor] = s.body[0] ?? [""];
    const risco = riscos[i++];
    for (const linha of risco?.body ?? []) {
      const [bruto, agravos, medidas, , p, sCol, nivel] = linha;
      const [perigo, ...fonte] = String(bruto).split("\n");
      linhas.push([setor, perigo, fonte.join("\n"), agravos, medidas, p, sCol, nivel]);
    }
  }
  for (; i < riscos.length; i++) {
    for (const linha of riscos[i].body) {
      const [bruto, agravos, medidas, , p, sCol, nivel] = linha;
      const [perigo, ...fonte] = String(bruto).split("\n");
      linhas.push([
        "Verificação sigilosa — Comportamentos ofensivos (empresa toda)",
        perigo,
        fonte.join("\n"),
        agravos,
        medidas,
        p,
        sCol,
        nivel,
      ]);
    }
  }
  return linhas;
}
