# Propostas de migration (não executadas)

Os arquivos desta pasta **não** rodam sozinhos: ficam fora de `supabase/migrations`
de propósito. Antes de executar qualquer um no SQL Editor do Supabase:

1. exporte em CSV `respostas`, `questionario_versoes`, `questionario_dimensoes`,
   `questionario_perguntas` e `questionario_opcoes`;
2. anote o total de `select count(*) from public.respostas;`;
3. execute e confira se o total continua igual.

## Passo a passo: proteger as respostas no banco

Aplica duas propostas: `respostas_impedir_exclusao_em_cascata.sql` (CASCADE →
RESTRICT) e `respostas_ocultar_em_vez_de_apagar.sql` (ocultar em vez de apagar,
sem DELETE em `respostas`). Nenhuma das duas apaga ou altera respostas.

1. **Backup.** No Supabase, abra *Table Editor → respostas* e use *Export → CSV*.
   Faça o mesmo em `empresas`. Guarde os arquivos fora do Supabase.
2. **Contagem antes.** Em *SQL Editor*, rode e anote o número:
   `select count(*) from public.respostas;`
3. **CASCADE → RESTRICT.** Abra `respostas_impedir_exclusao_em_cascata.sql`,
   cole o conteúdo inteiro no *SQL Editor* e clique em *Run*. Deve terminar sem erro.
4. **Ocultar em vez de apagar.** Faça o mesmo com
   `respostas_ocultar_em_vez_de_apagar.sql`.
5. **Contagem depois.** Rode de novo `select count(*) from public.respostas;`.
   O número tem de ser **igual** ao do passo 2.
6. **Conferir a trava.** Rode as duas consultas abaixo (só leem, não mudam nada):
   `select confdeltype from pg_constraint where conname = 'respostas_empresa_id_fkey';`
   → deve mostrar `r` (RESTRICT);
   `select count(*) from pg_trigger where tgname = 'trg_respostas_nunca_apagar';`
   → deve mostrar `1`.
7. **Conferir no app.** Em *Relatório → Corrigir setor*, o botão agora é
   **Ocultar (Admin)**. Uma resposta ocultada some dos cálculos e aparece no
   cartão **Respostas ocultas**, de onde volta com **Reexibir**.

Se algo der erro no passo 3 ou 4, nada é aplicado (cada arquivo roda numa
transação) e as respostas ficam como estavam.
