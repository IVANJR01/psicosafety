
-- Empresa cannot be hard-deleted from the application; records must be archived.
DROP POLICY IF EXISTS "Delete empresas" ON public.empresas;
DROP POLICY IF EXISTS "Admins manage empresas delete" ON public.empresas;
DROP POLICY IF EXISTS "Admins delete empresas" ON public.empresas;

-- No direct row deletion for evaluations. Keep exceptional removal behind an audited RPC only.
DROP POLICY IF EXISTS "Admins delete respostas" ON public.respostas;
DROP POLICY IF EXISTS "Consultor delete respostas das suas empresas" ON public.respostas;
DROP POLICY IF EXISTS "Delete respostas" ON public.respostas;

-- Campaigns are deactivated/closed instead of hard-deleted, preserving their response linkage.
DROP POLICY IF EXISTS "Delete campanhas" ON public.campanhas;
DROP POLICY IF EXISTS "Admins delete campanhas" ON public.campanhas;

-- Deleting a company must not cascade into its campaigns.
ALTER TABLE public.campanhas
  DROP CONSTRAINT IF EXISTS campanhas_empresa_id_fkey;

ALTER TABLE public.campanhas
  ADD CONSTRAINT campanhas_empresa_id_fkey
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE RESTRICT;

COMMENT ON TABLE public.empresas IS
'Cadastro de empresas do PsicoSafety. Exclusão física bloqueada por RLS; preservar vínculo de campanhas e respostas. Utilizar fluxo de arquivamento.';
COMMENT ON TABLE public.respostas IS
'Respostas de avaliação psicossocial. Exclusão direta por RLS bloqueada; manter registros históricos e usar somente fluxo excepcional auditado, quando habilitado.';
COMMENT ON TABLE public.campanhas IS
'Campanhas de avaliação. Preservar vínculo com empresa e respostas; encerrar/inativar em vez de excluir.';
