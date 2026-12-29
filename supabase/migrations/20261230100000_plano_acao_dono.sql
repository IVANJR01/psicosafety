-- =====================================================================
-- Plano de ação da AEP (aep_plano_acao): o dono da empresa passa a ler e
-- gravar o plano das próprias empresas, como já faz em plano_acao_medidas
-- (Modelo A). Antes só admin e técnico interno tinham acesso, e o cliente
-- não conseguia preencher responsável, prazo e status.
--
-- Não lê, não altera e não apaga respostas. Não apaga linhas do plano.
-- Escrita do dono fica sujeita à assinatura em dia (trg_conta_operante).
--
-- ANTES DE APLICAR: anotar `select count(*) from public.respostas;` e
-- `select count(*) from public.aep_plano_acao;` — devem ficar iguais depois.
-- =====================================================================

begin;

drop policy if exists "Tecnico le plano de acao" on public.aep_plano_acao;
drop policy if exists "Tecnico grava plano de acao" on public.aep_plano_acao;
drop policy if exists "Tecnico atualiza plano de acao" on public.aep_plano_acao;

drop policy if exists "aep_plano_acao: ler" on public.aep_plano_acao;
create policy "aep_plano_acao: ler" on public.aep_plano_acao
  for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    or public.has_role(auth.uid(), 'tecnico'::public.app_role)
    or public.e_dono_da_empresa(empresa_id)
  );

drop policy if exists "aep_plano_acao: criar" on public.aep_plano_acao;
create policy "aep_plano_acao: criar" on public.aep_plano_acao
  for insert to authenticated
  with check (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    or public.has_role(auth.uid(), 'tecnico'::public.app_role)
    or public.e_dono_da_empresa(empresa_id)
  );

drop policy if exists "aep_plano_acao: alterar" on public.aep_plano_acao;
create policy "aep_plano_acao: alterar" on public.aep_plano_acao
  for update to authenticated
  using (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    or public.has_role(auth.uid(), 'tecnico'::public.app_role)
    or public.e_dono_da_empresa(empresa_id)
  )
  with check (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    or public.has_role(auth.uid(), 'tecnico'::public.app_role)
    or public.e_dono_da_empresa(empresa_id)
  );

-- Sem DELETE para ninguém (o grant já não dá delete a authenticated).

drop trigger if exists trg_conta_operante on public.aep_plano_acao;
create trigger trg_conta_operante before insert or update on public.aep_plano_acao
  for each row execute function public.trg_conta_operante();

commit;
