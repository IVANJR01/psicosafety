-- MODELO A — CONTA CLIENTE COMO PROPRIETÁRIA DAS PRÓPRIAS EMPRESAS.
--
-- Depende de 20261229100000_entitlement_limites.sql (versão com a regra de
-- assinatura obrigatória e _gravacao_isenta). Se ela não estiver aplicada,
-- esta migration para sem alterar nada.
--
-- Cadeia: conta (consultor ou empresa_direta) → empresas.owner_user_id →
-- campanhas/estrutura.empresa_id → respostas.empresa_id → entitlement.
--
-- O que esta migration FAZ:
--   * e_dono_da_empresa(empresa_id): o usuário logado é dono da empresa
--     (ativa)? Sempre auth.uid(); nunca recebe outro usuário.
--   * e_cliente_operacional(): a conta é consultor ou empresa_direta
--     (profiles.account_type, que o usuário não consegue alterar).
--   * Permissões (RLS) de 12 tabelas passam de "papel consultor E dono" para
--     "dono", valendo igual para consultor e empresa_direta. Admin e técnico
--     ficam como estão. Nenhuma política de exclusão nova para empresas e
--     campanhas.
--   * Trava comercial nas tabelas de estrutura: sem assinatura em dia
--     (sem assinatura, cancelada ou bloqueada) a conta fica somente leitura.
--     Leitura e exportação continuam.
--   * Integridade: campanha, setor, função, medida, GES e avaliação só se
--     ligam a registros da MESMA empresa; a empresa de um registro não muda.
--   * As três funções que exigiam o papel consultor passam a exigir ser dono
--     (ou admin) e assinatura em dia.
--   * arquivar_empresa(id): o dono (ou admin) arquiva; não exclui nada.
--
-- O que NÃO FAZ: não altera perfis, papéis, planos, assinaturas, empresas,
-- campanhas ou respostas existentes; não mexe nas contas antigas; não muda a
-- inserção de respostas (continua só pelas funções do servidor).

-- ---------------------------------------------------------------------------
-- Pré-condição: a trava comercial do entitlement precisa existir.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regprocedure('public._gravacao_isenta()') IS NULL
     OR to_regprocedure('public._entitlement_calcular(uuid)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_empresas_limite_do_plano')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_campanhas_limite_do_plano') THEN
    RAISE EXCEPTION 'PRE_CONDICAO: aplique antes 20261229100000_entitlement_limites.sql (trava de assinatura).';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Funções centrais de permissão
-- ---------------------------------------------------------------------------
-- SECURITY DEFINER: lê empresas sem passar pela RLS (sem recursão quando é
-- usada nas políticas das outras tabelas). Empresa inexistente, arquivada,
-- de outro dono ou usuário anônimo: false. Admin/técnico: false (tratados à
-- parte nas políticas).
CREATE OR REPLACE FUNCTION public.e_dono_da_empresa(_empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.empresas e
    WHERE e.id = _empresa_id
      AND e.owner_user_id = auth.uid()
      AND e.archived_at IS NULL
  )
$$;

