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
--   * arquivar_empresa(p_codigo): a MESMA função de produção (sem segunda
--     versão), agora também para o dono com assinatura em dia; continua
--     desativando as campanhas da empresa; não exclui nada.
--   * Coleta: toda resposta do questionário passa por campanha vigente,
--     assinatura em dia do dono e quota (com trava contra envios
--     simultâneos). O código da empresa não autoriza coleta sozinho.
--
-- O que NÃO FAZ: não altera perfis, papéis, planos, assinaturas, empresas,
-- campanhas ou respostas existentes; não mexe nas contas antigas; não muda
-- a importação de respostas do admin (inserir_resposta_admin).

-- ---------------------------------------------------------------------------
-- Pré-condição: a trava comercial do entitlement precisa existir.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regprocedure('public._gravacao_isenta()') IS NULL
     OR to_regprocedure('public._entitlement_calcular(uuid)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_empresas_limite_do_plano')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_campanhas_limite_do_plano')
     OR to_regprocedure('public._get_secret(text)') IS NULL
     OR to_regclass('public.questionario_versoes') IS NULL
     OR to_regprocedure('extensions.hmac(bytea,bytea,text)') IS NULL THEN
    RAISE EXCEPTION 'PRE_CONDICAO: falta 20261229100000_entitlement_limites.sql ou um objeto de produção (_get_secret, questionario_versoes, extensions.hmac).';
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
-- Arquivar empresa: UMA função, a mesma assinatura que já existe em produção
-- (arquivar_empresa(p_codigo text) → boolean), agora também para o dono.
--
-- Produção (antes): só admin; arquiva pelo código e desativa TODAS as
-- campanhas da empresa. Isso continua igual para o admin.
-- Agora: o dono também pode, só da própria empresa e com assinatura em dia.
-- Para quem não é admin, empresa de outra conta, inexistente ou já
-- arquivada dá o mesmo erro (permissao_negada), sem revelar se o código
-- existe. Reativar continua fora do alcance do cliente (só o servidor).
-- A política restritiva "Only active empresas visible" impede arquivar por
-- UPDATE direto; por isso o arquivamento é sempre por esta função.
-- ---------------------------------------------------------------------------
-- Uma versão de teste desta branch chegou a ter arquivar_empresa(uuid): não
-- pode existir junto (chamada ambígua). Nunca foi aplicada em produção.
DROP FUNCTION IF EXISTS public.arquivar_empresa(uuid);

