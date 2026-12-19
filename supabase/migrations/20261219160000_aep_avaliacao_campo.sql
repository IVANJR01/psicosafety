-- =====================================================================
-- Avaliação de campo da AEP, por empresa, campanha e GES.
--
-- Guarda o que o responsável técnico observa em campo e que o questionário
-- não mede: processo/ambiente/atividade, efetivo exposto, medidas existentes,
-- exposição e, quando o setor tem menos de 3 respostas, os perigos avaliados
-- em campo (perigo do Guia MTE, fonte, P e S).
--
-- Não lê, não altera e não apaga respostas do questionário.
--
-- ANTES DE APLICAR EM PRODUÇÃO
-- 1. Exportar `respostas` e anotar `select count(*) from public.respostas;`
-- 2. Aplicar esta migration (`supabase db push` ou SQL Editor).
-- 3. Conferir que a contagem de respostas não mudou.
-- 4. Conferir a tabela:
--    select count(*) from public.aep_avaliacao_campo;  -- esperado: 0
-- =====================================================================

begin;

create table if not exists public.aep_avaliacao_campo (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete restrict,
  campanha_id uuid references public.campanhas(id) on delete restrict,
  ges_chave text not null check (length(trim(ges_chave)) > 0),
  processo text not null default '',
  expostos integer check (expostos is null or expostos >= 0),
  medidas text not null default '',
  exposicao text not null default '',
  perigos jsonb not null default '[]'::jsonb,
  atualizado_por uuid,
  atualizado_em timestamptz not null default now(),
  constraint aep_avaliacao_campo_perigos_array check (jsonb_typeof(perigos) = 'array')
);

create unique index if not exists aep_avaliacao_campo_unica
  on public.aep_avaliacao_campo (
    empresa_id,
    coalesce(campanha_id, '00000000-0000-0000-0000-000000000000'::uuid),
    ges_chave
  );

create index if not exists aep_avaliacao_campo_empresa
  on public.aep_avaliacao_campo (empresa_id);

grant select, insert, update on public.aep_avaliacao_campo to authenticated;
grant all on public.aep_avaliacao_campo to service_role;

alter table public.aep_avaliacao_campo enable row level security;

drop policy if exists "Tecnico le avaliacao de campo" on public.aep_avaliacao_campo;
create policy "Tecnico le avaliacao de campo" on public.aep_avaliacao_campo
  for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    or public.has_role(auth.uid(), 'tecnico'::public.app_role)
  );

drop policy if exists "Tecnico grava avaliacao de campo" on public.aep_avaliacao_campo;
create policy "Tecnico grava avaliacao de campo" on public.aep_avaliacao_campo
  for insert to authenticated
  with check (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    or public.has_role(auth.uid(), 'tecnico'::public.app_role)
  );

drop policy if exists "Tecnico atualiza avaliacao de campo" on public.aep_avaliacao_campo;
create policy "Tecnico atualiza avaliacao de campo" on public.aep_avaliacao_campo
  for update to authenticated
  using (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    or public.has_role(auth.uid(), 'tecnico'::public.app_role)
  )
  with check (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    or public.has_role(auth.uid(), 'tecnico'::public.app_role)
  );

commit;