REVOKE ALL ON FUNCTION public.e_dono_da_empresa(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.e_dono_da_empresa(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.e_cliente_operacional()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = auth.uid()
      AND p.account_type IN ('consultor'::public.account_type, 'empresa_direta'::public.account_type)
  )
$$;

REVOKE ALL ON FUNCTION public.e_cliente_operacional() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.e_cliente_operacional() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Trava comercial: sem assinatura em dia, a conta dona fica somente leitura.
-- Admin e servidor (sem auth.uid) não passam por ela; empresa sem dono só o
-- admin altera (RLS).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._exigir_conta_operante(_empresa_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _dono uuid;
BEGIN
  IF _empresa_id IS NULL OR public._gravacao_isenta() THEN
    RETURN;
  END IF;
  SELECT owner_user_id INTO _dono FROM public.empresas WHERE id = _empresa_id;
  IF _dono IS NULL THEN
    RETURN;
  END IF;
  IF public._entitlement_calcular(_dono)->>'situacao' NOT IN ('ativa', 'tolerancia', 'admin') THEN
    RAISE EXCEPTION 'ASSINATURA_NAO_ATIVA: sem assinatura em dia a conta fica somente leitura.'
      USING ERRCODE = 'P0001';
  END IF;
END $$;

REVOKE ALL ON FUNCTION public._exigir_conta_operante(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_conta_operante()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public._exigir_conta_operante(OLD.empresa_id);
    RETURN OLD;
  END IF;
  PERFORM public._exigir_conta_operante(NEW.empresa_id);
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.trg_conta_operante() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  _t text;
BEGIN
  FOREACH _t IN ARRAY ARRAY['campaign_sectors', 'empresa_setores', 'empresa_funcoes',
    'control_measures', 'ges_efetivos', 'avaliacoes_ocupacionais', 'plano_acao_medidas'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_conta_operante ON public.%I', _t);
    EXECUTE format('CREATE TRIGGER trg_conta_operante BEFORE INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.trg_conta_operante()', _t);
  END LOOP;
END $$;

-- Denúncias: a inserção é pública (canal de denúncia); só o tratamento pelo
-- dono fica sujeito à assinatura.
DROP TRIGGER IF EXISTS trg_conta_operante ON public.denuncias;
CREATE TRIGGER trg_conta_operante BEFORE UPDATE ON public.denuncias
  FOR EACH ROW EXECUTE FUNCTION public.trg_conta_operante();

-- ---------------------------------------------------------------------------
-- Integridade: vínculos só dentro da mesma empresa (vale para todos,
-- inclusive admin). A empresa de um registro não muda depois de criado.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_vinculos_mesma_empresa()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _ok boolean := true;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.empresa_id IS DISTINCT FROM OLD.empresa_id THEN
    RAISE EXCEPTION 'VINCULO_CRUZADO: a empresa de um registro não pode ser trocada.'
      USING ERRCODE = 'P0001';
  END IF;

  CASE TG_TABLE_NAME
    WHEN 'campanhas' THEN
      _ok := NEW.parent_campaign_id IS NULL OR EXISTS (
        SELECT 1 FROM public.campanhas WHERE id = NEW.parent_campaign_id AND empresa_id = NEW.empresa_id);
    WHEN 'campaign_sectors' THEN
      _ok := EXISTS (SELECT 1 FROM public.campanhas WHERE id = NEW.campaign_id AND empresa_id = NEW.empresa_id)
        AND EXISTS (SELECT 1 FROM public.empresa_setores WHERE id = NEW.setor_id AND empresa_id = NEW.empresa_id);
    WHEN 'empresa_setores' THEN
      _ok := NEW.merged_into_sector_id IS NULL OR EXISTS (
        SELECT 1 FROM public.empresa_setores WHERE id = NEW.merged_into_sector_id AND empresa_id = NEW.empresa_id);
    WHEN 'empresa_funcoes', 'ges_efetivos' THEN
      _ok := NEW.setor_id IS NULL OR EXISTS (
        SELECT 1 FROM public.empresa_setores WHERE id = NEW.setor_id AND empresa_id = NEW.empresa_id);
    WHEN 'control_measures' THEN
      _ok := (NEW.campanha_id IS NULL OR EXISTS (
                SELECT 1 FROM public.campanhas WHERE id = NEW.campanha_id AND empresa_id = NEW.empresa_id))
         AND (NEW.setor_id IS NULL OR EXISTS (
                SELECT 1 FROM public.empresa_setores WHERE id = NEW.setor_id AND empresa_id = NEW.empresa_id))
         AND (NEW.funcao_id IS NULL OR EXISTS (
                SELECT 1 FROM public.empresa_funcoes WHERE id = NEW.funcao_id AND empresa_id = NEW.empresa_id));
    WHEN 'avaliacoes_ocupacionais' THEN
      _ok := NEW.campanha_id IS NULL OR EXISTS (
        SELECT 1 FROM public.campanhas WHERE id = NEW.campanha_id AND empresa_id = NEW.empresa_id);
    ELSE
      _ok := true;
  END CASE;

  IF NOT _ok THEN
    RAISE EXCEPTION 'VINCULO_CRUZADO: o registro aponta para dados de outra empresa.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.trg_vinculos_mesma_empresa() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  _t text;
BEGIN
  FOREACH _t IN ARRAY ARRAY['campanhas', 'campaign_sectors', 'empresa_setores', 'empresa_funcoes',
    'control_measures', 'ges_efetivos', 'avaliacoes_ocupacionais'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_vinculos_mesma_empresa ON public.%I', _t);
    EXECUTE format('CREATE TRIGGER trg_vinculos_mesma_empresa BEFORE INSERT OR UPDATE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.trg_vinculos_mesma_empresa()', _t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Permissões (RLS)
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- empresas: dono direto (owner_user_id), sem função auxiliar (evita recursão)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Auth reads empresas scoped" ON public.empresas;
DROP POLICY IF EXISTS "Insert empresas" ON public.empresas;
DROP POLICY IF EXISTS "Update empresas" ON public.empresas;
DROP POLICY IF EXISTS "Empresas: ler" ON public.empresas;
CREATE POLICY "Empresas: ler" ON public.empresas FOR SELECT TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR owner_user_id = auth.uid()
      OR (public.has_role(auth.uid(), 'empresa'::public.app_role) AND id = public.current_user_empresa_id())
  );
DROP POLICY IF EXISTS "Empresas: criar" ON public.empresas;
CREATE POLICY "Empresas: criar" ON public.empresas FOR INSERT TO authenticated
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR (owner_user_id = auth.uid() AND public.e_cliente_operacional())
  );
DROP POLICY IF EXISTS "Empresas: alterar" ON public.empresas;
CREATE POLICY "Empresas: alterar" ON public.empresas FOR UPDATE TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR owner_user_id = auth.uid()
  )
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR owner_user_id = auth.uid()
  );
-- Sem política de DELETE: cliente não exclui empresa (Regra nº 1).
-- A política restritiva "Only active empresas visible" continua como está.

-- ---------------------------------------------------------------------------
-- campanhas
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Auth reads campanhas scoped" ON public.campanhas;
DROP POLICY IF EXISTS "Insert campanhas" ON public.campanhas;
DROP POLICY IF EXISTS "Update campanhas" ON public.campanhas;
DROP POLICY IF EXISTS "Campanhas: ler" ON public.campanhas;
CREATE POLICY "Campanhas: ler" ON public.campanhas FOR SELECT TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
      OR (public.has_role(auth.uid(), 'empresa'::public.app_role) AND empresa_id = public.current_user_empresa_id())
  );
DROP POLICY IF EXISTS "Campanhas: criar" ON public.campanhas;
CREATE POLICY "Campanhas: criar" ON public.campanhas FOR INSERT TO authenticated
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );
DROP POLICY IF EXISTS "Campanhas: alterar" ON public.campanhas;
CREATE POLICY "Campanhas: alterar" ON public.campanhas FOR UPDATE TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  )
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );
-- Sem política de DELETE.

