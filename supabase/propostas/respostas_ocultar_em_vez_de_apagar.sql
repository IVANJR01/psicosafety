-- PROPOSTA — NÃO EXECUTADA. Leia o README desta pasta antes.
--
-- Regra nº 1: nunca perder respostas.
--
-- 1. Troca "apagar resposta" por OCULTAR: a resposta continua em `respostas`,
--    sai dos cálculos e pode voltar. O estado fica em `respostas_ocultas` e
--    cada ação (ocultar / reexibir) vai para `respostas_ocultacao_audit`.
-- 2. Fecha os caminhos que ainda apagam respostas pelo banco:
--    - remove as policies de DELETE em `respostas` (admin e consultor);
--    - tira de todos a permissão de executar a função antiga
--      `excluir_resposta_excepcional_auditada`;
--    - um gatilho recusa qualquer DELETE em `respostas`.
--
-- Não altera nem remove nenhuma resposta. Testada em PostgreSQL 16 local com
-- dados fictícios.
begin;

-- ---------------------------------------------------------------- tabelas
create table if not exists public.respostas_ocultas (
  resposta_id uuid primary key references public.respostas(id) on delete restrict,
  motivo text not null check (length(trim(motivo)) >= 10),
  ocultada_por uuid not null,
  ocultada_em timestamptz not null default now()
);

create table if not exists public.respostas_ocultacao_audit (
  id uuid primary key default gen_random_uuid(),
  resposta_id uuid not null references public.respostas(id) on delete restrict,
  acao text not null check (acao in ('ocultar', 'reexibir')),
  motivo text not null,
  admin_user_id uuid not null,
  em timestamptz not null default now()
);

alter table public.respostas_ocultas enable row level security;
alter table public.respostas_ocultacao_audit enable row level security;

-- Só a lista de ids é lida pelo app (para tirar as ocultas dos cálculos).
-- Ninguém grava direto: só pelas funções abaixo.
drop policy if exists "Ler ids de respostas ocultas" on public.respostas_ocultas;
create policy "Ler ids de respostas ocultas" on public.respostas_ocultas
  for select to authenticated using (true);
drop policy if exists "Admin le auditoria de ocultacao" on public.respostas_ocultacao_audit;
create policy "Admin le auditoria de ocultacao" on public.respostas_ocultacao_audit
  for select to authenticated using (public.has_role(auth.uid(), 'admin'::app_role));

-- ---------------------------------------------------------------- ocultar
create or replace function public.ocultar_resposta_auditada(
  p_resposta_id uuid,
  p_motivo text,
  p_empresa_id uuid,
  p_admin_user_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_audit uuid;
begin
  if p_admin_user_id is null or not public.has_role(p_admin_user_id, 'admin'::app_role) then
    raise exception 'permissao_negada_admin' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 10 then
    raise exception 'motivo_invalido' using errcode = '22023';
  end if;
  select id, empresa_id, setor into r from public.respostas where id = p_resposta_id for update;
  if not found then
    raise exception 'resposta_nao_encontrada' using errcode = 'P0002';
  end if;
  if p_empresa_id is not null and r.empresa_id is distinct from p_empresa_id then
    raise exception 'empresa_divergente' using errcode = '42501';
  end if;
  if r.setor is not null and length(trim(r.setor)) > 0 then
    raise exception 'resposta_com_setor_proibe_exclusao' using errcode = '42501';
  end if;
  insert into public.respostas_ocultas (resposta_id, motivo, ocultada_por)
  values (p_resposta_id, trim(p_motivo), p_admin_user_id)
  on conflict (resposta_id) do nothing;
  insert into public.respostas_ocultacao_audit (resposta_id, acao, motivo, admin_user_id)
  values (p_resposta_id, 'ocultar', trim(p_motivo), p_admin_user_id)
  returning id into v_audit;
  return jsonb_build_object('ok', true, 'audit_id', v_audit, 'resposta_id', p_resposta_id);
end;
$$;

-- ---------------------------------------------------------------- reexibir
create or replace function public.reexibir_resposta_auditada(
  p_resposta_id uuid,
  p_motivo text,
  p_admin_user_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_audit uuid;
begin
  if p_admin_user_id is null or not public.has_role(p_admin_user_id, 'admin'::app_role) then
    raise exception 'permissao_negada_admin' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 10 then
    raise exception 'motivo_invalido' using errcode = '22023';
  end if;
  -- Remove só a MARCA de oculta; a resposta nunca é tocada.
  delete from public.respostas_ocultas where resposta_id = p_resposta_id;
  if not found then
    raise exception 'resposta_nao_estava_oculta' using errcode = 'P0002';
  end if;
  insert into public.respostas_ocultacao_audit (resposta_id, acao, motivo, admin_user_id)
  values (p_resposta_id, 'reexibir', trim(p_motivo), p_admin_user_id)
  returning id into v_audit;
  return jsonb_build_object('ok', true, 'audit_id', v_audit);
end;
$$;

-- O servidor (service_role) chama as funções depois de conferir o admin.
revoke all on function public.ocultar_resposta_auditada(uuid, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.reexibir_resposta_auditada(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.ocultar_resposta_auditada(uuid, text, uuid, uuid) to service_role;
grant execute on function public.reexibir_resposta_auditada(uuid, text, uuid) to service_role;

-- ------------------------------------------- fechar caminhos de exclusão
drop policy if exists "Admins delete respostas" on public.respostas;
drop policy if exists "Consultor delete respostas das suas empresas" on public.respostas;
revoke delete on public.respostas from anon, authenticated;

-- Função antiga de exclusão: ninguém mais executa (fica no banco, inerte).
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'excluir_resposta_excepcional_auditada'
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;

-- Gatilho: o banco recusa qualquer DELETE em respostas, inclusive em cascata
-- a partir de empresas. Para uma exclusão legal específica (ex.: pedido de
-- titular pela LGPD), o dono do banco desativa o gatilho de forma consciente,
-- exporta o CSV, apaga e reativa.
create or replace function public.respostas_nunca_apagar()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Respostas coletadas não podem ser apagadas. Use "ocultar".'
    using errcode = '42501';
end;
$$;

drop trigger if exists trg_respostas_nunca_apagar on public.respostas;
create trigger trg_respostas_nunca_apagar
  before delete on public.respostas
  for each row execute function public.respostas_nunca_apagar();

commit;

-- Desfazer (só se precisar; nenhuma resposta é afetada):
-- drop trigger trg_respostas_nunca_apagar on public.respostas;
-- drop function public.respostas_nunca_apagar();
-- drop function public.reexibir_resposta_auditada(uuid, text, uuid);
-- drop function public.ocultar_resposta_auditada(uuid, text, uuid, uuid);
-- (as tabelas respostas_ocultas e respostas_ocultacao_audit podem ficar.)
