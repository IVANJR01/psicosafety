-- =====================================================================
-- Demonstração com prazo: o administrador da plataforma libera uma conta
-- por alguns dias, com um plano escolhido, sem passar pelo Stripe.
--
-- - Durante o prazo o entitlement devolve situacao = 'ativa' com
--   demonstracao = true e demonstracao_ate: a conta opera como assinante
--   daquele plano (mesmos limites). Por isso os gatilhos e funções que já
--   checam situacao IN ('ativa', ...) não precisam mudar.
-- - Ao vencer, a conta volta para o que a assinatura disser (normalmente
--   somente leitura). Nada é apagado: empresas, campanhas e RESPOSTAS
--   continuam guardadas.
-- - Assinatura em dia tem prioridade sobre a demonstração.
-- - Só administrador libera ou encerra; o cliente só lê a própria linha.
--
-- Não lê, não altera e não apaga respostas.
-- ANTES DE APLICAR: anotar `select count(*) from public.respostas;` — deve
-- ficar igual depois.
-- =====================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.demonstracoes (
  user_id uuid PRIMARY KEY,
  plan_id uuid NOT NULL REFERENCES public.plans(id),
  inicio timestamptz NOT NULL DEFAULT now(),
  ate timestamptz NOT NULL,
  liberado_por uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.demonstracoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.demonstracoes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.demonstracoes TO authenticated;

DROP POLICY IF EXISTS "demonstracoes: ler" ON public.demonstracoes;
CREATE POLICY "demonstracoes: ler"
  ON public.demonstracoes FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::app_role));

-- ---------------------------------------------------------------------------
-- Liberar / encerrar (só administrador)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.liberar_demonstracao(_user_id uuid, _plan_id uuid, _dias integer)
RETURNS public.demonstracoes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _d public.demonstracoes;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'SOMENTE_ADMIN' USING ERRCODE = '42501';
  END IF;
  IF _dias IS NULL OR _dias < 1 OR _dias > 60 THEN
    RAISE EXCEPTION 'PRAZO_INVALIDO: de 1 a 60 dias' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = _plan_id) THEN
    RAISE EXCEPTION 'PLANO_INVALIDO' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = _user_id) THEN
    RAISE EXCEPTION 'USUARIO_INVALIDO' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.demonstracoes AS d (user_id, plan_id, inicio, ate, liberado_por)
  VALUES (_user_id, _plan_id, now(), now() + make_interval(days => _dias), auth.uid())
  ON CONFLICT (user_id) DO UPDATE
    SET plan_id = EXCLUDED.plan_id,
        -- Prorrogar mantém o início (o ciclo de uso não zera).
        inicio = CASE WHEN d.ate > now() THEN d.inicio ELSE now() END,
        ate = EXCLUDED.ate,
        liberado_por = EXCLUDED.liberado_por,
        updated_at = now()
  RETURNING * INTO _d;
  RETURN _d;
END $$;

CREATE OR REPLACE FUNCTION public.encerrar_demonstracao(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'SOMENTE_ADMIN' USING ERRCODE = '42501';
  END IF;
  -- Mantém o histórico: só antecipa o fim.
  UPDATE public.demonstracoes
     SET ate = least(ate, now()), updated_at = now()
   WHERE user_id = _user_id;
END $$;

REVOKE ALL ON FUNCTION public.liberar_demonstracao(uuid, uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.encerrar_demonstracao(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.liberar_demonstracao(uuid, uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.encerrar_demonstracao(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Entitlement com demonstração
-- ---------------------------------------------------------------------------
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
  _d public.demonstracoes;
  _p public.plans;
  _tem_assinatura boolean;
  _tem_demo boolean;
  _demo boolean := false;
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
      'limites_ativos', _cfg.limites_ativos, 'pode_operar', true,
      'pode_coletar', true, 'pode_criar_empresa', true
    );
  END IF;

  SELECT * INTO _d FROM public.demonstracoes WHERE user_id = _user_id AND ate > now();
  _tem_demo := FOUND;

  SELECT * INTO _a FROM public.assinaturas
  WHERE user_id = _user_id AND modo = _cfg.modo_vigente;
  _tem_assinatura := FOUND;

  IF NOT _tem_assinatura AND NOT _tem_demo THEN
    RETURN jsonb_build_object(
      'situacao', 'sem_assinatura', 'aplica_limites', _cfg.limites_ativos,
      'modo', _cfg.modo_vigente, 'limites_ativos', _cfg.limites_ativos,
      'pode_operar', false, 'pode_coletar', false, 'pode_criar_empresa', false
    );
  END IF;

  IF NOT _tem_assinatura THEN
    _situacao := 'sem_assinatura';
  ELSIF _a.status IN ('active', 'trialing')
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

  -- Assinatura em dia tem prioridade; senão vale a demonstração no prazo.
  IF _tem_demo AND _situacao NOT IN ('ativa', 'tolerancia') THEN
    _demo := true;
    _situacao := 'ativa';
    SELECT * INTO _p FROM public.plans WHERE id = _d.plan_id;
    _inicio := _d.inicio;
    _fim := _d.ate;
  ELSE
    SELECT * INTO _p FROM public.plans WHERE id = _a.plan_id;
    -- Ciclo: o período atual da assinatura. Sem período informado, o mês corrente.
    _inicio := coalesce(_a.current_period_start, date_trunc('month', now()));
    _fim := coalesce(_a.current_period_end, _inicio + interval '1 month');
  END IF;

  _max_empresas := CASE WHEN _p.id IS NULL THEN 0 ELSE _p.max_empresas END;
  _quota := CASE WHEN _p.id IS NULL THEN 0 ELSE _p.max_avaliacoes END;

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
    'status_stripe', CASE WHEN _demo THEN NULL ELSE _a.status END,
    'plan_id', _p.id,
    'plano_nome', _p.nome,
    'ciclo_inicio', _inicio,
    'ciclo_fim', _fim,
    'demonstracao', _demo,
    'demonstracao_ate', CASE WHEN _demo THEN _d.ate END,
    'max_empresas', _max_empresas,
    'empresas_ocupadas', _empresas,
    'quota_mensal', _quota,
    'respostas_consumidas', _consumidas,
    'respostas_restantes', greatest(_quota - _consumidas, 0),
    'cancelamento_agendado', CASE WHEN _demo THEN false ELSE coalesce(_a.cancel_at_period_end, false) END,
    -- Regra 1 (sempre): só opera com assinatura em dia ou demonstração no prazo.
    'pode_operar', _em_dia,
    -- Regra 2 (só com a flag): limites de quantidade.
    'pode_coletar', _em_dia AND (NOT _aplica OR _consumidas < _quota),
    'pode_criar_empresa', _em_dia AND (NOT _aplica OR _empresas < _max_empresas)
  );
END $$;

REVOKE ALL ON FUNCTION public._entitlement_calcular(uuid) FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