-- ---------------------------------------------------------------------------
-- campaign_sectors
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Delete campaign_sectors" ON public.campaign_sectors;
DROP POLICY IF EXISTS "Insert campaign_sectors" ON public.campaign_sectors;
DROP POLICY IF EXISTS "Read campaign_sectors scoped" ON public.campaign_sectors;
DROP POLICY IF EXISTS "Update campaign_sectors" ON public.campaign_sectors;
DROP POLICY IF EXISTS "campaign_sectors: ler" ON public.campaign_sectors;
CREATE POLICY "campaign_sectors: ler" ON public.campaign_sectors FOR SELECT TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
      OR (public.has_role(auth.uid(), 'empresa'::public.app_role) AND empresa_id = public.current_user_empresa_id())
  );
DROP POLICY IF EXISTS "campaign_sectors: criar" ON public.campaign_sectors;
CREATE POLICY "campaign_sectors: criar" ON public.campaign_sectors FOR INSERT TO authenticated
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );
DROP POLICY IF EXISTS "campaign_sectors: alterar" ON public.campaign_sectors;
CREATE POLICY "campaign_sectors: alterar" ON public.campaign_sectors FOR UPDATE TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  )
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );
DROP POLICY IF EXISTS "campaign_sectors: excluir" ON public.campaign_sectors;
CREATE POLICY "campaign_sectors: excluir" ON public.campaign_sectors FOR DELETE TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );

-- ---------------------------------------------------------------------------
-- empresa_setores
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Auth reads setores scoped" ON public.empresa_setores;
DROP POLICY IF EXISTS "Delete setores" ON public.empresa_setores;
DROP POLICY IF EXISTS "Insert setores" ON public.empresa_setores;
DROP POLICY IF EXISTS "Update setores" ON public.empresa_setores;
DROP POLICY IF EXISTS "empresa_setores: ler" ON public.empresa_setores;
CREATE POLICY "empresa_setores: ler" ON public.empresa_setores FOR SELECT TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
      OR (public.has_role(auth.uid(), 'empresa'::public.app_role) AND empresa_id = public.current_user_empresa_id())
  );
