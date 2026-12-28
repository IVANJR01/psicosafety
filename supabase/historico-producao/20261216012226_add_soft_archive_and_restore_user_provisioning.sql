
ALTER TABLE public.empresas
  ADD COLUMN IF NOT EXISTS archived_at timestamptz NULL;

CREATE INDEX IF NOT EXISTS idx_empresas_active
  ON public.empresas(created_at DESC)
  WHERE archived_at IS NULL;

CREATE OR REPLACE FUNCTION public.arquivar_empresa(p_codigo text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_empresa_id uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'permissao_negada_admin' USING ERRCODE = '42501';
  END IF;

  SELECT id INTO v_empresa_id
  FROM public.empresas
  WHERE lower(codigo) = lower(trim(p_codigo))
    AND archived_at IS NULL
  FOR UPDATE;

  IF v_empresa_id IS NULL THEN
    RAISE EXCEPTION 'empresa_nao_encontrada_ou_ja_arquivada' USING ERRCODE = 'P0002';
  END IF;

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
GRANT EXECUTE ON FUNCTION public.arquivar_empresa(text) TO authenticated;

-- Novos usuários: manter o fluxo de aprovação/planos e conceder o papel adequado.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_seed_admin boolean := lower(coalesce(NEW.email, '')) = 'ivanjr.tstconsultoria@gmail.com';
  v_account_type public.account_type;
  v_plan_id uuid;
  v_status public.profile_status;
  v_display_name text;
BEGIN
  v_account_type := COALESCE(
    (NEW.raw_user_meta_data->>'account_type')::public.account_type,
    'empresa_direta'::public.account_type
  );

  IF is_seed_admin THEN
    v_account_type := 'admin'::public.account_type;
  END IF;

  SELECT id INTO v_plan_id
  FROM public.plans
  WHERE tipo = v_account_type AND ativo = true
  ORDER BY preco_mensal ASC
  LIMIT 1;

  IF is_seed_admin OR v_account_type = 'admin'::public.account_type THEN
    v_status := 'active'::public.profile_status;
  ELSE
    v_status := 'pending'::public.profile_status;
  END IF;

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

  IF is_seed_admin OR v_account_type = 'admin'::public.account_type THEN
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

-- Empresas arquivadas deixam de ser resolvidas nos caminhos públicos.
CREATE OR REPLACE FUNCTION public.get_empresa_publica(p_codigo text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_empresa_id uuid;
  v_campanha_id uuid := NULL;
  v_campanha_codigo text := NULL;
  v_scope_mode text := 'all_sectors';
  v_emp public.empresas%ROWTYPE;
  v_setores jsonb;
  v_funcoes jsonb;
BEGIN
  IF p_codigo IS NULL OR length(trim(p_codigo)) = 0 THEN
    RETURN NULL;
  END IF;

  SELECT id INTO v_empresa_id
  FROM public.empresas
  WHERE lower(codigo) = lower(trim(p_codigo))
    AND archived_at IS NULL
  LIMIT 1;

  IF v_empresa_id IS NULL THEN
    SELECT c.empresa_id, c.id, c.codigo, COALESCE(c.scope_mode::text, 'all_sectors')
      INTO v_empresa_id, v_campanha_id, v_campanha_codigo, v_scope_mode
    FROM public.campanhas c
    JOIN public.empresas e ON e.id = c.empresa_id AND e.archived_at IS NULL
    WHERE lower(c.codigo) = lower(trim(p_codigo))
      AND c.ativa = true
      AND (c.fim IS NULL OR c.fim > now())
      AND c.inicio <= now()
    LIMIT 1;

    IF v_empresa_id IS NULL THEN
      RETURN NULL;
    END IF;
  END IF;

  SELECT * INTO v_emp
  FROM public.empresas
  WHERE id = v_empresa_id AND archived_at IS NULL;

  IF v_emp.id IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_campanha_id IS NOT NULL AND v_scope_mode = 'selected_sectors' THEN
    SELECT COALESCE(
      jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome) ORDER BY s.nome),
      '[]'::jsonb
    )
    INTO v_setores
    FROM public.empresa_setores s
    JOIN public.campaign_sectors cs ON cs.setor_id = s.id
    WHERE cs.campaign_id = v_campanha_id;

    SELECT COALESCE(
      jsonb_agg(jsonb_build_object('id', f.id, 'nome', f.nome, 'setor_id', f.setor_id) ORDER BY f.nome),
      '[]'::jsonb
    )
    INTO v_funcoes
    FROM public.empresa_funcoes f
    WHERE f.empresa_id = v_empresa_id
      AND (
        f.setor_id IS NULL OR
        f.setor_id IN (
          SELECT setor_id FROM public.campaign_sectors WHERE campaign_id = v_campanha_id
        )
      );
  ELSE
    SELECT COALESCE(
      jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome) ORDER BY s.nome),
      '[]'::jsonb
    )
    INTO v_setores
    FROM public.empresa_setores s
    WHERE s.empresa_id = v_empresa_id AND s.status = 'active';

    SELECT COALESCE(
      jsonb_agg(jsonb_build_object('id', f.id, 'nome', f.nome, 'setor_id', f.setor_id) ORDER BY f.nome),
      '[]'::jsonb
    )
    INTO v_funcoes
    FROM public.empresa_funcoes f
    WHERE f.empresa_id = v_empresa_id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_emp.id,
    'codigo', v_emp.codigo,
    'nome', v_emp.nome,
    'logo_url', v_emp.logo_url,
    'campanha_codigo', v_campanha_codigo,
    'setores', v_setores,
    'funcoes', v_funcoes
  );
END;
$$;

