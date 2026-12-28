-- ENTITLEMENT E LIMITES DO PLANO (empresas ativas e respostas por ciclo).
--
-- Depende de 20261228120000_stripe_fase2_assinaturas.sql (assinaturas).
--
-- O que esta migration FAZ:
--   * config_cobranca: uma linha com o modo vigente do Stripe (test/live) e
--     o interruptor geral `limites_ativos`, que nasce DESLIGADO.
--   * entitlement_da_conta(uid): a única fonte de verdade sobre o que uma
--     conta pode fazer. Lê assinaturas + plans; nunca profiles.plan_id.
--   * Gatilho em empresas: com os limites ligados, bloqueia criar ou
--     reativar empresa além do limite do plano, ou sem assinatura em dia.
--   * Gatilho em campanhas: com os limites ligados, bloqueia criar ou ativar
--     campanha sem assinatura em dia ou com a quota do ciclo esgotada.
--   * Índice respostas(empresa_id, created_at) para a contagem do ciclo.
--
-- Quem é afetado: SÓ contas com linha em `assinaturas` no modo vigente e
-- SÓ depois que `limites_ativos` for ligado. Contas sem assinatura (todas as
-- contas atuais) e o admin não são afetados. Ao aplicar, nada muda.
--
-- O que NÃO FAZ (de propósito):
--   * não bloqueia o envio de respostas: recusar uma resposta já preenchida
--     a perderia (Regra nº 1). O controle no envio virá com o token de início;
--   * não altera nem apaga empresas, campanhas, respostas, perfis ou
--     assinaturas existentes; não desativa campanhas;
--   * não usa profiles.plan_id nem valores enviados pelo navegador.

-- ---------------------------------------------------------------------------
-- Configuração de cobrança (linha única)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.config_cobranca (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  modo_vigente text NOT NULL DEFAULT 'test' CHECK (modo_vigente IN ('test', 'live')),
  limites_ativos boolean NOT NULL DEFAULT false,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.config_cobranca (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.config_cobranca ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin le config de cobranca" ON public.config_cobranca;
CREATE POLICY "Admin le config de cobranca"
  ON public.config_cobranca FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));
-- Sem política de escrita: só o servidor (service_role) altera.
REVOKE ALL ON public.config_cobranca FROM anon;

-- ---------------------------------------------------------------------------
-- Índice para contar respostas do ciclo por empresa
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_respostas_empresa_created
  ON public.respostas (empresa_id, created_at);