DROP POLICY IF EXISTS "empresa_setores: criar" ON public.empresa_setores;
CREATE POLICY "empresa_setores: criar" ON public.empresa_setores FOR INSERT TO authenticated
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );
DROP POLICY IF EXISTS "empresa_setores: alterar" ON public.empresa_setores;
CREATE POLICY "empresa_setores: alterar" ON public.empresa_setores FOR UPDATE TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  )
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );
DROP POLICY IF EXISTS "empresa_setores: excluir" ON public.empresa_setores;
CREATE POLICY "empresa_setores: excluir" ON public.empresa_setores FOR DELETE TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );

-- ---------------------------------------------------------------------------
-- empresa_funcoes
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Auth reads funcoes scoped" ON public.empresa_funcoes;
DROP POLICY IF EXISTS "Delete funcoes" ON public.empresa_funcoes;
DROP POLICY IF EXISTS "Insert funcoes" ON public.empresa_funcoes;
DROP POLICY IF EXISTS "Update funcoes" ON public.empresa_funcoes;
DROP POLICY IF EXISTS "empresa_funcoes: ler" ON public.empresa_funcoes;
CREATE POLICY "empresa_funcoes: ler" ON public.empresa_funcoes FOR SELECT TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
      OR (public.has_role(auth.uid(), 'empresa'::public.app_role) AND empresa_id = public.current_user_empresa_id())
  );
DROP POLICY IF EXISTS "empresa_funcoes: criar" ON public.empresa_funcoes;
CREATE POLICY "empresa_funcoes: criar" ON public.empresa_funcoes FOR INSERT TO authenticated
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );
DROP POLICY IF EXISTS "empresa_funcoes: alterar" ON public.empresa_funcoes;
CREATE POLICY "empresa_funcoes: alterar" ON public.empresa_funcoes FOR UPDATE TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  )
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );
DROP POLICY IF EXISTS "empresa_funcoes: excluir" ON public.empresa_funcoes;
CREATE POLICY "empresa_funcoes: excluir" ON public.empresa_funcoes FOR DELETE TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );

-- ---------------------------------------------------------------------------
-- control_measures (mantém o portal da empresa vinculada)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "control_measures_select" ON public.control_measures;
DROP POLICY IF EXISTS "control_measures_insert" ON public.control_measures;
DROP POLICY IF EXISTS "control_measures_update" ON public.control_measures;
DROP POLICY IF EXISTS "control_measures_delete" ON public.control_measures;
DROP POLICY IF EXISTS "control_measures: ler" ON public.control_measures;
CREATE POLICY "control_measures: ler" ON public.control_measures FOR SELECT TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
      OR (public.has_role(auth.uid(), 'empresa'::public.app_role) AND empresa_id = public.current_user_empresa_id())
  );
DROP POLICY IF EXISTS "control_measures: criar" ON public.control_measures;
CREATE POLICY "control_measures: criar" ON public.control_measures FOR INSERT TO authenticated
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
      OR (public.has_role(auth.uid(), 'empresa'::public.app_role) AND empresa_id = public.current_user_empresa_id())
  );
DROP POLICY IF EXISTS "control_measures: alterar" ON public.control_measures;
CREATE POLICY "control_measures: alterar" ON public.control_measures FOR UPDATE TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
      OR (public.has_role(auth.uid(), 'empresa'::public.app_role) AND empresa_id = public.current_user_empresa_id())
  )
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
      OR (public.has_role(auth.uid(), 'empresa'::public.app_role) AND empresa_id = public.current_user_empresa_id())
  );
DROP POLICY IF EXISTS "control_measures: excluir" ON public.control_measures;
CREATE POLICY "control_measures: excluir" ON public.control_measures FOR DELETE TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );

-- ---------------------------------------------------------------------------
-- ges_efetivos (técnico interno mantém escrita, como hoje)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "ges_efetivos_select" ON public.ges_efetivos;
DROP POLICY IF EXISTS "ges_efetivos_write" ON public.ges_efetivos;
DROP POLICY IF EXISTS "ges_efetivos: ler" ON public.ges_efetivos;
CREATE POLICY "ges_efetivos: ler" ON public.ges_efetivos FOR SELECT TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
      OR (public.has_role(auth.uid(), 'empresa'::public.app_role) AND empresa_id = public.current_user_empresa_id())
  );
