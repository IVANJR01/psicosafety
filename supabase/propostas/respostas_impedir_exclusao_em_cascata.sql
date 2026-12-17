-- PROPOSTA — NÃO EXECUTADA. Leia o README desta pasta antes.
--
-- Hoje respostas.empresa_id usa ON DELETE CASCADE: excluir uma empresa apaga
-- todas as respostas dela. Com RESTRICT, o próprio banco recusa a exclusão.
-- Não altera nem remove nenhuma linha.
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

-- Desfazer (volta ao comportamento atual, que apaga as respostas junto):
-- alter table public.respostas drop constraint respostas_empresa_id_fkey;
-- alter table public.respostas add constraint respostas_empresa_id_fkey
--   foreign key (empresa_id) references public.empresas(id) on delete cascade;