-- ---------------------------------------------------------------------------
-- Entitlement
-- ---------------------------------------------------------------------------
-- Situações:
--   admin          — sem limites;
--   sem_assinatura — conta sem assinatura no modo vigente (contas atuais):
--                    limites NÃO se aplicam nesta fase;
--   ativa          — active/trialing dentro do período (+6h de folga para o
--                    webhook da renovação);
--   tolerancia     — past_due há menos de 7 dias do início do período;
--   cancelada      — assinatura encerrada: leitura e exportação permanentes,
--                    sem coleta e sem criar/reativar empresas;
--   bloqueada      — qualquer outro caso (vencida, recusada, inadimplente
--                    além da tolerância, pausada).
-- Cálculo interno, sem checagem de quem pergunta: só os gatilhos e a função
-- pública abaixo chamam. Nenhum papel do Supabase pode executá-la direto.
CREATE OR REPLACE FUNCTION public._entitlement_calcular(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _cfg public.config_cobranca;
  _a public.assinaturas;
  _p public.plans;
  _situacao text;
  _aplica boolean;
  _inicio timestamptz;
  _fim timestamptz;
  _empresas integer := 0;
  _consumidas integer := 0;
  _quota integer;
  _max_empresas integer;
  _em_dia boolean;
BEGIN
  SELECT * INTO _cfg FROM public.config_cobranca WHERE id;
  IF NOT FOUND THEN
    _cfg.modo_vigente := 'test';
    _cfg.limites_ativos := false;
  END IF;

  IF public.has_role(_user_id, 'admin'::app_role) THEN
    RETURN jsonb_build_object(
      'situacao', 'admin', 'aplica_limites', false, 'modo', _cfg.modo_vigente,
      'limites_ativos', _cfg.limites_ativos,
      'pode_coletar', true, 'pode_criar_empresa', true
    );
  END IF;

  SELECT * INTO _a FROM public.assinaturas
  WHERE user_id = _user_id AND modo = _cfg.modo_vigente;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'situacao', 'sem_assinatura', 'aplica_limites', false, 'modo', _cfg.modo_vigente,
      'limites_ativos', _cfg.limites_ativos,
      'pode_coletar', true, 'pode_criar_empresa', true
    );
  END IF;

  IF _a.status IN ('active', 'trialing')
     AND (_a.current_period_end IS NULL OR _a.current_period_end + interval '6 hours' > now()) THEN
    _situacao := 'ativa';
  ELSIF _a.status = 'past_due'
     AND _a.current_period_start IS NOT NULL
     AND now() < _a.current_period_start + interval '7 days' THEN
    _situacao := 'tolerancia';
  ELSIF _a.status = 'canceled' THEN
    _situacao := 'cancelada';
  ELSE
    _situacao := 'bloqueada';
  END IF;

  SELECT * INTO _p FROM public.plans WHERE id = _a.plan_id;
  _max_empresas := CASE WHEN _p.id IS NULL THEN 0 ELSE _p.max_empresas END;
  _quota := CASE WHEN _p.id IS NULL THEN 0 ELSE _p.max_avaliacoes END;

  -- Ciclo: o período atual da assinatura. Sem período informado, o mês corrente.
  _inicio := coalesce(_a.current_period_start, date_trunc('month', now()));
  _fim := coalesce(_a.current_period_end, _inicio + interval '1 month');

  -- Empresas que ocupam vaga: ativas e as arquivadas dentro do ciclo atual.
  SELECT count(*) INTO _empresas FROM public.empresas e
  WHERE e.owner_user_id = _user_id
    AND (e.archived_at IS NULL OR e.archived_at >= _inicio);

  -- Respostas do ciclo, de todas as empresas da conta (inclusive arquivadas
  -- e respostas ocultadas): a quota mede coleta, não exibição.
  SELECT count(*) INTO _consumidas
  FROM public.respostas r
  JOIN public.empresas e ON e.id = r.empresa_id
  WHERE e.owner_user_id = _user_id
    AND r.created_at >= _inicio
    AND r.created_at < _fim;

  _em_dia := _situacao IN ('ativa', 'tolerancia');
  _aplica := _cfg.limites_ativos;

  RETURN jsonb_build_object(
    'situacao', _situacao,
    'aplica_limites', _aplica,
    'modo', _cfg.modo_vigente,
    'limites_ativos', _cfg.limites_ativos,
    'status_stripe', _a.status,
    'plan_id', _a.plan_id,
    'plano_nome', _p.nome,
    'ciclo_inicio', _inicio,
    'ciclo_fim', _fim,
    'max_empresas', _max_empresas,
    'empresas_ocupadas', _empresas,
    'quota_mensal', _quota,
    'respostas_consumidas', _consumidas,
    'respostas_restantes', greatest(_quota - _consumidas, 0),
    'cancelamento_agendado', _a.cancel_at_period_end,
    'pode_coletar', NOT _aplica OR (_em_dia AND _consumidas < _quota),
    'pode_criar_empresa', NOT _aplica OR (_em_dia AND _empresas < _max_empresas)
  );
END $$;