DROP POLICY IF EXISTS "ges_efetivos: gravar" ON public.ges_efetivos;
CREATE POLICY "ges_efetivos: gravar" ON public.ges_efetivos FOR ALL TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  )
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );

-- ---------------------------------------------------------------------------
-- avaliacoes_ocupacionais (técnico interno mantém escrita, como hoje)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "avaliacoes_ocupacionais_select" ON public.avaliacoes_ocupacionais;
DROP POLICY IF EXISTS "avaliacoes_ocupacionais_write" ON public.avaliacoes_ocupacionais;
DROP POLICY IF EXISTS "avaliacoes_ocupacionais: ler" ON public.avaliacoes_ocupacionais;
CREATE POLICY "avaliacoes_ocupacionais: ler" ON public.avaliacoes_ocupacionais FOR SELECT TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
      OR (public.has_role(auth.uid(), 'empresa'::public.app_role) AND empresa_id = public.current_user_empresa_id())
  );
DROP POLICY IF EXISTS "avaliacoes_ocupacionais: gravar" ON public.avaliacoes_ocupacionais;
CREATE POLICY "avaliacoes_ocupacionais: gravar" ON public.avaliacoes_ocupacionais FOR ALL TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  )
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );

-- ---------------------------------------------------------------------------
-- plano_acao_medidas (técnico interno mantém escrita, como hoje)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "plano_acao_medidas_select" ON public.plano_acao_medidas;
DROP POLICY IF EXISTS "plano_acao_medidas_write" ON public.plano_acao_medidas;
DROP POLICY IF EXISTS "plano_acao_medidas: ler" ON public.plano_acao_medidas;
CREATE POLICY "plano_acao_medidas: ler" ON public.plano_acao_medidas FOR SELECT TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
      OR (public.has_role(auth.uid(), 'empresa'::public.app_role) AND empresa_id = public.current_user_empresa_id())
  );
DROP POLICY IF EXISTS "plano_acao_medidas: gravar" ON public.plano_acao_medidas;
CREATE POLICY "plano_acao_medidas: gravar" ON public.plano_acao_medidas FOR ALL TO authenticated
  USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  )
  WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'tecnico'::public.app_role)
      OR public.e_dono_da_empresa(empresa_id)
  );

-- ---------------------------------------------------------------------------
-- denuncias: troca só as políticas do consultor; inserção pública e admin/técnico ficam
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Consultor read denuncias das suas empresas" ON public.denuncias;
DROP POLICY IF EXISTS "Consultor update denuncias das suas empresas" ON public.denuncias;
DROP POLICY IF EXISTS "Denuncias: dono le" ON public.denuncias;
CREATE POLICY "Denuncias: dono le" ON public.denuncias FOR SELECT TO authenticated
  USING (public.e_dono_da_empresa(empresa_id)
  );
DROP POLICY IF EXISTS "Denuncias: dono atualiza" ON public.denuncias;
CREATE POLICY "Denuncias: dono atualiza" ON public.denuncias FOR UPDATE TO authenticated
  USING (public.e_dono_da_empresa(empresa_id)
  )
  WITH CHECK (public.e_dono_da_empresa(empresa_id)
  );

-- ---------------------------------------------------------------------------
-- respostas: só leitura pelo dono; inserção continua só pelas funções do servidor
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Consultor read respostas das suas empresas" ON public.respostas;
DROP POLICY IF EXISTS "Respostas: dono le" ON public.respostas;
CREATE POLICY "Respostas: dono le" ON public.respostas FOR SELECT TO authenticated
  USING (public.e_dono_da_empresa(empresa_id)
  );

-- ---------------------------------------------------------------------------
-- setor_merge_history
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Consultores can read own setor merge history" ON public.setor_merge_history;
DROP POLICY IF EXISTS "Historico de unificacao: dono le" ON public.setor_merge_history;
CREATE POLICY "Historico de unificacao: dono le" ON public.setor_merge_history FOR SELECT TO authenticated
  USING (public.e_dono_da_empresa(empresa_id)
  );

