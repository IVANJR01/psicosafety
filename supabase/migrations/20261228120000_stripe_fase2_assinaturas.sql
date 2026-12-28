-- FASE 2 — Stripe em modo TESTE: estrutura de assinatura e auditoria de eventos.
--
-- O que esta migration FAZ:
--   * cria plan_stripe_prices: liga cada plano do PsicoSafety a um Price do
--     Stripe, separado por modo (test/live). Um plano tem no máximo um preço
--     ativo por modo. Os preços NÃO são inseridos aqui: são criados no Stripe
--     Test Mode pelo script scripts-stripe-setup.mjs, que imprime o INSERT.
--   * cria stripe_clientes: o Customer do Stripe de cada usuário, por modo.
--   * cria assinaturas: UMA linha por usuário e modo — a única assinatura
--     daquele cliente. Gravada só pelo servidor (webhook), a partir da
--     assinatura lida no próprio Stripe.
--   * completa stripe_events (vazia hoje) para idempotência e auditoria.
--   * cria assinatura_paga_vigente(uid), para uso FUTURO (fase de entitlement).
--
-- O que esta migration NÃO FAZ (de propósito, condições da Fase 2):
--   * não altera profiles, plans, empresas, respostas nem nenhuma política
--     existente; não libera nem bloqueia acesso de ninguém;
--   * não toca nas tabelas de outro sistema (subscriptions, payments,
--     xpremium_access, test_leads);
--   * não usa assinatura_paga_vigente em nenhuma política RLS.
--
-- Escrita: só o service_role (servidor). Nenhuma política de INSERT/UPDATE/
-- DELETE para usuários: o navegador nunca grava status de pagamento.

-- ---------------------------------------------------------------------------
-- Preço do Stripe por plano e modo
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plan_stripe_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES public.plans(id) ON DELETE RESTRICT,
  modo text NOT NULL CHECK (modo IN ('test', 'live')),
  stripe_product_id text NOT NULL,
  stripe_price_id text NOT NULL UNIQUE,
  moeda text NOT NULL DEFAULT 'brl',
  valor_centavos integer NOT NULL CHECK (valor_centavos > 0),
  intervalo text NOT NULL DEFAULT 'month' CHECK (intervalo IN ('day', 'week', 'month', 'year')),
  intervalo_qtd integer NOT NULL DEFAULT 1 CHECK (intervalo_qtd > 0),
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS plan_stripe_prices_um_ativo_por_modo
  ON public.plan_stripe_prices (plan_id, modo) WHERE ativo;

ALTER TABLE public.plan_stripe_prices ENABLE ROW LEVEL SECURITY;
-- Sem políticas: só o servidor lê e grava.

-- ---------------------------------------------------------------------------
-- Customer do Stripe por usuário e modo
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stripe_clientes (
  user_id uuid NOT NULL,
  modo text NOT NULL CHECK (modo IN ('test', 'live')),
  stripe_customer_id text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, modo)
);

ALTER TABLE public.stripe_clientes ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Assinatura: uma por usuário e modo
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.assinaturas (
  user_id uuid NOT NULL,
  modo text NOT NULL CHECK (modo IN ('test', 'live')),
  stripe_customer_id text NOT NULL,
  stripe_subscription_id text NOT NULL UNIQUE,
  stripe_price_id text,
  plan_id uuid REFERENCES public.plans(id) ON DELETE SET NULL,
  -- Status exatamente como o Stripe informa: active, trialing, past_due,
  -- unpaid, incomplete, incomplete_expired, canceled, paused.
  status text NOT NULL,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  cancel_at timestamptz,
  canceled_at timestamptz,
  ended_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  ultima_fatura_id text,
  -- pago | falhou | acao_requerida
  ultimo_pagamento_status text,
  ultimo_pagamento_em timestamptz,
  sincronizado_em timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, modo)
);

CREATE INDEX IF NOT EXISTS assinaturas_customer_idx ON public.assinaturas (stripe_customer_id);

ALTER TABLE public.assinaturas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Usuario le a propria assinatura" ON public.assinaturas;
CREATE POLICY "Usuario le a propria assinatura"
  ON public.assinaturas FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admin le assinaturas" ON public.assinaturas;
CREATE POLICY "Admin le assinaturas"
  ON public.assinaturas FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

-- ---------------------------------------------------------------------------
-- Eventos do Stripe: idempotência e auditoria (tabela existente, vazia)
-- ---------------------------------------------------------------------------
ALTER TABLE public.stripe_events
  ADD COLUMN IF NOT EXISTS modo text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'processado',
  ADD COLUMN IF NOT EXISTS motivo text,
  ADD COLUMN IF NOT EXISTS objeto_id text,
  ADD COLUMN IF NOT EXISTS user_id uuid,
  ADD COLUMN IF NOT EXISTS stripe_criado_em timestamptz,
  ADD COLUMN IF NOT EXISTS tentativas integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS recebido_em timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'stripe_events_status_check'
  ) THEN
    ALTER TABLE public.stripe_events
      ADD CONSTRAINT stripe_events_status_check
      CHECK (status IN ('processando', 'processado', 'ignorado', 'erro'));
  END IF;
END $$;

DROP POLICY IF EXISTS "Admin le eventos stripe" ON public.stripe_events;
CREATE POLICY "Admin le eventos stripe"
  ON public.stripe_events FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

-- ---------------------------------------------------------------------------
-- Assinatura paga vigente — para a fase de entitlement (AINDA NÃO USADA)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assinatura_paga_vigente(_user_id uuid, _modo text DEFAULT 'live')
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.assinaturas a
    WHERE a.user_id = _user_id
      AND a.modo = _modo
      -- Só o próprio usuário, um admin ou o servidor (sem auth.uid) perguntam.
      AND (auth.uid() IS NULL OR auth.uid() = _user_id OR public.has_role(auth.uid(), 'admin'::app_role))
      AND a.status IN ('active', 'trialing')
      AND (a.current_period_end IS NULL OR a.current_period_end > now())
  )
$$;

REVOKE ALL ON FUNCTION public.assinatura_paga_vigente(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assinatura_paga_vigente(uuid, text) TO authenticated, service_role;

-- Novas tabelas: nada para o papel anon.
REVOKE ALL ON public.plan_stripe_prices, public.stripe_clientes, public.assinaturas FROM anon;
