-- ============================================================================
-- MIGRATION CONTROLADA: Versionamento COPSOQ II-Br e Proteção do Instrumento Oficial
-- Data: 2026-12-15
-- ATENÇÃO:
--   1) NÃO ativa `copsoq-ii-br-v1` automaticamente (`vigente = false`).
--   2) Preserva `interno-v1` e todos os registros históricos (`respostas.versao_id`
--      atualizado apenas para novas inserções; históricos permanecem intactos).
--   3) Bloqueia alterações/exclusões de dimensões, perguntas e opções da versão
--      oficial COPSOQ II-Br (CC BY-NC-ND 4.0) e impede mutação retroativa de
--      `versao_id` e `answers` em respostas já gravadas.
-- ============================================================================

-- 1) Garantir estrutura e integridade de `questionario_versoes` e vínculos `versao_id`
CREATE TABLE IF NOT EXISTS public.questionario_versoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL,
  nome text NOT NULL,
  descricao text NULL,
  vigente boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Pré-checagem de duplicidades antes de criar índices únicos no remoto
DO $$
DECLARE
  v_dup_codigo text;
  v_qtd_vigentes int;
BEGIN
  SELECT codigo INTO v_dup_codigo
  FROM public.questionario_versoes
  GROUP BY codigo
  HAVING count(*) > 1
  LIMIT 1;

  IF v_dup_codigo IS NOT NULL THEN
    RAISE EXCEPTION 'duplicidade_codigo_questionario_versoes: existem múltiplas linhas para codigo = %', v_dup_codigo
      USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*) INTO v_qtd_vigentes
  FROM public.questionario_versoes
  WHERE vigente = true;

  IF v_qtd_vigentes > 1 THEN
    RAISE EXCEPTION 'multiplas_versoes_vigentes: existem % linhas com vigente = true em questionario_versoes', v_qtd_vigentes
      USING ERRCODE = 'P0001';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_questionario_versoes_codigo
  ON public.questionario_versoes (codigo);

-- Garante que no máximo UMA versão esteja vigente por vez
CREATE UNIQUE INDEX IF NOT EXISTS uq_questionario_versoes_unica_vigente
  ON public.questionario_versoes (vigente)
  WHERE vigente = true;

ALTER TABLE public.questionario_dimensoes
  ADD COLUMN IF NOT EXISTS versao_id uuid NULL
    REFERENCES public.questionario_versoes(id) ON DELETE RESTRICT;

ALTER TABLE public.respostas
  ADD COLUMN IF NOT EXISTS versao_id uuid NULL
    REFERENCES public.questionario_versoes(id) ON DELETE RESTRICT;

-- Garante explicitamente que FKs já existentes no remoto não usem CASCADE/SET NULL
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'respostas_versao_id_fkey'
      AND conrelid = 'public.respostas'::regclass
      AND confdeltype IN ('c', 'n', 'd')
  ) THEN
    ALTER TABLE public.respostas DROP CONSTRAINT respostas_versao_id_fkey;
    ALTER TABLE public.respostas
      ADD CONSTRAINT respostas_versao_id_fkey
      FOREIGN KEY (versao_id) REFERENCES public.questionario_versoes(id) ON DELETE RESTRICT;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'questionario_dimensoes_versao_id_fkey'
      AND conrelid = 'public.questionario_dimensoes'::regclass
      AND confdeltype IN ('c', 'n', 'd')
  ) THEN
    ALTER TABLE public.questionario_dimensoes DROP CONSTRAINT questionario_dimensoes_versao_id_fkey;
    ALTER TABLE public.questionario_dimensoes
      ADD CONSTRAINT questionario_dimensoes_versao_id_fkey
      FOREIGN KEY (versao_id) REFERENCES public.questionario_versoes(id) ON DELETE RESTRICT;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_questionario_dimensoes_versao
  ON public.questionario_dimensoes (versao_id);

CREATE INDEX IF NOT EXISTS idx_respostas_versao
  ON public.respostas (versao_id);

-- Políticas RLS de `questionario_versoes`
ALTER TABLE public.questionario_versoes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Leitura publica versoes questionario" ON public.questionario_versoes;
CREATE POLICY "Leitura publica versoes questionario"
  ON public.questionario_versoes
  FOR SELECT TO public
  USING (true);

