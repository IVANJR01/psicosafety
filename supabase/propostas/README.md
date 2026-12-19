# Propostas de migration

As propostas de **proteção de respostas** foram promovidas a migrations oficiais em dezembro/2026:

| Proposta (histórico) | Migration aplicada |
| -------------------- | ------------------ |
| `respostas_impedir_exclusao_em_cascata.sql` | `supabase/migrations/20261219130000_respostas_impedir_exclusao_em_cascata.sql` |
| `respostas_ocultar_em_vez_de_apagar.sql` | `supabase/migrations/20261219130100_respostas_ocultar_em_vez_de_apagar.sql` |

Os arquivos desta pasta permanecem como referência. **Não execute de novo** as
propostas já promovidas — use `supabase db push` (ou o painel) para aplicar as
migrations versionadas.

## Antes de aplicar no projeto Supabase de produção

1. Exporte em CSV `respostas`, `empresas` e (se existirem) tabelas de questionário.
2. Anote: `select count(*) from public.respostas;`
3. Aplique as migrations (`supabase db push` ou rode os arquivos em ordem no SQL Editor).
4. Confira se a contagem de respostas **não mudou**.
5. Verifique as travas:
   ```sql
   select confdeltype from pg_constraint where conname = 'respostas_empresa_id_fkey';
   -- esperado: r (RESTRICT)

   select count(*) from pg_trigger where tgname = 'trg_respostas_nunca_apagar';
   -- esperado: 1
   ```
6. No app: *Corrigir setor* → **Ocultar (Admin)**; respostas ocultas saem dos cálculos e voltam com **Reexibir**.

## Outras propostas ainda não promovidas

- `questionario_enxuto_20_itens.sql`
- `questionario_uma_versao_vigente.sql`

Trate-as como mudança de produto: revise com o responsável técnico antes de promover a migration.
