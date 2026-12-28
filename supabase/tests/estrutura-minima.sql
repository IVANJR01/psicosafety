-- Estrutura mínima para testar migrations num Postgres LOCAL (nunca em produção).
--
-- Reproduz só o necessário do banco de produção (tipos, tabelas e funções que
-- as migrations de cobrança usam), com as mesmas colunas lidas do catálogo do
-- banco real em 28/12/2026. NÃO contém nenhum dado.
--
-- Simula o Supabase: papéis anon/authenticated/service_role e auth.uid(),
-- que lê o usuário da configuração local `request.jwt.claim.sub`.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN BYPASSRLS;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

CREATE TYPE public.account_type AS ENUM ('admin', 'consultor', 'empresa_direta');
CREATE TYPE public.app_role AS ENUM ('admin', 'client', 'gestor', 'empresa', 'tecnico', 'visualizador', 'consultor');
CREATE TYPE public.profile_status AS ENUM ('pending', 'active', 'blocked');
CREATE TYPE public.campaign_type AS ENUM ('general', 'sector_reassessment', 'complementary');
CREATE TYPE public.campaign_scope_mode AS ENUM ('all_sectors', 'selected_sectors');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

CREATE TABLE public.plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  tipo public.account_type NOT NULL,
  max_empresas integer NOT NULL DEFAULT 1,
  max_avaliacoes integer NOT NULL DEFAULT 50,
  preco_mensal numeric(10,2) NOT NULL DEFAULT 0,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  stripe_price_id text
);

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  name text NOT NULL DEFAULT '',
  whatsapp text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL,
  display_name text,
  status public.profile_status NOT NULL DEFAULT 'pending',
  empresa_id uuid,
  account_type public.account_type NOT NULL DEFAULT 'empresa_direta',
  plan_id uuid,
  stripe_customer_id text,
  stripe_subscription_id text
);

CREATE TABLE public.empresas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE,
  nome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  owner_user_id uuid,
  archived_at timestamptz
);

CREATE TABLE public.campanhas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  nome text NOT NULL,
  codigo text NOT NULL UNIQUE,
  inicio timestamptz NOT NULL DEFAULT now(),
  fim timestamptz,
  ativa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  campaign_type public.campaign_type NOT NULL DEFAULT 'general',
  scope_mode public.campaign_scope_mode NOT NULL DEFAULT 'all_sectors',
  parent_campaign_id uuid,
  notes text
);

CREATE TABLE public.respostas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  codigo_empresa text NOT NULL,
  nome_empresa text NOT NULL,
  setor text,
  funcao text,
  answers jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  campanha_id uuid,
  versao_id uuid
);
CREATE INDEX idx_respostas_empresa ON public.respostas (empresa_id);

CREATE TABLE public.stripe_events (
  id text PRIMARY KEY,
  event_type text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now()
);

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