DROP POLICY IF EXISTS "Admins gerenciam versoes questionario" ON public.questionario_versoes;
CREATE POLICY "Admins gerenciam versoes questionario"
  ON public.questionario_versoes
  FOR ALL TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'::app_role))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'::app_role));

GRANT SELECT ON public.questionario_versoes TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.questionario_versoes TO authenticated;

-- 2) Cadastro idempotente das versões (preservando vigente atual; copsoq-ii-br-v1 entra INATIVA)
INSERT INTO public.questionario_versoes (codigo, nome, descricao, vigente)
VALUES (
  'interno-v1',
  'Instrumento Interno PSICOSAFETY (v1)',
  'Questionário psicossocial interno v1 (escala 1 a 5). Mantido para histórico e campanhas legadas.',
  NOT EXISTS (SELECT 1 FROM public.questionario_versoes WHERE vigente = true)
)
ON CONFLICT (codigo) DO UPDATE
SET nome = EXCLUDED.nome,
    descricao = COALESCE(public.questionario_versoes.descricao, EXCLUDED.descricao);

INSERT INTO public.questionario_versoes (codigo, nome, descricao, vigente)
VALUES (
  'copsoq-ii-br-v1',
  'COPSOQ II-Br (versão curta brasileira)',
  'Copenhagen Psychosocial Questionnaire II – versão curta brasileira (40 itens / 23 dimensões / 7 domínios). Gonçalves (2019), Gonçalves et al. (2021) e Sato et al. (2026). Uso gratuito sob licença CC BY-NC-ND 4.0.',
  false
)
ON CONFLICT (codigo) DO UPDATE
SET nome = EXCLUDED.nome,
    descricao = EXCLUDED.descricao;
    -- Propositalmente NÃO sobrescreve `vigente`: a ativação deve ser autorizada em etapa própria.

-- 3) Proteção contra exclusão/alteração de código das versões registradas
CREATE OR REPLACE FUNCTION public.trg_proteger_questionario_versoes()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.codigo IN ('interno-v1', 'copsoq-ii-br-v1') THEN
      RAISE EXCEPTION 'versao_protegida_nao_excluivel' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.respostas WHERE versao_id = OLD.id LIMIT 1)
       OR EXISTS (SELECT 1 FROM public.questionario_dimensoes WHERE versao_id = OLD.id LIMIT 1) THEN
      RAISE EXCEPTION 'versao_em_uso_nao_excluivel' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.codigo IN ('interno-v1', 'copsoq-ii-br-v1') AND NEW.codigo IS DISTINCT FROM OLD.codigo THEN
      RAISE EXCEPTION 'codigo_versao_imutavel' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_proteger_questionario_versoes() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_questionario_versoes_protecao ON public.questionario_versoes;
CREATE TRIGGER trg_questionario_versoes_protecao
  BEFORE UPDATE OR DELETE ON public.questionario_versoes
  FOR EACH ROW EXECUTE FUNCTION public.trg_proteger_questionario_versoes();

-- 4) Imutabilidade da estrutura oficial COPSOQ II-Br (`copsoq-ii-br-v1`) no banco
-- Impede inserção, edição (incluindo tentativa de aplicar escala 1..5) ou exclusão
-- em `questionario_dimensoes`, `questionario_perguntas` e `questionario_opcoes`.
CREATE OR REPLACE FUNCTION public.trg_bloquear_mutacao_copsoq_oficial()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_versao_ids uuid[] := ARRAY[]::uuid[];
  v_vid uuid;
  v_codigo text;
