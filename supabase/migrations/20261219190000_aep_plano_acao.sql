-- =====================================================================
-- Plano de ação da AEP/PGR, por empresa, campanha, GES e perigo.
--
-- Guarda o que o responsável técnico preenche na aba Plano de Ação:
-- medidas propostas, responsável, prazo, acompanhamento, aferição e status.
-- Só linhas com R ≥ 9 entram na tela e nos PDFs; esta tabela não apaga
-- o que ficou de um risco rebaixado — só deixa de aparecer.
--
-- Não lê, não altera e não apaga respostas do questionário.
--
-- ANTES DE APLICAR EM PRODUÇÃO
-- 1. Anotar `select count(*) from public.respostas;`
-- 2. Anotar `select count(*) from public.aep_avaliacao_campo;`
-- 3. Aplicar esta migration no SQL Editor.
-- 4. Conferir que as duas contagens não mudaram.
-- 5. `select count(*) from public.aep_plano_acao;` — esperado: 0
-- =====================================================================

begin;

create table if not exists public.aep_plano_acao (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete restrict,
  campanha_id uuid references public.campanhas(id) on delete restrict,
  ges_chave text not null check (length(trim(ges_chave)) > 0),
  perigo text not null check (length(trim(perigo)) > 0),
  medidas text not null default '',
  responsavel text not null default '',
  prazo text not null default '',
  acompanhamento text not null default '',
  afericao text not null default '',
  status text not null default 'pendente'
    check (status in ('pendente', 'em_andamento', 'concluida')),
  atualizado_por uuid,
  atualizado_em timestamptz not null default now()
);

create unique index if not exists aep_plano_acao_unica
  on public.aep_plano_acao (
    empresa_id,
    coalesce(campanha_id, '00000000-0000-0000-0000-000000000000'::uuid),
    ges_chave,
    perigo
  );

create index if not exists aep_plano_acao_empresa
  on public.aep_plano_acao (empresa_id);

grant select, insert, update on public.aep_plano_acao to authenticated;
grant all on public.aep_plano_acao to service_role;

alter table public.aep_plano_acao enable row level security;

drop policy if exists "Tecnico le plano de acao" on public.aep_plano_acao;
create policy "Tecnico le plano de acao" on public.aep_plano_acao
  for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    or public.has_role(auth.uid(), 'tecnico'::public.app_role)
  );

drop policy if exists "Tecnico grava plano de acao" on public.aep_plano_acao;
create policy "Tecnico grava plano de acao" on public.aep_plano_acao
  for insert to authenticated
  with check (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    or public.has_role(auth.uid(), 'tecnico'::public.app_role)
  );

drop policy if exists "Tecnico atualiza plano de acao" on public.aep_plano_acao;
create policy "Tecnico atualiza plano de acao" on public.aep_plano_acao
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
