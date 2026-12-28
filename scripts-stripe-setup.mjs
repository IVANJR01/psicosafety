/**
 * FASE 2 — cria no Stripe TEST MODE os Products e Prices dos 6 planos do
 * PsicoSafety e imprime o SQL que liga cada plano ao seu Price.
 *
 * Uso (na sua máquina, com a chave de TESTE só no ambiente — nunca no código):
 *   STRIPE_SECRET_KEY=sk_test_... node scripts-stripe-setup.mjs
 *
 * Segurança:
 *   - recusa qualquer chave que não seja de teste (sk_test_ / rk_test_);
 *   - idempotente: procura o Product pelo plan_id e o Price pelo lookup_key,
 *     então rodar de novo reaproveita o que existe em vez de duplicar;
 *   - não grava no banco: só imprime o INSERT para revisão e aplicação manual.
 *
 * Os planos abaixo são os 6 existentes na tabela public.plans (conferidos em
 * 28/12/2026). Valores mensais em BRL exatamente como estão no banco — este
 * script NÃO altera preços. Se o banco mudar, atualize esta lista.
 */
import Stripe from "stripe";

const PLANOS = [
  { id: "31259437-2035-4b12-aa88-ee123d43970b", nome: "Consultor Starter", reais: 297 },
  { id: "5f06e082-de23-4136-855f-d826e8530748", nome: "Consultor Pro", reais: 697 },
  { id: "12800bbc-95fe-447a-9867-ca7da86e4d03", nome: "Consultor Enterprise", reais: 1997 },
  { id: "1dbc43e6-7ced-4248-8f26-013faec390d4", nome: "Empresa Essencial", reais: 197 },
  { id: "e0bd7b13-03bb-4f5f-800b-b01949871cb7", nome: "Empresa Profissional", reais: 397 },
  { id: "fc0366d1-b8c4-44ed-83db-aca5d5836b01", nome: "Empresa Corporativo", reais: 897 },
];

const chave = process.env.STRIPE_SECRET_KEY?.trim();
if (!chave) {
  console.error("Defina STRIPE_SECRET_KEY (chave de TESTE) no ambiente.");
  process.exit(1);
}
if (!/^(sk|rk)_test_/.test(chave)) {
  console.error("Recusado: esta fase só permite chave de TESTE (sk_test_ / rk_test_).");
  process.exit(1);
}

const stripe = new Stripe(chave);

async function produtoDoPlano(plano) {
  const busca = await stripe.products.search({
    query: `metadata['plan_id']:'${plano.id}' AND active:'true'`,
  });
  if (busca.data[0]) return busca.data[0];
  return stripe.products.create(
    {
      name: `PsicoSafety - ${plano.nome}`,
      metadata: { plan_id: plano.id, app: "psicosafety" },
    },
    { idempotencyKey: `psicosafety-produto-${plano.id}` },
  );
}

async function precoDoPlano(plano, produto) {
  const lookup = `psicosafety_${plano.id}_mensal_brl_${plano.reais * 100}`;
  const existentes = await stripe.prices.list({ lookup_keys: [lookup], active: true, limit: 1 });
  if (existentes.data[0]) return existentes.data[0];
  return stripe.prices.create({
    product: produto.id,
    currency: "brl",
    unit_amount: plano.reais * 100,
    recurring: { interval: "month", interval_count: 1 },
    lookup_key: lookup,
    metadata: { plan_id: plano.id, app: "psicosafety" },
  });
}

const linhas = [];
for (const plano of PLANOS) {
  const produto = await produtoDoPlano(plano);
  const preco = await precoDoPlano(plano, produto);
  if (preco.livemode) throw new Error("Preço em modo live — abortado.");
  console.log(`${plano.nome.padEnd(22)} ${produto.id}  ${preco.id}  R$ ${plano.reais}/mês`);
  linhas.push(
    `  ('${plano.id}', 'test', '${produto.id}', '${preco.id}', 'brl', ${plano.reais * 100}, 'month', 1)`,
  );
}

console.log("\n-- Revise e aplique no banco (depois da migration 20261228120000):");
console.log(
  "INSERT INTO public.plan_stripe_prices\n" +
    "  (plan_id, modo, stripe_product_id, stripe_price_id, moeda, valor_centavos, intervalo, intervalo_qtd)\nVALUES\n" +
    linhas.join(",\n") +
    "\nON CONFLICT (stripe_price_id) DO NOTHING;",
);
