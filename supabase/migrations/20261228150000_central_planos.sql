-- CENTRAL DE PLANOS E STRIPE — dados comerciais editáveis, regras e auditoria.
--
-- Depende de 20261228120000_stripe_fase2_assinaturas.sql (plan_stripe_prices,
-- assinaturas).
--
-- O que esta migration FAZ:
--   * plans ganha descricao, recursos, destaque e updated_at, com limites de
--     valor (CHECK). Os dados atuais já cumprem todos os limites.
--   * plan_auditoria: um registro por campo alterado (usuário, plano, campo,
--     valor anterior, valor novo, data/hora, origem). Nenhum segredo é gravado.
--   * Regras no banco (valem para QUALQUER caminho, inclusive a política
--     "Admins manage plans", que permite gravar direto do navegador):
--       - o preço exibido não pode divergir do Price ativo vinculado no Stripe;
--       - o tipo não muda se houver perfil ou assinatura usando o plano;
--       - não se desativa o último plano ativo do catálogo;
--       - só um plano em destaque em todo o catálogo.
--   * Catálogo comercial único: plans.tipo passa a aceitar NULL, que quer
--     dizer "vale para qualquer tipo de conta". Os planos antigos mantêm o
--     tipo que têm (histórico); o tipo da conta não decide o plano.
--   * Gatilhos de auditoria em plans e plan_stripe_prices.
--   * Três funções chamadas só pelo servidor (service_role), que revalidam o
--     papel admin do usuário e registram quem fez a alteração.
--
-- O que NÃO FAZ: não altera perfis, empresas, respostas, avaliações,
-- relatórios, assinaturas nem acesso; não remove a política existente.

-- ---------------------------------------------------------------------------
-- Campos comerciais
-- ---------------------------------------------------------------------------
ALTER TABLE public.plans
  ADD COLUMN IF NOT EXISTS descricao text,
  ADD COLUMN IF NOT EXISTS recursos text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS destaque boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plans_valores_validos') THEN
    ALTER TABLE public.plans ADD CONSTRAINT plans_valores_validos CHECK (
      preco_mensal >= 0
      AND max_empresas BETWEEN 1 AND 1000000
      AND max_avaliacoes BETWEEN 1 AND 10000000
      AND char_length(btrim(nome)) BETWEEN 2 AND 80
      AND (descricao IS NULL OR char_length(descricao) <= 500)
      AND cardinality(recursos) <= 12
    );
  END IF;
END $$;

-- Catálogo único: o tipo deixa de ser obrigatório (NULL = qualquer conta).
ALTER TABLE public.plans ALTER COLUMN tipo DROP NOT NULL;

-- Um único destaque em todo o catálogo (substitui o "um por tipo").
DROP INDEX IF EXISTS public.plans_um_destaque_por_tipo;
CREATE UNIQUE INDEX IF NOT EXISTS plans_um_destaque ON public.plans ((true)) WHERE destaque;

