-- =====================================================================
-- Ajustes de P em campo, gravados na avaliação já existente.
--
-- Acrescenta `ajustes_p` em public.aep_avaliacao_campo. Cada GES guarda um
-- objeto JSON por perigo:
-- { "<perigo>": { "p": 1-5?, "justificativa": "...", "medidas": "...", "exposicao": "..." } }.
-- `p` só entra quando o técnico altera a probabilidade do questionário.
-- Não cria tabela nova, não apaga linhas e não altera `respostas`.
-- As políticas RLS e os GRANT de admin/tecnico da tabela continuam valendo
-- para a coluna nova.
--
-- ANTES DE APLICAR EM PRODUÇÃO
-- 1. Anotar `select count(*) from public.respostas;`
-- 2. Anotar `select count(*) from public.aep_avaliacao_campo;`
-- 3. Aplicar esta migration no SQL Editor.
-- 4. Conferir que as duas contagens não mudaram.
-- 5. Conferir a coluna:
--    select ges_chave, ajustes_p from public.aep_avaliacao_campo;
--    Linhas já existentes devem mostrar `{}`.
-- =====================================================================

begin;

alter table public.aep_avaliacao_campo
  add column if not exists ajustes_p jsonb not null default '{}'::jsonb;

alter table public.aep_avaliacao_campo
  drop constraint if exists aep_avaliacao_campo_ajustes_p_object;

alter table public.aep_avaliacao_campo
  add constraint aep_avaliacao_campo_ajustes_p_object
  check (jsonb_typeof(ajustes_p) = 'object');

commit;
