-- =====================================================================
-- Proteção de respostas: ON DELETE CASCADE → RESTRICT
-- (promovido de supabase/propostas/respostas_impedir_exclusao_em_cascata.sql)
--
-- Antes: excluir uma empresa apagava todas as respostas dela.
-- Depois: o banco recusa a exclusão da empresa enquanto houver respostas.
-- Não altera nem remove nenhuma linha de respostas.
-- =====================================================================
begin;

do $$
declare
  nome text;
begin
  for nome in
    select c.conname
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.conrelid = 'public.respostas'::regclass
       and c.confrelid = 'public.empresas'::regclass
       and c.contype = 'f'
       and cardinality(c.conkey) = 1
       and a.attname = 'empresa_id'
  loop
    execute format('alter table public.respostas drop constraint %I', nome);
  end loop;
end $$;

alter table public.respostas
  add constraint respostas_empresa_id_fkey
  foreign key (empresa_id) references public.empresas(id) on delete restrict;

commit;