-- ---------------------------------------------------------------------------
-- Auditoria
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plan_auditoria (
  id bigserial PRIMARY KEY,
  -- Sem FK de propósito: o histórico sobrevive mesmo que o plano deixe de existir.
  plan_id uuid NOT NULL,
  plan_nome text,
  usuario_id uuid,
  usuario_email text,
  campo text NOT NULL,
  valor_anterior text,
  valor_novo text,
  origem text NOT NULL DEFAULT 'direto',
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS plan_auditoria_plano_idx ON public.plan_auditoria (plan_id, criado_em DESC);

ALTER TABLE public.plan_auditoria ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin le auditoria de planos" ON public.plan_auditoria;
CREATE POLICY "Admin le auditoria de planos"
  ON public.plan_auditoria FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

REVOKE ALL ON public.plan_auditoria FROM anon;

-- Quem está alterando: o usuário logado (auth.uid) ou, quando o servidor
-- grava com service_role, o usuário que ele informou em psicosafety.usuario.
CREATE OR REPLACE FUNCTION public._plan_auditoria_usuario()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT coalesce(auth.uid(), nullif(current_setting('psicosafety.usuario', true), '')::uuid)
$$;

CREATE OR REPLACE FUNCTION public._plan_auditar(
  _plan_id uuid, _plan_nome text, _campo text, _antes text, _depois text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := public._plan_auditoria_usuario();
BEGIN
  IF _antes IS NOT DISTINCT FROM _depois THEN
    RETURN;
  END IF;
  INSERT INTO public.plan_auditoria (plan_id, plan_nome, usuario_id, usuario_email, campo, valor_anterior, valor_novo, origem)
  VALUES (
    _plan_id, _plan_nome, _uid,
    (SELECT email FROM public.profiles WHERE user_id = _uid LIMIT 1),
    _campo, _antes, _depois,
    coalesce(nullif(current_setting('psicosafety.origem', true), ''), 'direto')
  );
END $$;

REVOKE ALL ON FUNCTION public._plan_auditar(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._plan_auditoria_usuario() FROM PUBLIC, anon;

-- ---------------------------------------------------------------------------
-- Regras de consistência (antes de gravar)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.plans_regras()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _centavos integer;
BEGIN
  NEW.updated_at := now();
  NEW.nome := btrim(NEW.nome);

  IF TG_OP = 'UPDATE' AND NEW.tipo IS DISTINCT FROM OLD.tipo THEN
    IF EXISTS (SELECT 1 FROM public.profiles WHERE plan_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.assinaturas WHERE plan_id = OLD.id) THEN
      RAISE EXCEPTION 'PLANO_EM_USO: o tipo não pode mudar porque há contas ou assinaturas neste plano.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Catálogo único: nunca ficar sem nenhum plano ativo. A trava serializa
  -- duas desativações simultâneas (cada uma veria a outra como ativa).
  IF TG_OP = 'UPDATE' AND OLD.ativo AND NOT NEW.ativo THEN
    PERFORM pg_advisory_xact_lock(hashtext('plans_ultimo_ativo'));
    IF NOT EXISTS (
      SELECT 1 FROM public.plans WHERE ativo AND id <> OLD.id
    ) THEN
      RAISE EXCEPTION 'ULTIMO_PLANO_ATIVO: este é o único plano ativo do catálogo; ative outro antes.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.preco_mensal IS DISTINCT FROM OLD.preco_mensal THEN
    _centavos := round(NEW.preco_mensal * 100);
    IF EXISTS (
      SELECT 1 FROM public.plan_stripe_prices
      WHERE plan_id = OLD.id AND ativo AND valor_centavos <> _centavos
    ) THEN
      RAISE EXCEPTION 'PRECO_DIVERGE_DO_STRIPE: o plano tem um Price ativo no Stripe com outro valor. Use "Alterar preço no Stripe".'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Um destaque em todo o catálogo: marcar este desmarca os demais (auditado).
  IF NEW.destaque AND (TG_OP = 'INSERT' OR NOT OLD.destaque) THEN
    UPDATE public.plans SET destaque = false
    WHERE destaque AND id <> NEW.id;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS plans_regras ON public.plans;
CREATE TRIGGER plans_regras BEFORE INSERT OR UPDATE ON public.plans
  FOR EACH ROW EXECUTE FUNCTION public.plans_regras();

-- ---------------------------------------------------------------------------
-- Auditoria de plans (depois de gravar)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.plans_auditar()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public._plan_auditar(NEW.id, NEW.nome, 'criado', NULL, NEW.nome);
    RETURN NEW;
  END IF;
  PERFORM public._plan_auditar(NEW.id, NEW.nome, 'nome', OLD.nome, NEW.nome);
  PERFORM public._plan_auditar(NEW.id, NEW.nome, 'tipo', OLD.tipo::text, NEW.tipo::text);
  PERFORM public._plan_auditar(NEW.id, NEW.nome, 'preco_mensal', OLD.preco_mensal::text, NEW.preco_mensal::text);
  PERFORM public._plan_auditar(NEW.id, NEW.nome, 'max_empresas', OLD.max_empresas::text, NEW.max_empresas::text);
  PERFORM public._plan_auditar(NEW.id, NEW.nome, 'max_avaliacoes', OLD.max_avaliacoes::text, NEW.max_avaliacoes::text);
  PERFORM public._plan_auditar(NEW.id, NEW.nome, 'ativo', OLD.ativo::text, NEW.ativo::text);
  PERFORM public._plan_auditar(NEW.id, NEW.nome, 'destaque', OLD.destaque::text, NEW.destaque::text);
  PERFORM public._plan_auditar(NEW.id, NEW.nome, 'descricao', OLD.descricao, NEW.descricao);
  PERFORM public._plan_auditar(NEW.id, NEW.nome, 'recursos', array_to_string(OLD.recursos, ' | '), array_to_string(NEW.recursos, ' | '));
  PERFORM public._plan_auditar(NEW.id, NEW.nome, 'stripe_price_id (legado)', OLD.stripe_price_id, NEW.stripe_price_id);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS plans_auditar ON public.plans;
CREATE TRIGGER plans_auditar AFTER INSERT OR UPDATE ON public.plans
  FOR EACH ROW EXECUTE FUNCTION public.plans_auditar();

-- ---------------------------------------------------------------------------
-- Auditoria dos vínculos com o Stripe
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.plan_stripe_prices_auditar()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _nome text := (SELECT nome FROM public.plans WHERE id = NEW.plan_id);
  _desc text := NEW.stripe_price_id || ' · ' || NEW.stripe_product_id || ' · '
                || NEW.valor_centavos || ' centavos/' || NEW.intervalo;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.ativo THEN
    PERFORM public._plan_auditar(NEW.plan_id, _nome, 'stripe_price (' || NEW.modo || ')', NULL, _desc);
  ELSIF TG_OP = 'UPDATE' AND OLD.ativo AND NOT NEW.ativo THEN
    PERFORM public._plan_auditar(NEW.plan_id, _nome, 'stripe_price (' || NEW.modo || ')', _desc, 'desvinculado (mantido no histórico)');
  ELSIF TG_OP = 'UPDATE' AND NOT OLD.ativo AND NEW.ativo THEN
    PERFORM public._plan_auditar(NEW.plan_id, _nome, 'stripe_price (' || NEW.modo || ')', 'desvinculado', _desc);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS plan_stripe_prices_auditar ON public.plan_stripe_prices;
CREATE TRIGGER plan_stripe_prices_auditar AFTER INSERT OR UPDATE ON public.plan_stripe_prices
  FOR EACH ROW EXECUTE FUNCTION public.plan_stripe_prices_auditar();

REVOKE ALL ON FUNCTION public.plans_regras() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.plans_auditar() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.plan_stripe_prices_auditar() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Funções do servidor (service_role). Revalidam o papel admin.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._exigir_admin_plano(_usuario uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF _usuario IS NULL OR NOT public.has_role(_usuario, 'admin'::app_role) THEN
    RAISE EXCEPTION 'NAO_AUTORIZADO: restrito ao perfil Administrador.' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('psicosafety.usuario', _usuario::text, true);
END $$;

REVOKE ALL ON FUNCTION public._exigir_admin_plano(uuid) FROM PUBLIC, anon, authenticated;

-- Edita só os campos presentes em _dados. As regras e a auditoria são dos gatilhos.
CREATE OR REPLACE FUNCTION public.admin_editar_plano(_usuario uuid, _plan_id uuid, _dados jsonb)
RETURNS public.plans
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _p public.plans;
BEGIN
  PERFORM public._exigir_admin_plano(_usuario);
  PERFORM set_config('psicosafety.origem', 'central_planos', true);

  SELECT * INTO _p FROM public.plans WHERE id = _plan_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PLANO_NAO_ENCONTRADO' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.plans SET
    nome           = CASE WHEN _dados ? 'nome' THEN _dados->>'nome' ELSE nome END,
    tipo           = CASE WHEN _dados ? 'tipo' THEN (_dados->>'tipo')::account_type ELSE tipo END,
    preco_mensal   = CASE WHEN _dados ? 'preco_mensal' THEN (_dados->>'preco_mensal')::numeric ELSE preco_mensal END,
    max_empresas   = CASE WHEN _dados ? 'max_empresas' THEN (_dados->>'max_empresas')::integer ELSE max_empresas END,
    max_avaliacoes = CASE WHEN _dados ? 'max_avaliacoes' THEN (_dados->>'max_avaliacoes')::integer ELSE max_avaliacoes END,
    ativo          = CASE WHEN _dados ? 'ativo' THEN (_dados->>'ativo')::boolean ELSE ativo END,
    destaque       = CASE WHEN _dados ? 'destaque' THEN (_dados->>'destaque')::boolean ELSE destaque END,
    descricao      = CASE WHEN _dados ? 'descricao' THEN nullif(btrim(_dados->>'descricao'), '') ELSE descricao END,
    recursos       = CASE WHEN _dados ? 'recursos'
                       THEN ARRAY(SELECT jsonb_array_elements_text(_dados->'recursos'))
                       ELSE recursos END
  WHERE id = _plan_id
  RETURNING * INTO _p;

  RETURN _p;
END $$;

-- Liga um Price do Stripe (já conferido pelo servidor no próprio Stripe) ao
-- plano. O Price anterior do mesmo modo é desativado, nunca apagado: as
-- assinaturas existentes continuam nele e o webhook ainda o reconhece.
CREATE OR REPLACE FUNCTION public.admin_vincular_preco_stripe(
  _usuario uuid,
  _plan_id uuid,
  _modo text,
  _product_id text,
  _price_id text,
  _valor_centavos integer,
  _intervalo text,
  _intervalo_qtd integer,
  _atualizar_preco_exibido boolean
) RETURNS public.plan_stripe_prices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _p public.plans;
  _existente public.plan_stripe_prices;
  _novo public.plan_stripe_prices;
BEGIN
  PERFORM public._exigir_admin_plano(_usuario);
  PERFORM set_config('psicosafety.origem', 'central_planos_stripe', true);

  IF _intervalo <> 'month' OR _intervalo_qtd <> 1 THEN
    RAISE EXCEPTION 'PERIODICIDADE_NAO_SUPORTADA: o sistema só cobra planos mensais.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO _p FROM public.plans WHERE id = _plan_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PLANO_NAO_ENCONTRADO' USING ERRCODE = 'P0002';
  END IF;

  IF NOT _atualizar_preco_exibido AND round(_p.preco_mensal * 100) <> _valor_centavos THEN
    RAISE EXCEPTION 'PRECO_DIVERGE_DO_STRIPE: o Price cobra um valor diferente do preço exibido.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO _existente FROM public.plan_stripe_prices WHERE stripe_price_id = _price_id;
  IF FOUND AND _existente.plan_id <> _plan_id THEN
    RAISE EXCEPTION 'PRICE_DE_OUTRO_PLANO: este Price já está ligado a outro plano.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.plan_stripe_prices SET ativo = false
  WHERE plan_id = _plan_id AND modo = _modo AND ativo AND stripe_price_id <> _price_id;

  IF _existente.id IS NOT NULL THEN
    UPDATE public.plan_stripe_prices SET ativo = true WHERE id = _existente.id RETURNING * INTO _novo;
  ELSE
    INSERT INTO public.plan_stripe_prices
      (plan_id, modo, stripe_product_id, stripe_price_id, moeda, valor_centavos, intervalo, intervalo_qtd, ativo)
    VALUES (_plan_id, _modo, _product_id, _price_id, 'brl', _valor_centavos, _intervalo, _intervalo_qtd, true)
    RETURNING * INTO _novo;
  END IF;

  IF round(_p.preco_mensal * 100) <> _valor_centavos THEN
    UPDATE public.plans SET preco_mensal = round(_valor_centavos / 100.0, 2) WHERE id = _plan_id;
  END IF;

  RETURN _novo;
END $$;

CREATE OR REPLACE FUNCTION public.admin_desvincular_preco_stripe(_usuario uuid, _plan_id uuid, _modo text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _n integer;
BEGIN
  PERFORM public._exigir_admin_plano(_usuario);
  PERFORM set_config('psicosafety.origem', 'central_planos_stripe', true);
  UPDATE public.plan_stripe_prices SET ativo = false
  WHERE plan_id = _plan_id AND modo = _modo AND ativo;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;

REVOKE ALL ON FUNCTION public.admin_editar_plano(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_vincular_preco_stripe(uuid, uuid, text, text, text, integer, text, integer, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_desvincular_preco_stripe(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_editar_plano(uuid, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_vincular_preco_stripe(uuid, uuid, text, text, text, integer, text, integer, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_desvincular_preco_stripe(uuid, uuid, text) TO service_role;
