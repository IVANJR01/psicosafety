-- 1) DB-01: Proteção de colunas sensíveis em public.profiles
CREATE OR REPLACE FUNCTION public.trg_profiles_proteger_colunas_sensiveis()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role text := coalesce(current_setting('role', true), '');
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR v_jwt_role IN ('service_role', 'postgres', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  IF public.has_role(v_uid, 'admin'::app_role) THEN
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.account_type IS DISTINCT FROM OLD.account_type
     OR NEW.plan_id IS DISTINCT FROM OLD.plan_id
     OR NEW.empresa_id IS DISTINCT FROM OLD.empresa_id
     OR NEW.stripe_customer_id IS DISTINCT FROM OLD.stripe_customer_id
     OR NEW.stripe_subscription_id IS DISTINCT FROM OLD.stripe_subscription_id THEN
    RAISE EXCEPTION 'alteracao_coluna_sensivel_negada' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_profiles_proteger_colunas_sensiveis() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_profiles_proteger_colunas_sensiveis ON public.profiles;
CREATE TRIGGER trg_profiles_proteger_colunas_sensiveis
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.trg_profiles_proteger_colunas_sensiveis();

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 2) DB-02: Bloquear auto-atribuição de account_type = 'admin' no signup (preservando display_name e name para compatibilidade)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_seed_admin boolean := lower(coalesce(NEW.email, '')) = 'ivanjr.tstconsultoria@gmail.com';
  v_raw_type text := lower(coalesce(NEW.raw_user_meta_data->>'account_type', ''));
  v_account_type public.account_type;
  v_plan_id uuid;
  v_status public.profile_status;
  v_display_name text;
BEGIN
  IF is_seed_admin THEN
    v_account_type := 'admin'::public.account_type;
    v_status := 'active'::public.profile_status;
  ELSE
    IF v_raw_type = 'consultor' THEN
      v_account_type := 'consultor'::public.account_type;
    ELSE
      v_account_type := 'empresa_direta'::public.account_type;
    END IF;
    v_status := 'pending'::public.profile_status;
  END IF;

  SELECT id INTO v_plan_id
  FROM public.plans
  WHERE tipo = v_account_type AND ativo = true
  ORDER BY preco_mensal ASC
  LIMIT 1;

  v_display_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'display_name'), ''),
    NULLIF(trim(NEW.raw_user_meta_data->>'name'), ''),
    split_part(coalesce(NEW.email, ''), '@', 1)
  );

  INSERT INTO public.profiles (
    user_id, email, display_name, name, status, account_type, plan_id
  )
  VALUES (
    NEW.id, coalesce(NEW.email, ''), v_display_name, v_display_name,
    v_status, v_account_type, v_plan_id
  );

  IF is_seed_admin THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'admin'::public.app_role)
    ON CONFLICT DO NOTHING;
  ELSIF v_account_type = 'consultor'::public.account_type THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'consultor'::public.app_role)
    ON CONFLICT DO NOTHING;
  ELSIF v_account_type = 'empresa_direta'::public.account_type THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'empresa'::public.app_role)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- 3) SW-03: RPC segura para denúncia anônima sem SELECT direto em empresas
CREATE OR REPLACE FUNCTION public.submeter_denuncia_publica(
  p_codigo_empresa text,
  p_categoria text,
  p_descricao text,
  p_setor text DEFAULT NULL,
  p_anonima boolean DEFAULT true,
  p_nome text DEFAULT NULL,
  p_contato text DEFAULT NULL
)
RETURNS TABLE(protocolo text, consulta_token text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_lookup text := trim(coalesce(p_codigo_empresa, ''));
  v_desc text := trim(coalesce(p_descricao, ''));
  v_cat text := lower(trim(coalesce(p_categoria, 'outros')));
  v_emp record;
  v_protocolo text;
  v_token text;
  v_i integer := 0;
BEGIN
  IF length(v_lookup) = 0 THEN
    RAISE EXCEPTION 'empresa_nao_informada' USING ERRCODE = 'P0001';
  END IF;

  IF length(v_desc) < 10 THEN
    RAISE EXCEPTION 'descricao_curta' USING ERRCODE = 'P0001';
  END IF;

  IF length(v_desc) > 5000 THEN
    RAISE EXCEPTION 'descricao_longa' USING ERRCODE = 'P0001';
  END IF;

  IF v_cat NOT IN ('assedio_moral', 'assedio_sexual', 'violencia', 'ameaca', 'discriminacao', 'conflito', 'outros') THEN
    v_cat := 'outros';
  END IF;

  SELECT id, codigo
    INTO v_emp
  FROM public.empresas
  WHERE archived_at IS NULL
    AND (
      lower(trim(codigo)) = lower(v_lookup)
      OR lower(trim(nome)) = lower(v_lookup)
    )
  ORDER BY (lower(trim(codigo)) = lower(v_lookup)) DESC, created_at ASC
  LIMIT 1;

  IF v_emp.id IS NULL THEN
    RAISE EXCEPTION 'empresa_nao_encontrada' USING ERRCODE = 'P0001';
  END IF;

  v_token := encode(gen_random_bytes(12), 'hex');

  LOOP
    v_i := v_i + 1;
    v_protocolo := 'D-' || extract(year FROM now())::int::text || '-' || upper(encode(gen_random_bytes(3), 'hex'));
    BEGIN
      INSERT INTO public.denuncias (
        protocolo,
        consulta_token,
        empresa_id,
        codigo_empresa,
        categoria,
        descricao,
        setor,
        anonima,
        nome_denunciante,
        contato_denunciante
      )
      VALUES (
        v_protocolo,
        v_token,
        v_emp.id,
        v_emp.codigo,
        v_cat,
        v_desc,
        nullif(trim(coalesce(p_setor, '')), ''),
        coalesce(p_anonima, true),
        CASE WHEN coalesce(p_anonima, true) THEN NULL ELSE nullif(trim(coalesce(p_nome, '')), '') END,
        CASE WHEN coalesce(p_anonima, true) THEN NULL ELSE nullif(trim(coalesce(p_contato, '')), '') END
      );
      RETURN QUERY SELECT v_protocolo, v_token;
      RETURN;
    EXCEPTION WHEN unique_violation THEN
      IF v_i >= 5 THEN
        RAISE;
      END IF;
    END;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.submeter_denuncia_publica(text, text, text, text, boolean, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submeter_denuncia_publica(text, text, text, text, boolean, text, text) TO anon, authenticated;

-- 4) DB-04: Tabela de idempotência para webhooks Stripe
CREATE TABLE IF NOT EXISTS public.stripe_events (
  id text PRIMARY KEY,
  event_type text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.stripe_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stripe_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.stripe_events TO service_role;

-- 5) DB-05: Índices adicionais
CREATE INDEX IF NOT EXISTS idx_respostas_empresa_campanha ON public.respostas(empresa_id, campanha_id);
CREATE INDEX IF NOT EXISTS idx_empresas_codigo_lower ON public.empresas(lower(codigo));
CREATE INDEX IF NOT EXISTS idx_campanhas_codigo_lower ON public.campanhas(lower(codigo));