REVOKE ALL ON FUNCTION public._entitlement_calcular(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Versão pública: só o próprio usuário, um admin ou o servidor (sem auth.uid).
CREATE OR REPLACE FUNCTION public.entitlement_da_conta(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() <> _user_id
     AND NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'NAO_AUTORIZADO' USING ERRCODE = '42501';
  END IF;
  RETURN public._entitlement_calcular(_user_id);
END $$;

REVOKE ALL ON FUNCTION public.entitlement_da_conta(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.entitlement_da_conta(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Limite de empresas (criar ou reativar)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.empresas_limite_do_plano()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _ent jsonb;
  _ocupadas integer;
  _inicio timestamptz;
BEGIN
  -- Só interessa quando a empresa passa a ocupar vaga ativa de um dono.
  IF NEW.owner_user_id IS NULL OR NEW.archived_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND OLD.archived_at IS NULL
     AND OLD.owner_user_id IS NOT DISTINCT FROM NEW.owner_user_id THEN
    RETURN NEW;
  END IF;

  -- Evita duas criações simultâneas passarem juntas pelo limite.
  PERFORM pg_advisory_xact_lock(hashtext('empresas_limite:' || NEW.owner_user_id::text));

  -- O dono pode não ser quem está gravando (ex.: admin): cálculo interno.
  _ent := public._entitlement_calcular(NEW.owner_user_id);

  IF NOT coalesce((_ent->>'aplica_limites')::boolean, false) THEN
    RETURN NEW;
  END IF;

  IF _ent->>'situacao' NOT IN ('ativa', 'tolerancia') THEN
    RAISE EXCEPTION 'ASSINATURA_NAO_ATIVA: a assinatura não está em dia; não é possível criar ou reativar empresas.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Recontagem sem a própria linha (no UPDATE ela já pode contar como
  -- arquivada dentro do ciclo).
  _inicio := (_ent->>'ciclo_inicio')::timestamptz;
  SELECT count(*) INTO _ocupadas FROM public.empresas e
  WHERE e.owner_user_id = NEW.owner_user_id
    AND e.id <> NEW.id
    AND (e.archived_at IS NULL OR e.archived_at >= _inicio);

  IF _ocupadas >= (_ent->>'max_empresas')::integer THEN
    RAISE EXCEPTION 'LIMITE_EMPRESAS: o plano permite % empresa(s) ativa(s) neste ciclo.', _ent->>'max_empresas'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.empresas_limite_do_plano() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_empresas_limite_do_plano ON public.empresas;
CREATE TRIGGER trg_empresas_limite_do_plano
  BEFORE INSERT OR UPDATE OF archived_at, owner_user_id ON public.empresas
  FOR EACH ROW EXECUTE FUNCTION public.empresas_limite_do_plano();

-- ---------------------------------------------------------------------------
-- Campanhas: criar ou ativar exige assinatura em dia e quota disponível
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.campanhas_limite_do_plano()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _dono uuid;
  _ent jsonb;
BEGIN
  IF NOT NEW.ativa THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.ativa AND OLD.empresa_id = NEW.empresa_id THEN
    RETURN NEW;
  END IF;

  SELECT owner_user_id INTO _dono FROM public.empresas WHERE id = NEW.empresa_id;
  IF _dono IS NULL THEN
    RETURN NEW;
  END IF;

  _ent := public._entitlement_calcular(_dono);

  IF NOT coalesce((_ent->>'aplica_limites')::boolean, false) THEN
    RETURN NEW;
  END IF;

  IF _ent->>'situacao' NOT IN ('ativa', 'tolerancia') THEN
    RAISE EXCEPTION 'ASSINATURA_NAO_ATIVA: a assinatura não está em dia; não é possível criar ou ativar campanhas.'
      USING ERRCODE = 'P0001';
  END IF;

  IF (_ent->>'respostas_restantes')::integer <= 0 THEN
    RAISE EXCEPTION 'QUOTA_ESGOTADA: as respostas do ciclo acabaram; a coleta volta no próximo ciclo ou com upgrade.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.campanhas_limite_do_plano() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_campanhas_limite_do_plano ON public.campanhas;
CREATE TRIGGER trg_campanhas_limite_do_plano
  BEFORE INSERT OR UPDATE OF ativa, empresa_id ON public.campanhas
  FOR EACH ROW EXECUTE FUNCTION public.campanhas_limite_do_plano();
