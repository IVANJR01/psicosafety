#!/usr/bin/env bash
# Testa as migrations de cobrança num Postgres LOCAL descartável.
# Nunca aponte isto para o Supabase: o script recusa qualquer host remoto.
#
# Uso: PGHOST=/caminho/do/socket PGPORT=54329 scripts/testar-migrations-local.sh
set -euo pipefail

case "${PGHOST:-}" in
  ""|/*|localhost|127.0.0.1) ;;
  *) echo "Recusado: PGHOST=$PGHOST não é local." >&2; exit 1 ;;
esac

DB="psicosafety_teste_$$"
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
psql_db() { psql -X -q -v ON_ERROR_STOP=1 -U "${PGUSER:-postgres}" -d "$DB" "$@"; }

createdb -U "${PGUSER:-postgres}" "$DB"
trap 'dropdb -U "${PGUSER:-postgres}" --if-exists "$DB"' EXIT

psql_db -f "$RAIZ/supabase/tests/estrutura-minima.sql"
# Prova do comportamento ATUAL de produção, antes das migrations (desfeito).
echo "→ testes antes-da-migration.test.sql"
psql_db -f "$RAIZ/supabase/tests/antes-da-migration.test.sql"
for m in \
  20261228120000_stripe_fase2_assinaturas.sql \
  20261228150000_central_planos.sql \
  20261229100000_entitlement_limites.sql \
  20261229120000_modelo_a_proprietario.sql \
  20261230140000_demonstracao.sql; do
  echo "→ aplicando $m"
  psql_db -f "$RAIZ/supabase/migrations/$m"
done
# Aplicar de novo não pode falhar (idempotência).
psql_db -f "$RAIZ/supabase/migrations/20261229100000_entitlement_limites.sql"
psql_db -f "$RAIZ/supabase/migrations/20261229120000_modelo_a_proprietario.sql"
psql_db -f "$RAIZ/supabase/migrations/20261230140000_demonstracao.sql"

for t in entitlement.test.sql catalogo-global.test.sql modelo-a.test.sql coleta.test.sql demonstracao.test.sql; do
  echo "→ testes $t"
  psql_db -f "$RAIZ/supabase/tests/$t"
done

# ---------------------------------------------------------------------------
# Concorrência: sessões paralelas de verdade, como `authenticated`.
# Cada sessão segura a transação 0,5 s depois do INSERT; sem a trava do
# gatilho, todas veriam a vaga livre ao mesmo tempo.
# ---------------------------------------------------------------------------
echo "→ testes de concorrência"
psql_db <<'SQL'
INSERT INTO public.profiles (email, user_id, account_type, status) VALUES
  ('q1@exemplo.test', '00000071-0000-0000-0000-000000000000', 'empresa_direta', 'active'),
  ('q2@exemplo.test', '00000072-0000-0000-0000-000000000000', 'empresa_direta', 'active');
INSERT INTO public.assinaturas (user_id, modo, stripe_customer_id, stripe_subscription_id, plan_id, status, current_period_start, current_period_end) VALUES
  ('00000071-0000-0000-0000-000000000000', 'test', 'cus_q1', 'sub_q1', '00000000-0000-0000-0000-00000000c001', 'active', now() - interval '1 day', now() + interval '29 days'),
  ('00000072-0000-0000-0000-000000000000', 'test', 'cus_q2', 'sub_q2', '00000000-0000-0000-0000-00000000c004', 'active', now() - interval '1 day', now() + interval '29 days');
-- Enterprise já com 24 empresas (gravadas pelo servidor).
INSERT INTO public.empresas (codigo, nome, owner_user_id)
  SELECT 'Q2-' || g, 'Enterprise ' || g, '00000072-0000-0000-0000-000000000000' FROM generate_series(1, 24) g;
UPDATE public.config_cobranca SET limites_ativos = true;
SQL

concorrer() { # $1 = usuário, $2 = quantas sessões, $3 = prefixo
  local pids=() ok=0 i
  for i in $(seq 1 "$2"); do
    psql -X -q -U "${PGUSER:-postgres}" -d "$DB" -c "SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '$1', false); INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('$3-$i', 'Paralela $i', '$1'); SELECT pg_sleep(0.5);" >/dev/null 2>&1 &
    pids+=($!)
  done
  for p in "${pids[@]}"; do if wait "$p"; then ok=$((ok + 1)); fi; done
  echo "$ok"
}

r1=$(concorrer 00000071-0000-0000-0000-000000000000 2 Q1)
r2=$(concorrer 00000072-0000-0000-0000-000000000000 5 Q2X)
t1=$(psql_db -tAc "SELECT count(*) FROM public.empresas WHERE owner_user_id = '00000071-0000-0000-0000-000000000000'")
t2=$(psql_db -tAc "SELECT count(*) FROM public.empresas WHERE owner_user_id = '00000072-0000-0000-0000-000000000000'")
echo "Starter: 2 simultâneos → $r1 sucesso(s); total $t1 (esperado 1/1)"
echo "Enterprise: 24 + 5 simultâneos → $r2 sucesso(s); total $t2 (esperado 1/25)"
if [ "$r1" != 1 ] || [ "$t1" != 1 ] || [ "$r2" != 1 ] || [ "$t2" != 25 ]; then
  echo "FALHOU: concorrência" >&2; exit 1
fi
echo "OK: concorrência"

# ---------------------------------------------------------------------------
# Concorrência da QUOTA DE RESPOSTAS: envios anônimos simultâneos, em duas
# campanhas da mesma conta Starter (100). Cada sessão segura a transação
# 0,5 s depois de gravar; sem a trava por conta, todas veriam vaga livre.
# ---------------------------------------------------------------------------
echo "→ testes de concorrência da quota de respostas"
psql_db <<'SQL'
INSERT INTO public.profiles (email, user_id, account_type, status) VALUES
  ('r1@exemplo.test', '00000081-0000-0000-0000-000000000000', 'empresa_direta', 'active'),
  ('r2@exemplo.test', '00000082-0000-0000-0000-000000000000', 'empresa_direta', 'active');
INSERT INTO public.assinaturas (user_id, modo, stripe_customer_id, stripe_subscription_id, plan_id, status, current_period_start, current_period_end) VALUES
  ('00000081-0000-0000-0000-000000000000', 'test', 'cus_r1', 'sub_r1', '00000000-0000-0000-0000-00000000c001', 'active', now() - interval '1 day', now() + interval '29 days'),
  ('00000082-0000-0000-0000-000000000000', 'test', 'cus_r2', 'sub_r2', '00000000-0000-0000-0000-00000000c001', 'active', now() - interval '1 day', now() + interval '29 days');
INSERT INTO public.empresas (id, codigo, nome, owner_user_id) VALUES
  ('e0810000-0000-0000-0000-000000000001', 'CONC-R1', 'Concorrência 1', '00000081-0000-0000-0000-000000000000'),
  ('e0820000-0000-0000-0000-000000000001', 'CONC-R2', 'Concorrência 2', '00000082-0000-0000-0000-000000000000');
INSERT INTO public.campanhas (empresa_id, nome, codigo, inicio) VALUES
  ('e0810000-0000-0000-0000-000000000001', 'R1 a', 'CONC-R1A', now() - interval '1 hour'),
  ('e0810000-0000-0000-0000-000000000001', 'R1 b', 'CONC-R1B', now() - interval '1 hour'),
  ('e0820000-0000-0000-0000-000000000001', 'R2 a', 'CONC-R2A', now() - interval '1 hour'),
  ('e0820000-0000-0000-0000-000000000001', 'R2 b', 'CONC-R2B', now() - interval '1 hour');
-- R1 com 99 respostas (1 vaga); R2 com 95 (5 vagas).
INSERT INTO public.respostas (empresa_id, codigo_empresa, nome_empresa, answers)
  SELECT 'e0810000-0000-0000-0000-000000000001', 'CONC-R1', 'x', '{}' FROM generate_series(1, 99);
INSERT INTO public.respostas (empresa_id, codigo_empresa, nome_empresa, answers)
  SELECT 'e0820000-0000-0000-0000-000000000001', 'CONC-R2', 'x', '{}' FROM generate_series(1, 95);
UPDATE public.config_cobranca SET limites_ativos = true;
SQL

responder() { # $1.. = códigos de campanha, um envio por código, todos juntos
  local pids=() ok=0 c
  for c in "$@"; do
    psql -X -q -U "${PGUSER:-postgres}" -d "$DB" -c "BEGIN; SET LOCAL ROLE anon; SELECT public.submeter_resposta_campanha('$c', NULL, NULL, '{}'); SELECT pg_sleep(0.5); COMMIT;" >/dev/null 2>&1 &
    pids+=($!)
  done
  for p in "${pids[@]}"; do if wait "$p"; then ok=$((ok + 1)); fi; done
  echo "$ok"
}
total_de() { psql_db -tAc "SELECT count(*) FROM public.respostas WHERE codigo_empresa = '$1'"; }

q1=$(responder CONC-R1A CONC-R1B)
q2=$(responder CONC-R2A CONC-R2B CONC-R2A CONC-R2B CONC-R2A CONC-R2B CONC-R2A CONC-R2B CONC-R2A CONC-R2B)
t1=$(total_de CONC-R1); t2=$(total_de CONC-R2)
echo "Quota 100, 99 usadas, 2 envios simultâneos (2 campanhas) → $q1 aceito(s); total $t1 (esperado 1/100)"
echo "Quota 100, 95 usadas, 10 envios simultâneos (2 campanhas) → $q2 aceito(s); total $t2 (esperado 5/100)"
if [ "$q1" != 1 ] || [ "$t1" != 100 ] || [ "$q2" != 5 ] || [ "$t2" != 100 ]; then
  echo "FALHOU: concorrência da quota de respostas" >&2; exit 1
fi
echo "OK: concorrência da quota de respostas"


# Demonstração automática no cadastro (aplicada por último: os testes acima
# criam perfis que devem nascer sem demonstração).
echo "→ aplicando 20261230180000_demonstracao_automatica.sql"
psql_db -f "$RAIZ/supabase/migrations/20261230180000_demonstracao_automatica.sql"
psql_db -f "$RAIZ/supabase/migrations/20261230180000_demonstracao_automatica.sql"
echo "→ testes demonstracao-automatica.test.sql"
psql_db -f "$RAIZ/supabase/tests/demonstracao-automatica.test.sql"
