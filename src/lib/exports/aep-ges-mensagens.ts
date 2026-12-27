/**
 * Mensagem exibida quando a exportação da AEP não encontra nenhum setor com
 * GES preenchido. Distingue "nenhum setor cadastrado" de "setores cadastrados
 * sem código GES", que pedem ações diferentes no módulo Setores.
 */
export function mensagemSemGesCadastrado(setoresSemGes: string[]): string {
  const nomes = [...new Set(setoresSemGes.map((s) => s.trim()).filter(Boolean))];
  if (nomes.length === 0) {
    return "Não há setores cadastrados para esta empresa. Cadastre os setores e os Grupos de Exposição Similar (GES) em Admin → Setores antes de exportar.";
  }
  const lista = nomes.slice(0, 5).join(", ") + (nomes.length > 5 ? "…" : "");
  const qtd = nomes.length === 1 ? "1 setor cadastrado" : `${nomes.length} setores cadastrados`;
  return `${qtd}, nenhum com GES preenchido: ${lista}. Preencha o GES de cada setor em Admin → Setores antes de exportar.`;
}