-- ---------------------------------------------------------------------------
-- Arquivar empresa. Pela RLS, UPDATE direto não consegue arquivar: a política
-- restritiva "Only active empresas visible" barra a linha nova (já era assim
-- em produção). Esta função faz o arquivamento pelo dono (com assinatura em
-- dia, pelo gatilho) ou pelo admin. Reativar continua só pelo servidor.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.arquivar_empresa(_empresa_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin'::app_role) OR public.e_dono_da_empresa(_empresa_id)) THEN
    RAISE EXCEPTION 'permissao_negada' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.empresas SET archived_at = now()
  WHERE id = _empresa_id AND archived_at IS NULL;
END $$;

REVOKE ALL ON FUNCTION public.arquivar_empresa(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.arquivar_empresa(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Funções que exigiam o papel consultor: agora admin OU dono da empresa,
-- e (para o dono) assinatura em dia. O resto do corpo é o de produção.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.atualizar_setor_resposta(p_id uuid, p_setor text, p_funcao text DEFAULT NULL::text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_empresa_id uuid;
  v_is_admin boolean := public.has_role(auth.uid(), 'admin'::app_role);
  v_setor text := NULLIF(trim(coalesce(p_setor, '')), '');
  v_funcao text := NULLIF(trim(coalesce(p_funcao, '')), '');
BEGIN
  IF v_setor IS NULL THEN
    RAISE EXCEPTION 'setor_obrigatorio' USING ERRCODE = 'P0001';
  END IF;
  SELECT empresa_id INTO v_empresa_id FROM public.respostas WHERE id = p_id;
  IF v_empresa_id IS NULL THEN
    RAISE EXCEPTION 'resposta_nao_encontrada' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (v_is_admin OR public.e_dono_da_empresa(v_empresa_id)) THEN
    RAISE EXCEPTION 'permissao_negada' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._exigir_conta_operante(v_empresa_id);
  UPDATE public.respostas
     SET setor = v_setor,
         funcao = COALESCE(v_funcao, funcao)
   WHERE id = p_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.atualizar_funcao_resposta(p_id uuid, p_funcao text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_empresa_id uuid;
  v_is_admin boolean := public.has_role(auth.uid(), 'admin'::app_role);
BEGIN
  IF p_funcao IS NULL OR length(trim(p_funcao)) = 0 THEN
    RAISE EXCEPTION 'funcao_obrigatoria' USING ERRCODE = 'P0001';
  END IF;
  SELECT empresa_id INTO v_empresa_id FROM public.respostas WHERE id = p_id;
  IF v_empresa_id IS NULL THEN
    RAISE EXCEPTION 'resposta_nao_encontrada' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (v_is_admin OR public.e_dono_da_empresa(v_empresa_id)) THEN
    RAISE EXCEPTION 'permissao_negada' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._exigir_conta_operante(v_empresa_id);
  UPDATE public.respostas SET funcao = trim(p_funcao) WHERE id = p_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.unificar_setores(p_origem uuid, p_destino uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_o public.empresa_setores%ROWTYPE;
  v_d public.empresa_setores%ROWTYPE;
  v_is_admin boolean := public.has_role(auth.uid(), 'admin'::app_role);
  v_funcoes_mov int := 0;
  v_funcoes_arch int := 0;
  v_camp_mov int := 0;
  v_camp_del int := 0;
  v_resp_mov int := 0;
  v_hist_id uuid;
  v_summary jsonb;
BEGIN
  IF p_origem = p_destino THEN
    RAISE EXCEPTION 'setores_iguais' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_o FROM public.empresa_setores WHERE id = p_origem FOR UPDATE;
  SELECT * INTO v_d FROM public.empresa_setores WHERE id = p_destino FOR UPDATE;

  IF v_o.id IS NULL OR v_d.id IS NULL THEN
    RAISE EXCEPTION 'setor_nao_encontrado' USING ERRCODE = 'P0001';
  END IF;
  IF v_o.empresa_id <> v_d.empresa_id THEN
    RAISE EXCEPTION 'empresas_diferentes' USING ERRCODE = 'P0001';
  END IF;
  IF COALESCE(v_d.status, 'active') <> 'active' THEN
    RAISE EXCEPTION 'destino_arquivado' USING ERRCODE = 'P0001';
  END IF;

  IF NOT (v_is_admin OR public.e_dono_da_empresa(v_o.empresa_id)) THEN
    RAISE EXCEPTION 'permissao_negada' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._exigir_conta_operante(v_o.empresa_id);

  -- Cargos/funções duplicados: remover primeiro os cargos da origem que já têm equivalente no destino.
  -- Isso evita violar os índices únicos quando os demais cargos forem movidos.
  WITH duplicated AS (
    SELECT f.id
    FROM public.empresa_funcoes f
    WHERE f.empresa_id = v_o.empresa_id
      AND f.setor_id = p_origem
      AND EXISTS (
        SELECT 1
        FROM public.empresa_funcoes fd
        WHERE fd.empresa_id = f.empresa_id
          AND fd.setor_id = p_destino
          AND (
            lower(trim(fd.nome)) = lower(trim(f.nome))
            OR public.normalize_cargo_nome(fd.nome) = public.normalize_cargo_nome(f.nome)
          )
      )
  ), del AS (
    DELETE FROM public.empresa_funcoes f
    USING duplicated d
    WHERE f.id = d.id
    RETURNING 1
  )
  SELECT count(*) INTO v_funcoes_arch FROM del;

  -- Cargos não duplicados são migrados para o setor correto.
  WITH upd AS (
    UPDATE public.empresa_funcoes f
       SET setor_id = p_destino
     WHERE f.empresa_id = v_o.empresa_id
       AND f.setor_id = p_origem
     RETURNING 1
  )
  SELECT count(*) INTO v_funcoes_mov FROM upd;

  -- Campaign sectors: se a campanha já contém o destino, remove o vínculo duplicado da origem.
  WITH del AS (
    DELETE FROM public.campaign_sectors cs
     WHERE cs.setor_id = p_origem
       AND EXISTS (
         SELECT 1
         FROM public.campaign_sectors cs2
         WHERE cs2.campaign_id = cs.campaign_id
           AND cs2.setor_id = p_destino
       )
     RETURNING 1
  )
  SELECT count(*) INTO v_camp_del FROM del;

  WITH upd AS (
    UPDATE public.campaign_sectors
       SET setor_id = p_destino
     WHERE setor_id = p_origem
     RETURNING 1
  )
  SELECT count(*) INTO v_camp_mov FROM upd;

  -- Respostas históricas usam texto do setor; renomeia para o nome correto para manter relatórios agregados.
  WITH upd AS (
    UPDATE public.respostas
       SET setor = v_d.nome
     WHERE empresa_id = v_o.empresa_id
       AND lower(trim(coalesce(setor,''))) = lower(trim(v_o.nome))
     RETURNING 1
  )
  SELECT count(*) INTO v_resp_mov FROM upd;

  -- Não apagar fisicamente: arquiva o setor de origem e registra destino.
  UPDATE public.empresa_setores
     SET status = 'archived',
         merged_into_sector_id = p_destino,
         merged_at = now(),
         merged_by = auth.uid()
   WHERE id = p_origem;

  v_summary := jsonb_build_object(
    'funcoes_migradas', v_funcoes_mov,
    'funcoes_duplicadas_removidas', v_funcoes_arch,
    'campanhas_migradas', v_camp_mov,
    'campanhas_duplicadas_removidas', v_camp_del,
    'respostas_renomeadas', v_resp_mov,
    'origem_arquivada', true,
    'destino', jsonb_build_object('id', v_d.id, 'nome', v_d.nome, 'ges', v_d.ges)
  );

  INSERT INTO public.setor_merge_history (
    empresa_id, origem_setor_id, destino_setor_id,
    origem_nome, origem_ges, destino_nome, destino_ges,
    actor_user_id, summary, message
  ) VALUES (
    v_o.empresa_id, v_o.id, v_d.id,
    v_o.nome, v_o.ges, v_d.nome, v_d.ges,
    auth.uid(), v_summary,
    'Setor ' || v_o.nome || COALESCE(' — GES ' || v_o.ges, '') ||
    ' foi unificado ao setor ' || v_d.nome || COALESCE(' — GES ' || v_d.ges, '') ||
    ' em ' || to_char(now(), 'YYYY-MM-DD HH24:MI:SS') || '.'
  ) RETURNING id INTO v_hist_id;

  RETURN v_summary || jsonb_build_object('historico_id', v_hist_id);
END;
$function$;
