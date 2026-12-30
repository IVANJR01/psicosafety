// Receita real dos clientes (valores do Stripe), sem acesso a banco.

/** Valor de um preço do Stripe convertido para mês (centavos, arredondado). */
export function valorMensalCentavos(
  valorCentavos: number,
  intervalo: string,
  intervaloQtd: number | null | undefined,
): number {
  const qtd = intervaloQtd && intervaloQtd > 0 ? intervaloQtd : 1;
  const meses =
    intervalo === "year"
      ? 12 * qtd
      : intervalo === "week"
        ? (7 * qtd) / 30
        : intervalo === "day"
          ? qtd / 30
          : qtd;
  return Math.round(Number(valorCentavos) / meses);
}

export type ReceitaCliente = { user_id: string; modo: string; mensalCentavos: number | null };

/** Soma a receita mensal real (só assinaturas em modo live). */
export function mrrCentavos(receitas: ReceitaCliente[]): number {
  return receitas.filter((r) => r.modo === "live").reduce((s, r) => s + (r.mensalCentavos ?? 0), 0);
}