CREATE OR REPLACE FUNCTION public.arquivar_empresa(p_codigo text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_empresa_id uuid;
  v_owner uuid;
  v_admin boolean := public.has_role(auth.uid(), 'admin'::public.app_role);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'permissao_negada' USING ERRCODE = '42501';
  END IF;

  SELECT id, owner_user_id INTO v_empresa_id, v_owner
  FROM public.empresas
  WHERE lower(codigo) = lower(trim(p_codigo))
    AND archived_at IS NULL
  FOR UPDATE;

  IF NOT v_admin THEN
    IF v_empresa_id IS NULL OR v_owner IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'permissao_negada' USING ERRCODE = '42501';
    END IF;
    -- Sem assinatura em dia, a conta é somente leitura.
    PERFORM public._exigir_conta_operante(v_empresa_id);
  ELSIF v_empresa_id IS NULL THEN
    RAISE EXCEPTION 'empresa_nao_encontrada_ou_ja_arquivada' USING ERRCODE = 'P0002';
  END IF;

  -- Igual a produção: arquivar encerra a coleta de todas as campanhas.
  UPDATE public.campanhas
  SET ativa = false, updated_at = now()
  WHERE empresa_id = v_empresa_id;

  UPDATE public.empresas
  SET archived_at = now(), updated_at = now()
  WHERE id = v_empresa_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.arquivar_empresa(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.arquivar_empresa(text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- COLETA DE RESPOSTAS: sempre por campanha, com assinatura e quota.
--
-- Cadeia obrigatória: conta → empresa → campanha → resposta.
-- O código da empresa só serve para ACHAR a campanha vigente da empresa;
-- sozinho não autoriza coleta. Todas as entradas públicas
-- (submeter_resposta_campanha, _publica e _assinada) passam por
-- _registrar_resposta, que valida, no banco e no momento do envio:
--   1. campanha existe, ativa, dentro do período, empresa não arquivada;
--   2. a empresa vem da campanha (o navegador não escolhe empresa);
--   3. setor dentro do escopo da campanha;
--   4. o DONO da empresa está com assinatura em dia (ativa ou tolerância);
--      sem assinatura, cancelada ou bloqueada → COLETA_BLOQUEADA, mesmo com
--      a campanha marcada como ativa;
--   5. com limites_ativos ligado, quota do ciclo disponível → senão
--      QUOTA_ESGOTADA. Uma trava por conta serializa envios simultâneos.
-- Exceções: empresa sem dono (legado administrado pelo admin) e empresa do
-- admin não passam pela regra comercial. A importação do admin
-- (inserir_resposta_admin) não muda. Nenhuma resposta existente é tocada.
-- O questionário verifica a mesma regra ANTES de começar
-- (get_empresa_publica), para o trabalhador não preencher à toa.
-- ---------------------------------------------------------------------------

-- Campanha a usar para um código: código de empresa → campanha vigente mais
-- recente da empresa; código de campanha → a própria campanha.
CREATE OR REPLACE FUNCTION public._campanha_do_codigo(p_codigo text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_empresa_id uuid;
  v_campanha_id uuid;
BEGIN
  IF p_codigo IS NULL OR length(trim(p_codigo)) = 0 THEN
    RETURN NULL;
  END IF;

  SELECT id INTO v_empresa_id
  FROM public.empresas
  WHERE lower(codigo) = lower(trim(p_codigo))
    AND archived_at IS NULL
  LIMIT 1;

  IF v_empresa_id IS NOT NULL THEN
    SELECT c.id INTO v_campanha_id
    FROM public.campanhas c
    WHERE c.empresa_id = v_empresa_id
      AND c.ativa
      AND c.inicio <= now()
      AND (c.fim IS NULL OR c.fim > now())
    ORDER BY c.inicio DESC, c.created_at DESC
    LIMIT 1;
    RETURN v_campanha_id;
  END IF;

  SELECT c.id INTO v_campanha_id
  FROM public.campanhas c
  JOIN public.empresas e ON e.id = c.empresa_id AND e.archived_at IS NULL
  WHERE lower(c.codigo) = lower(trim(p_codigo))
  LIMIT 1;
  RETURN v_campanha_id;
END;
$$;

-- Motivo para NÃO coletar agora (NULL = pode coletar).
CREATE OR REPLACE FUNCTION public._motivo_bloqueio_coleta(_empresa_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_owner uuid;
  v_ent jsonb;
BEGIN
  SELECT owner_user_id INTO v_owner FROM public.empresas WHERE id = _empresa_id;
  IF v_owner IS NULL THEN
    RETURN NULL; -- empresa sem dono: legado administrado pelo admin
  END IF;
  v_ent := public._entitlement_calcular(v_owner);
  IF v_ent->>'situacao' = 'admin' THEN
    RETURN NULL;
  END IF;
  IF v_ent->>'situacao' NOT IN ('ativa', 'tolerancia') THEN
    RETURN 'COLETA_BLOQUEADA';
  END IF;
  IF coalesce((v_ent->>'aplica_limites')::boolean, false)
     AND coalesce((v_ent->>'respostas_restantes')::integer, 0) <= 0 THEN
    RETURN 'QUOTA_ESGOTADA';
  END IF;
  RETURN NULL;
END;
$$;

-- Único ponto que grava resposta vinda do questionário.
CREATE OR REPLACE FUNCTION public._registrar_resposta(
  _campanha_id uuid, _setor text, _funcao text, _answers jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_camp record;
  v_id uuid;
  v_versao_id uuid;
  v_setor_norm text := NULLIF(trim(coalesce(_setor, '')), '');
  v_in_scope boolean;
  v_motivo text;
BEGIN
  IF jsonb_typeof(_answers) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'answers_invalidas' USING ERRCODE = 'P0001';
  END IF;

  SELECT c.id, c.empresa_id, c.ativa, c.inicio, c.fim,
         COALESCE(c.scope_mode::text, 'all_sectors') AS scope_mode,
         e.codigo AS empresa_codigo, e.nome AS empresa_nome,
         e.owner_user_id AS owner
  INTO v_camp
  FROM public.campanhas c
  JOIN public.empresas e ON e.id = c.empresa_id AND e.archived_at IS NULL
  WHERE c.id = _campanha_id;

  IF v_camp.id IS NULL THEN RAISE EXCEPTION 'campanha_nao_encontrada' USING ERRCODE = 'P0001'; END IF;
  IF NOT v_camp.ativa THEN RAISE EXCEPTION 'campanha_inativa' USING ERRCODE = 'P0001'; END IF;
  IF v_camp.inicio > now() THEN RAISE EXCEPTION 'campanha_nao_iniciada' USING ERRCODE = 'P0001'; END IF;
  IF v_camp.fim IS NOT NULL AND v_camp.fim < now() THEN RAISE EXCEPTION 'campanha_encerrada' USING ERRCODE = 'P0001'; END IF;

  IF v_camp.scope_mode = 'selected_sectors' THEN
    IF v_setor_norm IS NULL THEN
      RAISE EXCEPTION 'setor_fora_do_escopo' USING ERRCODE = 'P0001';
    END IF;
    SELECT EXISTS (
      SELECT 1
      FROM public.campaign_sectors cs
      JOIN public.empresa_setores s ON s.id = cs.setor_id
      WHERE cs.campaign_id = v_camp.id
        AND lower(trim(s.nome)) = lower(v_setor_norm)
    ) INTO v_in_scope;
    IF NOT v_in_scope THEN
      RAISE EXCEPTION 'setor_fora_do_escopo' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT id INTO v_versao_id
  FROM public.questionario_versoes
  WHERE vigente = true
  LIMIT 1;
  IF v_versao_id IS NULL THEN
    RAISE EXCEPTION 'versao_questionario_vigente_nao_encontrada' USING ERRCODE = 'P0001';
  END IF;

  -- Trava por conta: dois envios ao mesmo tempo (mesma ou outra campanha da
  -- mesma conta) entram em fila e o segundo já vê o primeiro na contagem.
  IF v_camp.owner IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('coleta_quota'), hashtext(v_camp.owner::text));
  END IF;
  v_motivo := public._motivo_bloqueio_coleta(v_camp.empresa_id);
  IF v_motivo = 'COLETA_BLOQUEADA' THEN
    RAISE EXCEPTION 'COLETA_BLOQUEADA: a conta responsável não está com assinatura em dia.'
      USING ERRCODE = 'P0001';
  ELSIF v_motivo = 'QUOTA_ESGOTADA' THEN
    RAISE EXCEPTION 'QUOTA_ESGOTADA: as respostas do ciclo acabaram.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.respostas (
    empresa_id, codigo_empresa, nome_empresa, setor, funcao,
    answers, campanha_id, versao_id
  ) VALUES (
    v_camp.empresa_id, v_camp.empresa_codigo, v_camp.empresa_nome,
    v_setor_norm,
    NULLIF(trim(coalesce(_funcao, '')), ''),
    _answers, v_camp.id, v_versao_id
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public._campanha_do_codigo(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._motivo_bloqueio_coleta(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._registrar_resposta(uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;

-- Link de campanha: mesmo contrato de produção (mesmos parâmetros e erros).
CREATE OR REPLACE FUNCTION public.submeter_resposta_campanha(p_codigo text, p_setor text, p_funcao text, p_answers jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_campanha_id uuid;
BEGIN
  IF p_codigo IS NULL OR length(trim(p_codigo)) = 0 THEN
    RAISE EXCEPTION 'codigo_invalido' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'answers_invalidas' USING ERRCODE = 'P0001';
  END IF;
  SELECT c.id INTO v_campanha_id
  FROM public.campanhas c
  JOIN public.empresas e ON e.id = c.empresa_id AND e.archived_at IS NULL
  WHERE lower(c.codigo) = lower(trim(p_codigo))
  LIMIT 1;
  IF v_campanha_id IS NULL THEN
    RAISE EXCEPTION 'campanha_nao_encontrada' USING ERRCODE = 'P0001';
  END IF;
  RETURN public._registrar_resposta(v_campanha_id, p_setor, p_funcao, p_answers);
END;
$$;

-- Link pelo código (empresa ou campanha), sem assinatura: só vale se houver
-- campanha vigente; a regra comercial é a da campanha.
CREATE OR REPLACE FUNCTION public.submeter_resposta_publica(p_codigo text, p_setor text, p_funcao text, p_answers jsonb, p_exp bigint DEFAULT NULL::bigint)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_campanha_id uuid;
BEGIN
  IF p_exp IS NOT NULL AND p_exp > 0
     AND p_exp < (extract(epoch FROM now()) * 1000)::bigint THEN
    RAISE EXCEPTION 'link_expirado' USING ERRCODE = 'P0001';
  END IF;
  IF p_codigo IS NULL OR length(trim(p_codigo)) = 0 THEN
    RAISE EXCEPTION 'codigo_invalido' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'answers_invalidas' USING ERRCODE = 'P0001';
  END IF;
  v_campanha_id := public._campanha_do_codigo(p_codigo);
  IF v_campanha_id IS NULL THEN
    RAISE EXCEPTION 'COLETA_SEM_CAMPANHA: não há campanha vigente para este código.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN public._registrar_resposta(v_campanha_id, p_setor, p_funcao, p_answers);
END;
$$;

-- Link assinado (HMAC + validade): a assinatura continua obrigatória e
-- conferida como em produção; depois, a mesma regra da campanha.
CREATE OR REPLACE FUNCTION public.submeter_resposta_assinada(p_codigo text, p_exp bigint, p_sig text, p_setor text, p_funcao text, p_answers jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_secret text;
  v_payload text;
  v_expected text;
  v_campanha_id uuid;
BEGIN
  IF p_codigo IS NULL OR length(trim(p_codigo)) = 0 THEN
    RAISE EXCEPTION 'codigo_invalido' USING ERRCODE = 'P0001';
  END IF;
  IF p_exp IS NULL OR p_sig IS NULL OR length(p_sig) <> 64 THEN
    RAISE EXCEPTION 'assinatura_invalida' USING ERRCODE = 'P0001';
  END IF;
  IF p_exp < (extract(epoch FROM now()) * 1000)::bigint THEN
    RAISE EXCEPTION 'link_expirado' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'answers_invalidas' USING ERRCODE = 'P0001';
  END IF;

  v_secret := public._get_secret('link_signing_secret');
  v_payload := lower(trim(p_codigo)) || '|' || p_exp::text;
  v_expected := encode(extensions.hmac(v_payload::bytea, v_secret::bytea, 'sha256'), 'hex');
  IF v_expected <> lower(p_sig) THEN
    RAISE EXCEPTION 'assinatura_invalida' USING ERRCODE = 'P0001';
  END IF;

  v_campanha_id := public._campanha_do_codigo(p_codigo);
  IF v_campanha_id IS NULL THEN
    RAISE EXCEPTION 'COLETA_SEM_CAMPANHA: não há campanha vigente para este código.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN public._registrar_resposta(v_campanha_id, p_setor, p_funcao, p_answers);
END;
$$;

-- Abertura do questionário (anônima). Mesmo retorno de produção, mais:
--   campanha_codigo  — também quando o link é o código da empresa;
--   coleta_disponivel / motivo — a mesma regra do envio, verificada antes
--   de o trabalhador começar a responder.
CREATE OR REPLACE FUNCTION public.get_empresa_publica(p_codigo text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_campanha_id uuid;
  v_camp record;
  v_emp public.empresas%ROWTYPE;
  v_setores jsonb;
  v_funcoes jsonb;
  v_motivo text;
BEGIN
  IF p_codigo IS NULL OR length(trim(p_codigo)) = 0 THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_emp
  FROM public.empresas
  WHERE lower(codigo) = lower(trim(p_codigo))
    AND archived_at IS NULL
  LIMIT 1;

  v_campanha_id := public._campanha_do_codigo(p_codigo);
  IF v_campanha_id IS NOT NULL THEN
    SELECT c.id, c.codigo, c.empresa_id, c.ativa, c.inicio, c.fim,
           COALESCE(c.scope_mode::text, 'all_sectors') AS scope_mode
    INTO v_camp
    FROM public.campanhas c
    WHERE c.id = v_campanha_id;
    -- Link de campanha fora do período ou inativa: como em produção, nada.
    IF v_emp.id IS NULL AND NOT (
      v_camp.ativa AND v_camp.inicio <= now() AND (v_camp.fim IS NULL OR v_camp.fim > now())
    ) THEN
      RETURN NULL;
    END IF;
    IF v_emp.id IS NULL THEN
      SELECT * INTO v_emp FROM public.empresas
      WHERE id = v_camp.empresa_id AND archived_at IS NULL;
    END IF;
  END IF;

  IF v_emp.id IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_campanha_id IS NULL THEN
    v_motivo := 'COLETA_SEM_CAMPANHA';
  ELSE
    v_motivo := public._motivo_bloqueio_coleta(v_emp.id);
  END IF;

  IF v_motivo IS NOT NULL THEN
    RETURN jsonb_build_object(
      'id', v_emp.id,
      'codigo', v_emp.codigo,
      'nome', v_emp.nome,
      'logo_url', v_emp.logo_url,
      'campanha_codigo', NULL,
      'setores', '[]'::jsonb,
      'funcoes', '[]'::jsonb,
      'coleta_disponivel', false,
      'motivo', v_motivo
    );
  END IF;

  IF v_camp.scope_mode = 'selected_sectors' THEN
    SELECT COALESCE(
      jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome) ORDER BY s.nome),
      '[]'::jsonb
    )
    INTO v_setores
    FROM public.empresa_setores s
    JOIN public.campaign_sectors cs ON cs.setor_id = s.id
    WHERE cs.campaign_id = v_camp.id;

    SELECT COALESCE(
      jsonb_agg(jsonb_build_object('id', f.id, 'nome', f.nome, 'setor_id', f.setor_id) ORDER BY f.nome),
      '[]'::jsonb
    )
    INTO v_funcoes
    FROM public.empresa_funcoes f
    WHERE f.empresa_id = v_emp.id
      AND (
        f.setor_id IS NULL OR
        f.setor_id IN (
          SELECT setor_id FROM public.campaign_sectors WHERE campaign_id = v_camp.id
        )
      );
  ELSE
    SELECT COALESCE(
      jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome) ORDER BY s.nome),
      '[]'::jsonb
    )
    INTO v_setores
    FROM public.empresa_setores s
    WHERE s.empresa_id = v_emp.id AND s.status = 'active';

    SELECT COALESCE(
      jsonb_agg(jsonb_build_object('id', f.id, 'nome', f.nome, 'setor_id', f.setor_id) ORDER BY f.nome),
      '[]'::jsonb
    )
    INTO v_funcoes
    FROM public.empresa_funcoes f
    WHERE f.empresa_id = v_emp.id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_emp.id,
    'codigo', v_emp.codigo,
    'nome', v_emp.nome,
    'logo_url', v_emp.logo_url,
    'campanha_codigo', v_camp.codigo,
    'setores', v_setores,
    'funcoes', v_funcoes,
    'coleta_disponivel', true,
    'motivo', NULL
  );
END;
$$;

-- Mesmos privilégios de produção para as entradas públicas.
REVOKE ALL ON FUNCTION public.submeter_resposta_campanha(text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submeter_resposta_publica(text, text, text, jsonb, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submeter_resposta_assinada(text, bigint, text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_empresa_publica(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submeter_resposta_campanha(text, text, text, jsonb) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submeter_resposta_publica(text, text, text, jsonb, bigint) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submeter_resposta_assinada(text, bigint, text, text, text, jsonb) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_empresa_publica(text) TO anon, authenticated, service_role;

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