-- Public submission also excludes archived companies.
CREATE OR REPLACE FUNCTION public.submeter_resposta_publica(
  p_codigo text,
  p_setor text,
  p_funcao text,
  p_answers jsonb,
  p_exp bigint DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_empresa_id uuid;
  v_nome text;
  v_id uuid;
  v_versao_id uuid;
BEGIN
  IF p_exp IS NOT NULL AND p_exp > 0
     AND p_exp < (extract(epoch FROM now()) * 1000)::bigint THEN
    RAISE EXCEPTION 'link_expirado' USING ERRCODE = 'P0001';
  END IF;
  IF p_codigo IS NULL OR length(trim(p_codigo)) = 0 THEN
    RAISE EXCEPTION 'codigo_invalido' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(p_answers) <> 'object' THEN
    RAISE EXCEPTION 'answers_invalidas' USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_versao_id
  FROM public.questionario_versoes
  WHERE vigente = true
  LIMIT 1;
  IF v_versao_id IS NULL THEN
    RAISE EXCEPTION 'versao_questionario_vigente_nao_encontrada' USING ERRCODE = 'P0001';
  END IF;

  SELECT id, nome INTO v_empresa_id, v_nome
  FROM public.empresas
  WHERE lower(codigo) = lower(trim(p_codigo))
    AND archived_at IS NULL
  LIMIT 1;
  IF v_empresa_id IS NULL THEN
    RAISE EXCEPTION 'empresa_nao_encontrada' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.respostas (
    empresa_id, codigo_empresa, nome_empresa, setor, funcao, answers, versao_id
  ) VALUES (
    v_empresa_id, trim(p_codigo), v_nome,
    NULLIF(trim(coalesce(p_setor, '')), ''),
    NULLIF(trim(coalesce(p_funcao, '')), ''),
    p_answers, v_versao_id
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submeter_resposta_publica(text, text, text, jsonb, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submeter_resposta_publica(text, text, text, jsonb, bigint) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.submeter_resposta_assinada(
  p_codigo text,
  p_exp bigint,
  p_sig text,
  p_setor text,
  p_funcao text,
  p_answers jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_secret text;
  v_payload text;
  v_expected text;
  v_empresa_id uuid;
  v_nome text;
  v_id uuid;
  v_versao_id uuid;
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
  IF jsonb_typeof(p_answers) <> 'object' THEN
    RAISE EXCEPTION 'answers_invalidas' USING ERRCODE = 'P0001';
  END IF;

  v_secret := public._get_secret('link_signing_secret');
  v_payload := lower(trim(p_codigo)) || '|' || p_exp::text;
  v_expected := encode(extensions.hmac(v_payload::bytea, v_secret::bytea, 'sha256'), 'hex');
  IF v_expected <> lower(p_sig) THEN
    RAISE EXCEPTION 'assinatura_invalida' USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_versao_id
  FROM public.questionario_versoes
  WHERE vigente = true
  LIMIT 1;
  IF v_versao_id IS NULL THEN
    RAISE EXCEPTION 'versao_questionario_vigente_nao_encontrada' USING ERRCODE = 'P0001';
  END IF;

  SELECT id, nome INTO v_empresa_id, v_nome
  FROM public.empresas
  WHERE lower(codigo) = lower(trim(p_codigo))
    AND archived_at IS NULL
  LIMIT 1;
  IF v_empresa_id IS NULL THEN
    RAISE EXCEPTION 'empresa_nao_encontrada' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.respostas (
    empresa_id, codigo_empresa, nome_empresa, setor, funcao, answers, versao_id
  ) VALUES (
    v_empresa_id, trim(p_codigo), v_nome,
    NULLIF(trim(coalesce(p_setor, '')), ''),
    NULLIF(trim(coalesce(p_funcao, '')), ''),
    p_answers, v_versao_id
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submeter_resposta_assinada(text, bigint, text, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submeter_resposta_assinada(text, bigint, text, text, text, jsonb) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.submeter_resposta_campanha(
  p_codigo text,
  p_setor text,
  p_funcao text,
  p_answers jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_camp record;
  v_empresa record;
  v_id uuid;
  v_versao_id uuid;
  v_setor_norm text := NULLIF(trim(coalesce(p_setor, '')), '');
  v_in_scope boolean;
BEGIN
  IF p_codigo IS NULL OR length(trim(p_codigo)) = 0 THEN
    RAISE EXCEPTION 'codigo_invalido' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(p_answers) <> 'object' THEN
    RAISE EXCEPTION 'answers_invalidas' USING ERRCODE = 'P0001';
  END IF;

  SELECT c.id, c.empresa_id, c.ativa, c.inicio, c.fim,
         COALESCE(c.scope_mode::text, 'all_sectors') AS scope_mode
  INTO v_camp
  FROM public.campanhas c
  JOIN public.empresas e ON e.id = c.empresa_id AND e.archived_at IS NULL
  WHERE lower(c.codigo) = lower(trim(p_codigo))
  LIMIT 1;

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

  SELECT e.codigo, e.nome INTO v_empresa
  FROM public.empresas e
  WHERE e.id = v_camp.empresa_id
    AND e.archived_at IS NULL;

  INSERT INTO public.respostas (
    empresa_id, codigo_empresa, nome_empresa, setor, funcao,
    answers, campanha_id, versao_id
  ) VALUES (
    v_camp.empresa_id, v_empresa.codigo, v_empresa.nome,
    v_setor_norm,
    NULLIF(trim(coalesce(p_funcao, '')), ''),
    p_answers, v_camp.id, v_versao_id
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submeter_resposta_campanha(text, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submeter_resposta_campanha(text, text, text, jsonb) TO anon, authenticated;
