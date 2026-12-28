
CREATE TABLE IF NOT EXISTS public.questionario_versoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE,
  nome text NOT NULL,
  descricao text,
  vigente boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.questionario_versoes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone reads questionario_versoes" ON public.questionario_versoes;
CREATE POLICY "Anyone reads questionario_versoes"
  ON public.questionario_versoes FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "Admins manage questionario_versoes" ON public.questionario_versoes;
CREATE POLICY "Admins manage questionario_versoes"
  ON public.questionario_versoes FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE UNIQUE INDEX IF NOT EXISTS questionario_versoes_uma_vigente_uidx
  ON public.questionario_versoes(vigente) WHERE vigente = true;

ALTER TABLE public.questionario_dimensoes
  ADD COLUMN IF NOT EXISTS versao_id uuid NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'questionario_dimensoes_versao_id_fkey'
      AND conrelid = 'public.questionario_dimensoes'::regclass
  ) THEN
    ALTER TABLE public.questionario_dimensoes
      ADD CONSTRAINT questionario_dimensoes_versao_id_fkey
      FOREIGN KEY (versao_id) REFERENCES public.questionario_versoes(id)
      ON DELETE RESTRICT;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_questionario_dimensoes_versao
  ON public.questionario_dimensoes(versao_id);

ALTER TABLE public.respostas
  ADD COLUMN IF NOT EXISTS versao_id uuid NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'respostas_versao_id_fkey'
      AND conrelid = 'public.respostas'::regclass
  ) THEN
    ALTER TABLE public.respostas
      ADD CONSTRAINT respostas_versao_id_fkey
      FOREIGN KEY (versao_id) REFERENCES public.questionario_versoes(id)
      ON DELETE RESTRICT;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_respostas_versao
  ON public.respostas(versao_id);

-- Registra a versão inicial para o questionário seed existente.
INSERT INTO public.questionario_versoes (codigo, nome, descricao, vigente)
VALUES (
  'PSICOSAFETY-2026-01',
  'Instrumento PsicoSafety — versão inicial',
  'Versão inicial do instrumento próprio PsicoSafety, estruturado nos seis domínios atualmente cadastrados. Não equivale ao COPSOQ III nem ao COPSOQBR validado.',
  true
)
ON CONFLICT (codigo) DO UPDATE
SET nome = EXCLUDED.nome,
    descricao = EXCLUDED.descricao
RETURNING id;

-- Se esta versão é a inicial vigente, associa somente dimensões atualmente sem versão.
UPDATE public.questionario_dimensoes d
SET versao_id = v.id
FROM public.questionario_versoes v
WHERE v.codigo = 'PSICOSAFETY-2026-01'
  AND d.versao_id IS NULL;

-- O envio público sempre grava a versão vigente no momento da coleta.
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
     AND p_exp < (extract(epoch from now()) * 1000)::bigint THEN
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
  LIMIT 1;

  IF v_empresa_id IS NULL THEN
    RAISE EXCEPTION 'empresa_nao_encontrada' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.respostas (
    empresa_id, codigo_empresa, nome_empresa, setor, funcao, answers, versao_id
  ) VALUES (
    v_empresa_id,
    trim(p_codigo),
    v_nome,
    NULLIF(trim(coalesce(p_setor, '')), ''),
    NULLIF(trim(coalesce(p_funcao, '')), ''),
    p_answers,
    v_versao_id
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submeter_resposta_publica(text, text, text, jsonb, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submeter_resposta_publica(text, text, text, jsonb, bigint) TO anon, authenticated;

-- O link assinado mantém a validação HMAC e também congela a versão vigente.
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
  IF p_exp < (extract(epoch from now()) * 1000)::bigint THEN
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
    p_answers,
    v_versao_id
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submeter_resposta_assinada(text, bigint, text, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submeter_resposta_assinada(text, bigint, text, text, text, jsonb) TO anon, authenticated;

-- Campanhas seguem validando vigência e escopo de setores; adiciona somente a versão.
CREATE OR REPLACE FUNCTION public.submeter_resposta_campanha(
  p_codigo text,
  p_setor text,
  p_funcao text,
  p_answers jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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

  SELECT codigo, nome INTO v_empresa
  FROM public.empresas
  WHERE id = v_camp.empresa_id;

  INSERT INTO public.respostas (
    empresa_id, codigo_empresa, nome_empresa, setor, funcao, answers, campanha_id, versao_id
  ) VALUES (
    v_camp.empresa_id,
    v_empresa.codigo,
    v_empresa.nome,
    v_setor_norm,
    NULLIF(trim(coalesce(p_funcao, '')), ''),
    p_answers,
    v_camp.id,
    v_versao_id
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.submeter_resposta_campanha(text, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submeter_resposta_campanha(text, text, text, jsonb) TO anon, authenticated;