BEGIN
  IF TG_TABLE_NAME = 'questionario_dimensoes' THEN
    IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.versao_id IS NOT NULL THEN
      v_versao_ids := array_append(v_versao_ids, NEW.versao_id);
    END IF;
    IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.versao_id IS NOT NULL THEN
      v_versao_ids := array_append(v_versao_ids, OLD.versao_id);
    END IF;
  ELSIF TG_TABLE_NAME = 'questionario_perguntas' THEN
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      SELECT d.versao_id INTO v_vid FROM public.questionario_dimensoes d WHERE d.id = NEW.dimensao_id;
      IF v_vid IS NOT NULL THEN v_versao_ids := array_append(v_versao_ids, v_vid); END IF;
    END IF;
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
      SELECT d.versao_id INTO v_vid FROM public.questionario_dimensoes d WHERE d.id = OLD.dimensao_id;
      IF v_vid IS NOT NULL THEN v_versao_ids := array_append(v_versao_ids, v_vid); END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'questionario_opcoes' THEN
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      SELECT d.versao_id INTO v_vid
      FROM public.questionario_perguntas p
      JOIN public.questionario_dimensoes d ON d.id = p.dimensao_id
      WHERE p.id = NEW.pergunta_id;
      IF v_vid IS NOT NULL THEN v_versao_ids := array_append(v_versao_ids, v_vid); END IF;
    END IF;
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
      SELECT d.versao_id INTO v_vid
      FROM public.questionario_perguntas p
      JOIN public.questionario_dimensoes d ON d.id = p.dimensao_id
      WHERE p.id = OLD.pergunta_id;
      IF v_vid IS NOT NULL THEN v_versao_ids := array_append(v_versao_ids, v_vid); END IF;
    END IF;
  END IF;

  IF array_length(v_versao_ids, 1) IS NOT NULL THEN
    SELECT codigo INTO v_codigo
    FROM public.questionario_versoes
    WHERE id = ANY(v_versao_ids)
      AND codigo = 'copsoq-ii-br-v1'
    LIMIT 1;

    IF v_codigo = 'copsoq-ii-br-v1' THEN
      RAISE EXCEPTION 'versao_oficial_imutavel: o instrumento COPSOQ II-Br (copsoq-ii-br-v1) é protegido sob licença CC BY-NC-ND 4.0 e não permite alteração de dimensões, enunciados, escalas ou exclusões.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_dimensoes_proteger_copsoq_oficial ON public.questionario_dimensoes;
REVOKE ALL ON FUNCTION public.trg_bloquear_mutacao_copsoq_oficial() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_dimensoes_proteger_copsoq_oficial
  BEFORE INSERT OR UPDATE OR DELETE ON public.questionario_dimensoes
  FOR EACH ROW EXECUTE FUNCTION public.trg_bloquear_mutacao_copsoq_oficial();

DROP TRIGGER IF EXISTS trg_perguntas_proteger_copsoq_oficial ON public.questionario_perguntas;
CREATE TRIGGER trg_perguntas_proteger_copsoq_oficial
  BEFORE INSERT OR UPDATE OR DELETE ON public.questionario_perguntas
  FOR EACH ROW EXECUTE FUNCTION public.trg_bloquear_mutacao_copsoq_oficial();

DROP TRIGGER IF EXISTS trg_opcoes_proteger_copsoq_oficial ON public.questionario_opcoes;
CREATE TRIGGER trg_opcoes_proteger_copsoq_oficial
  BEFORE INSERT OR UPDATE OR DELETE ON public.questionario_opcoes
  FOR EACH ROW EXECUTE FUNCTION public.trg_bloquear_mutacao_copsoq_oficial();

-- 5) Preservação histórica em `public.respostas`:
-- Respostas já gravadas não podem ter `versao_id` nem `answers` alterados
-- (mantém intactos os registros `interno-v1` e registros históricos `versao_id IS NULL`).
CREATE OR REPLACE FUNCTION public.trg_respostas_preservar_versao_e_respostas()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.versao_id IS DISTINCT FROM OLD.versao_id THEN
    RAISE EXCEPTION 'versao_resposta_imutavel: não é permitido alterar a versão de uma resposta já registrada.'
      USING ERRCODE = 'P0001';
  END IF;

  IF NEW.answers IS DISTINCT FROM OLD.answers THEN
    RAISE EXCEPTION 'answers_resposta_imutavel: não é permitido converter ou reescrever pontuações históricas de respostas já registradas.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_respostas_preservar_historico ON public.respostas;
REVOKE ALL ON FUNCTION public.trg_respostas_preservar_versao_e_respostas() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_respostas_preservar_historico
  BEFORE UPDATE OF versao_id, answers ON public.respostas
  FOR EACH ROW EXECUTE FUNCTION public.trg_respostas_preservar_versao_e_respostas();

