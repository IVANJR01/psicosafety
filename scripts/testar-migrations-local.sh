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
for m in \
  20261228120000_stripe_fase2_assinaturas.sql \
  20261228150000_central_planos.sql \
  20261229100000_entitlement_limites.sql; do
  echo "→ aplicando $m"
  psql_db -f "$RAIZ/supabase/migrations/$m"
done
# Aplicar de novo não pode falhar (idempotência).
psql_db -f "$RAIZ/supabase/migrations/20261229100000_entitlement_limites.sql"

psql_db -f "$RAIZ/supabase/tests/entitlement.test.sql"