-- 6) Função auxiliar de validação e resolução da versão na gravação de respostas
CREATE OR REPLACE FUNCTION public._resolver_versao_submissao(
  p_versao_id uuid,
  p_answers jsonb,
  p_exigir_versao boolean DEFAULT true
)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_versao record;
  v_tem_oficial boolean := false;
  v_tem_legado boolean := false;
BEGIN
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object' THEN
    RAISE EXCEPTION 'answers_invalidas' USING ERRCODE = 'P0001';
  END IF;

  IF p_versao_id IS NOT NULL THEN
    SELECT id, codigo
      INTO v_versao
    FROM public.questionario_versoes
    WHERE id = p_versao_id
    LIMIT 1;

    IF v_versao.id IS NULL THEN
      RAISE EXCEPTION 'versao_invalida' USING ERRCODE = 'P0001';
    END IF;
  ELSIF p_exigir_versao THEN
    SELECT id, codigo
      INTO v_versao
    FROM public.questionario_versoes
    WHERE vigente = true
    LIMIT 1;

    IF v_versao.id IS NULL THEN
      RAISE EXCEPTION 'versao_vigente_nao_configurada' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    -- Importação administrativa sem `p_versao_id`: preserva histórico sem versão (`NULL`)
    RETURN NULL;
  END IF;

  SELECT
    EXISTS (
      SELECT 1
      FROM jsonb_object_keys(p_answers) AS k
      WHERE k IN (
        '1A','1B','2A','2B','3A','3B',
        '4A','4B','5A','5B','6A','6B','7A','7B',
        '8A','8B','9A','9B','10A','10B','11A','11B','12A','12B',
        '13','14A','14B',
        '15A','15B','16A','16B',
        '17','18A','18B','19A','19B',
        '20','21','22','23'
      )
    ),
    EXISTS (
      SELECT 1
      FROM jsonb_object_keys(p_answers) AS k
      WHERE k ~* '^(d[0-9]+|a[0-9]+|r[0-9]+|i[0-9]+|s[0-9]+|o[0-9]+|p[0-9]+|of[0-9]+|q[0-9]+)$'
    )
  INTO v_tem_oficial, v_tem_legado;

  IF v_versao.codigo = 'copsoq-ii-br-v1' AND v_tem_legado THEN
    RAISE EXCEPTION 'respostas_incompativeis_com_versao' USING ERRCODE = 'P0001';
  END IF;

  IF v_versao.codigo = 'interno-v1' AND v_tem_oficial THEN
    RAISE EXCEPTION 'respostas_incompativeis_com_versao' USING ERRCODE = 'P0001';
  END IF;

  IF p_exigir_versao AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys(p_answers) LIMIT 1) THEN
    RAISE EXCEPTION 'answers_invalidas' USING ERRCODE = 'P0001';
  END IF;

  RETURN v_versao.id;
END;
$$;

REVOKE ALL ON FUNCTION public._resolver_versao_submissao(uuid, jsonb, boolean) FROM PUBLIC, anon, authenticated;

-- 7) Atualização das 4 RPCs de submissão e importação para gravar `versao_id` explicitamente

-- 7.1) submeter_resposta_campanha
DROP FUNCTION IF EXISTS public.submeter_resposta_campanha(text, text, text, jsonb);
CREATE OR REPLACE FUNCTION public.submeter_resposta_campanha(
  p_codigo text,
  p_setor text,
  p_funcao text,
  p_answers jsonb,
  p_versao_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_camp record;
  v_empresa record;
  v_versao_id uuid;
  v_id uuid;
  v_setor_norm text := NULLIF(trim(coalesce(p_setor, '')), '');
  v_in_scope boolean;
BEGIN
  IF p_codigo IS NULL OR length(trim(p_codigo)) = 0 THEN
    RAISE EXCEPTION 'codigo_invalido' USING ERRCODE = 'P0001';
  END IF;

  v_versao_id := public._resolver_versao_submissao(p_versao_id, p_answers, true);

  SELECT c.id, c.empresa_id, c.ativa, c.inicio, c.fim, COALESCE(c.scope_mode::text, 'all_sectors') AS scope_mode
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

  SELECT codigo, nome INTO v_empresa FROM public.empresas WHERE id = v_camp.empresa_id;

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

REVOKE ALL ON FUNCTION public.submeter_resposta_campanha(text, text, text, jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submeter_resposta_campanha(text, text, text, jsonb, uuid) TO anon, authenticated;

-- 7.2) submeter_resposta_assinada
DROP FUNCTION IF EXISTS public.submeter_resposta_assinada(text, bigint, text, text, text, jsonb);
CREATE OR REPLACE FUNCTION public.submeter_resposta_assinada(
  p_codigo text,
  p_exp bigint,
  p_sig text,
  p_setor text,
  p_funcao text,
  p_answers jsonb,
  p_versao_id uuid DEFAULT NULL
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
  v_versao_id uuid;
  v_id uuid;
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

  v_versao_id := public._resolver_versao_submissao(p_versao_id, p_answers, true);

  v_secret := public._get_secret('link_signing_secret');
  v_payload := lower(trim(p_codigo)) || '|' || p_exp::text;
  v_expected := encode(extensions.hmac(v_payload::bytea, v_secret::bytea, 'sha256'), 'hex');

  IF v_expected <> lower(p_sig) THEN
    RAISE EXCEPTION 'assinatura_invalida' USING ERRCODE = 'P0001';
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

REVOKE ALL ON FUNCTION public.submeter_resposta_assinada(text, bigint, text, text, text, jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submeter_resposta_assinada(text, bigint, text, text, text, jsonb, uuid) TO anon, authenticated;

-- 7.3) submeter_resposta_publica
DROP FUNCTION IF EXISTS public.submeter_resposta_publica(text, text, text, jsonb, bigint);
CREATE OR REPLACE FUNCTION public.submeter_resposta_publica(
  p_codigo text,
  p_setor text,
  p_funcao text,
  p_answers jsonb,
  p_exp bigint DEFAULT NULL,
  p_versao_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_empresa_id uuid;
  v_nome text;
  v_versao_id uuid;
  v_id uuid;
BEGIN
  IF p_exp IS NOT NULL AND p_exp > 0 AND (p_exp < (extract(epoch from now()) * 1000)::bigint) THEN
    RAISE EXCEPTION 'link_expirado' USING ERRCODE = 'P0001';
  END IF;

  IF p_codigo IS NULL OR length(trim(p_codigo)) = 0 THEN
    RAISE EXCEPTION 'codigo_invalido' USING ERRCODE = 'P0001';
  END IF;

  v_versao_id := public._resolver_versao_submissao(p_versao_id, p_answers, true);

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

REVOKE ALL ON FUNCTION public.submeter_resposta_publica(text, text, text, jsonb, bigint, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submeter_resposta_publica(text, text, text, jsonb, bigint, uuid) TO anon, authenticated;

-- 7.4) inserir_resposta_admin (fluxo autenticado admin de importação)
DROP FUNCTION IF EXISTS public.inserir_resposta_admin(text, text, text, jsonb, timestamptz);
CREATE OR REPLACE FUNCTION public.inserir_resposta_admin(
  p_codigo text,
  p_setor text,
  p_funcao text,
  p_answers jsonb,
  p_created_at timestamptz DEFAULT NULL,
  p_versao_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_empresa_id uuid;
  v_nome text;
  v_versao_id uuid;
  v_id uuid;
  v_when timestamptz := COALESCE(p_created_at, now());
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'permissao_negada' USING ERRCODE = 'P0001';
  END IF;

  v_versao_id := public._resolver_versao_submissao(p_versao_id, p_answers, false);

  SELECT id, nome INTO v_empresa_id, v_nome
  FROM public.empresas
  WHERE lower(codigo) = lower(trim(p_codigo))
  LIMIT 1;

  IF v_empresa_id IS NULL THEN
    RAISE EXCEPTION 'empresa_nao_encontrada' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.respostas (
    empresa_id, codigo_empresa, nome_empresa, setor, funcao, answers, created_at, versao_id
  ) VALUES (
    v_empresa_id,
    trim(p_codigo),
    v_nome,
    NULLIF(trim(coalesce(p_setor, '')), ''),
    NULLIF(trim(coalesce(p_funcao, '')), ''),
    p_answers,
    v_when,
    v_versao_id
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.inserir_resposta_admin(text, text, text, jsonb, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inserir_resposta_admin(text, text, text, jsonb, timestamptz, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
