-- Estrutura mínima para testar migrations num Postgres LOCAL (nunca em produção).
--
-- Reproduz só o necessário do banco de produção (tipos, tabelas e funções que
-- as migrations de cobrança usam), com as mesmas colunas lidas do catálogo do
-- banco real em 28/12/2026. NÃO contém nenhum dado.
--
-- Simula o Supabase: papéis anon/authenticated/service_role e auth.uid(),
-- que lê o usuário da configuração local `request.jwt.claim.sub`.

-- Como no Supabase: pgcrypto no esquema extensions (extensions.hmac).
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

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
  archived_at timestamptz,
  logo_url text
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


-- ---------------------------------------------------------------------------
-- Estrutura das empresas (colunas usadas pelas regras), como em produção.
-- ---------------------------------------------------------------------------
CREATE TABLE public.empresa_setores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  nome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  ges text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  merged_into_sector_id uuid REFERENCES public.empresa_setores(id) ON DELETE SET NULL,
  merged_at timestamptz,
  merged_by uuid,
  num_trabalhadores integer,
  UNIQUE (empresa_id, nome)
);

CREATE OR REPLACE FUNCTION public.normalize_cargo_nome(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT lower(regexp_replace(trim(coalesce(p,'')), '[[:punct:][:space:]]+$', ''))
$$;

CREATE TABLE public.empresa_funcoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  nome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  setor_id uuid REFERENCES public.empresa_setores(id) ON DELETE SET NULL
);

CREATE TABLE public.campaign_sectors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.campanhas(id) ON DELETE CASCADE,
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  setor_id uuid NOT NULL REFERENCES public.empresa_setores(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, setor_id)
);

CREATE TABLE public.control_measures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  campanha_id uuid REFERENCES public.campanhas(id) ON DELETE SET NULL,
  setor_id uuid REFERENCES public.empresa_setores(id) ON DELETE SET NULL,
  funcao_id uuid REFERENCES public.empresa_funcoes(id) ON DELETE SET NULL,
  control_type text NOT NULL DEFAULT 'recomendada',
  description text NOT NULL DEFAULT 'medida',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.denuncias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  protocolo text NOT NULL UNIQUE DEFAULT gen_random_uuid()::text,
  consulta_token text NOT NULL DEFAULT gen_random_uuid()::text,
  empresa_id uuid REFERENCES public.empresas(id) ON DELETE SET NULL,
  codigo_empresa text,
  categoria text NOT NULL DEFAULT 'outros',
  descricao text NOT NULL,
  status text NOT NULL DEFAULT 'recebida',
  parecer text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.ges_efetivos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  setor_id uuid REFERENCES public.empresa_setores(id) ON DELETE SET NULL,
  ges text NOT NULL,
  setor_nome text NOT NULL,
  num_trabalhadores integer NOT NULL
);

CREATE TABLE public.avaliacoes_ocupacionais (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  campanha_id uuid REFERENCES public.campanhas(id) ON DELETE SET NULL,
  ges text NOT NULL DEFAULT 'GES',
  perigo text NOT NULL DEFAULT 'perigo'
);

CREATE TABLE public.plano_acao_medidas (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresas(id) ON DELETE CASCADE,
  state jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE public.setor_merge_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  origem_setor_id uuid NOT NULL REFERENCES public.empresa_setores(id) ON DELETE RESTRICT,
  destino_setor_id uuid NOT NULL REFERENCES public.empresa_setores(id) ON DELETE RESTRICT,
  origem_nome text NOT NULL,
  origem_ges text,
  destino_nome text NOT NULL,
  destino_ges text,
  actor_user_id uuid,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.current_user_empresa_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT empresa_id FROM public.profiles WHERE user_id = auth.uid() LIMIT 1
$$;

-- ---------------------------------------------------------------------------
-- Permissões (RLS) COMO ESTÃO EM PRODUÇÃO em 28/12/2026 (lidas de pg_policies).
-- A migration do Modelo A precisa substituí-las.
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.empresas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campanhas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.respostas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.empresa_setores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.empresa_funcoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_sectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.control_measures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.denuncias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ges_efetivos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.avaliacoes_ocupacionais ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plano_acao_medidas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.setor_merge_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users see own profile" ON public.profiles FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Admins see all profiles" ON public.profiles FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Users see own roles" ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Admins can manage roles" ON public.user_roles FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Auth reads empresas scoped" ON public.empresas FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (owner_user_id = auth.uid())) OR (has_role(auth.uid(), 'empresa'::app_role) AND (id = current_user_empresa_id())) OR has_role(auth.uid(), 'tecnico'::app_role));
CREATE POLICY "Insert empresas" ON public.empresas FOR INSERT TO authenticated WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (owner_user_id = auth.uid())));
CREATE POLICY "Only active empresas visible" ON public.empresas AS RESTRICTIVE FOR SELECT TO public USING (archived_at IS NULL);
CREATE POLICY "Update empresas" ON public.empresas FOR UPDATE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (owner_user_id = auth.uid())));

CREATE POLICY "Auth reads campanhas scoped" ON public.campanhas FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = campanhas.empresa_id AND e.owner_user_id = auth.uid()))) OR (has_role(auth.uid(), 'empresa'::app_role) AND (empresa_id = current_user_empresa_id())));
CREATE POLICY "Insert campanhas" ON public.campanhas FOR INSERT TO authenticated WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR (EXISTS (SELECT 1 FROM empresas e WHERE e.id = campanhas.empresa_id AND has_role(auth.uid(), 'consultor'::app_role) AND e.owner_user_id = auth.uid())));
CREATE POLICY "Update campanhas" ON public.campanhas FOR UPDATE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR (EXISTS (SELECT 1 FROM empresas e WHERE e.id = campanhas.empresa_id AND has_role(auth.uid(), 'consultor'::app_role) AND e.owner_user_id = auth.uid()))) WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR (EXISTS (SELECT 1 FROM empresas e WHERE e.id = campanhas.empresa_id AND has_role(auth.uid(), 'consultor'::app_role) AND e.owner_user_id = auth.uid())));

CREATE POLICY "Admins read respostas" ON public.respostas FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Consultor read respostas das suas empresas" ON public.respostas FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM empresas e WHERE e.id = respostas.empresa_id AND has_role(auth.uid(), 'consultor'::app_role) AND e.owner_user_id = auth.uid()));
CREATE POLICY "Empresa users read own respostas" ON public.respostas FOR SELECT TO authenticated USING (has_role(auth.uid(), 'empresa'::app_role) AND (empresa_id = current_user_empresa_id()));

CREATE POLICY "Delete campaign_sectors" ON public.campaign_sectors FOR DELETE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = campaign_sectors.empresa_id AND e.owner_user_id = auth.uid()))));
CREATE POLICY "Insert campaign_sectors" ON public.campaign_sectors FOR INSERT TO authenticated WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = campaign_sectors.empresa_id AND e.owner_user_id = auth.uid()))));
CREATE POLICY "Read campaign_sectors scoped" ON public.campaign_sectors FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = campaign_sectors.empresa_id AND e.owner_user_id = auth.uid()))) OR (has_role(auth.uid(), 'empresa'::app_role) AND (empresa_id = current_user_empresa_id())));
CREATE POLICY "Update campaign_sectors" ON public.campaign_sectors FOR UPDATE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = campaign_sectors.empresa_id AND e.owner_user_id = auth.uid()))));

CREATE POLICY "Auth reads setores scoped" ON public.empresa_setores FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = empresa_setores.empresa_id AND e.owner_user_id = auth.uid()))) OR (has_role(auth.uid(), 'empresa'::app_role) AND (empresa_id = current_user_empresa_id())));
CREATE POLICY "Delete setores" ON public.empresa_setores FOR DELETE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR (EXISTS (SELECT 1 FROM empresas e WHERE e.id = empresa_setores.empresa_id AND has_role(auth.uid(), 'consultor'::app_role) AND e.owner_user_id = auth.uid())));
CREATE POLICY "Insert setores" ON public.empresa_setores FOR INSERT TO authenticated WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR (EXISTS (SELECT 1 FROM empresas e WHERE e.id = empresa_setores.empresa_id AND has_role(auth.uid(), 'consultor'::app_role) AND e.owner_user_id = auth.uid())));
CREATE POLICY "Update setores" ON public.empresa_setores FOR UPDATE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR (EXISTS (SELECT 1 FROM empresas e WHERE e.id = empresa_setores.empresa_id AND has_role(auth.uid(), 'consultor'::app_role) AND e.owner_user_id = auth.uid()))) WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR (EXISTS (SELECT 1 FROM empresas e WHERE e.id = empresa_setores.empresa_id AND has_role(auth.uid(), 'consultor'::app_role) AND e.owner_user_id = auth.uid())));

CREATE POLICY "Auth reads funcoes scoped" ON public.empresa_funcoes FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = empresa_funcoes.empresa_id AND e.owner_user_id = auth.uid()))) OR (has_role(auth.uid(), 'empresa'::app_role) AND (empresa_id = current_user_empresa_id())));
CREATE POLICY "Delete funcoes" ON public.empresa_funcoes FOR DELETE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR (EXISTS (SELECT 1 FROM empresas e WHERE e.id = empresa_funcoes.empresa_id AND has_role(auth.uid(), 'consultor'::app_role) AND e.owner_user_id = auth.uid())));
CREATE POLICY "Insert funcoes" ON public.empresa_funcoes FOR INSERT TO authenticated WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR (EXISTS (SELECT 1 FROM empresas e WHERE e.id = empresa_funcoes.empresa_id AND has_role(auth.uid(), 'consultor'::app_role) AND e.owner_user_id = auth.uid())));
CREATE POLICY "Update funcoes" ON public.empresa_funcoes FOR UPDATE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR (EXISTS (SELECT 1 FROM empresas e WHERE e.id = empresa_funcoes.empresa_id AND has_role(auth.uid(), 'consultor'::app_role) AND e.owner_user_id = auth.uid()))) WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR (EXISTS (SELECT 1 FROM empresas e WHERE e.id = empresa_funcoes.empresa_id AND has_role(auth.uid(), 'consultor'::app_role) AND e.owner_user_id = auth.uid())));

CREATE POLICY "control_measures_delete" ON public.control_measures FOR DELETE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = control_measures.empresa_id AND e.owner_user_id = auth.uid()))));
CREATE POLICY "control_measures_insert" ON public.control_measures FOR INSERT TO authenticated WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = control_measures.empresa_id AND e.owner_user_id = auth.uid()))) OR (has_role(auth.uid(), 'empresa'::app_role) AND (empresa_id = current_user_empresa_id())));
CREATE POLICY "control_measures_select" ON public.control_measures FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = control_measures.empresa_id AND e.owner_user_id = auth.uid()))) OR (has_role(auth.uid(), 'empresa'::app_role) AND (empresa_id = current_user_empresa_id())));
CREATE POLICY "control_measures_update" ON public.control_measures FOR UPDATE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = control_measures.empresa_id AND e.owner_user_id = auth.uid()))) OR (has_role(auth.uid(), 'empresa'::app_role) AND (empresa_id = current_user_empresa_id())));

CREATE POLICY "Admin and tecnico read all denuncias" ON public.denuncias FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role));
CREATE POLICY "Admin and tecnico update denuncias" ON public.denuncias FOR UPDATE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role));
CREATE POLICY "Admin delete denuncias" ON public.denuncias FOR DELETE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Anyone can submit denuncia" ON public.denuncias FOR INSERT TO public WITH CHECK (char_length(descricao) >= 10 AND char_length(descricao) <= 5000);
CREATE POLICY "Consultor read denuncias das suas empresas" ON public.denuncias FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM empresas e WHERE e.id = denuncias.empresa_id AND has_role(auth.uid(), 'consultor'::app_role) AND e.owner_user_id = auth.uid()));
CREATE POLICY "Consultor update denuncias das suas empresas" ON public.denuncias FOR UPDATE TO authenticated USING (EXISTS (SELECT 1 FROM empresas e WHERE e.id = denuncias.empresa_id AND has_role(auth.uid(), 'consultor'::app_role) AND e.owner_user_id = auth.uid()));
CREATE POLICY "Empresa users read own denuncias" ON public.denuncias FOR SELECT TO authenticated USING (has_role(auth.uid(), 'empresa'::app_role) AND (empresa_id = current_user_empresa_id()));

CREATE POLICY "ges_efetivos_select" ON public.ges_efetivos FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = ges_efetivos.empresa_id AND e.owner_user_id = auth.uid()))) OR (has_role(auth.uid(), 'empresa'::app_role) AND (empresa_id = current_user_empresa_id())));
CREATE POLICY "ges_efetivos_write" ON public.ges_efetivos FOR ALL TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = ges_efetivos.empresa_id AND e.owner_user_id = auth.uid())))) WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = ges_efetivos.empresa_id AND e.owner_user_id = auth.uid()))));
CREATE POLICY "avaliacoes_ocupacionais_select" ON public.avaliacoes_ocupacionais FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = avaliacoes_ocupacionais.empresa_id AND e.owner_user_id = auth.uid()))) OR (has_role(auth.uid(), 'empresa'::app_role) AND (empresa_id = current_user_empresa_id())));
CREATE POLICY "avaliacoes_ocupacionais_write" ON public.avaliacoes_ocupacionais FOR ALL TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = avaliacoes_ocupacionais.empresa_id AND e.owner_user_id = auth.uid())))) WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = avaliacoes_ocupacionais.empresa_id AND e.owner_user_id = auth.uid()))));
CREATE POLICY "plano_acao_medidas_select" ON public.plano_acao_medidas FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = plano_acao_medidas.empresa_id AND e.owner_user_id = auth.uid()))) OR (has_role(auth.uid(), 'empresa'::app_role) AND (empresa_id = current_user_empresa_id())));
CREATE POLICY "plano_acao_medidas_write" ON public.plano_acao_medidas FOR ALL TO authenticated USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = plano_acao_medidas.empresa_id AND e.owner_user_id = auth.uid())))) WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'tecnico'::app_role) OR (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = plano_acao_medidas.empresa_id AND e.owner_user_id = auth.uid()))));
CREATE POLICY "Admins can read setor merge history" ON public.setor_merge_history FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Consultores can read own setor merge history" ON public.setor_merge_history FOR SELECT TO authenticated USING (has_role(auth.uid(), 'consultor'::app_role) AND (EXISTS (SELECT 1 FROM empresas e WHERE e.id = setor_merge_history.empresa_id AND e.owner_user_id = auth.uid())));

-- Funções com papel consultor, como em produção (só o cabeçalho importa: a
-- migration do Modelo A as substitui por inteiro).
CREATE OR REPLACE FUNCTION public.atualizar_setor_resposta(p_id uuid, p_setor text, p_funcao text DEFAULT NULL::text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$ BEGIN RAISE EXCEPTION 'versao antiga'; END $$;
CREATE OR REPLACE FUNCTION public.atualizar_funcao_resposta(p_id uuid, p_funcao text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$ BEGIN RAISE EXCEPTION 'versao antiga'; END $$;
CREATE OR REPLACE FUNCTION public.unificar_setores(p_origem uuid, p_destino uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$ BEGIN RAISE EXCEPTION 'versao antiga'; END $$;


-- ---------------------------------------------------------------------------
-- Contratos reais de produção que a migration do Modelo A substitui ou usa.
-- Corpos copiados de pg_get_functiondef no banco de produção (28/12/2026),
-- para o teste partir do que existe de verdade (inclusive a
-- arquivar_empresa(text) só de admin e a coleta pelo código da empresa).
-- ---------------------------------------------------------------------------
CREATE TABLE public.app_secrets (key text PRIMARY KEY, value text NOT NULL);
ALTER TABLE public.app_secrets ENABLE ROW LEVEL SECURITY;
-- Segredo FICTÍCIO, só deste banco local.
INSERT INTO public.app_secrets VALUES ('link_signing_secret', 'segredo-ficticio-de-teste');

CREATE TABLE public.questionario_versoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL,
  nome text NOT NULL,
  descricao text,
  vigente boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.questionario_versoes ENABLE ROW LEVEL SECURITY;
INSERT INTO public.questionario_versoes (codigo, nome, vigente) VALUES ('v-teste', 'Versão de teste', true);

CREATE OR REPLACE FUNCTION public._get_secret(p_key text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT value FROM public.app_secrets WHERE key = p_key LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.respostas_nunca_apagar()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  raise exception 'Respostas coletadas não podem ser apagadas. Use "ocultar".'
    using errcode = '42501';
end;
$function$;
CREATE TRIGGER trg_respostas_nunca_apagar BEFORE DELETE ON public.respostas FOR EACH ROW EXECUTE FUNCTION respostas_nunca_apagar();

CREATE OR REPLACE FUNCTION public.respostas_validar_funcao()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.setor IS NOT NULL AND length(trim(NEW.setor)) > 0
     AND (NEW.funcao IS NULL OR length(trim(NEW.funcao)) = 0) THEN
    RAISE EXCEPTION 'funcao_obrigatoria' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER trg_respostas_validar_funcao BEFORE INSERT OR UPDATE OF setor, funcao ON public.respostas FOR EACH ROW EXECUTE FUNCTION respostas_validar_funcao();

CREATE OR REPLACE FUNCTION public.arquivar_empresa(p_codigo text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;
REVOKE ALL ON FUNCTION public.arquivar_empresa(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.arquivar_empresa(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.gerar_link_assinado(p_codigo text, p_validade_dias integer DEFAULT 7)
 RETURNS TABLE(exp bigint, sig text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_secret text;
  v_exp bigint;
  v_payload text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'permissao_negada' USING ERRCODE = 'P0001';
  END IF;
  IF p_codigo IS NULL OR length(trim(p_codigo)) = 0 THEN
    RAISE EXCEPTION 'codigo_invalido' USING ERRCODE = 'P0001';
  END IF;
  IF p_validade_dias <= 0 OR p_validade_dias > 365 THEN
    RAISE EXCEPTION 'validade_invalida' USING ERRCODE = 'P0001';
  END IF;
  v_secret := public._get_secret('link_signing_secret');
  v_exp := (extract(epoch from (now() + (p_validade_dias || ' days')::interval)) * 1000)::bigint;
  v_payload := lower(trim(p_codigo)) || '|' || v_exp::text;
  RETURN QUERY SELECT
    v_exp,
    encode(extensions.hmac(v_payload::bytea, v_secret::bytea, 'sha256'), 'hex');
END;
$function$;
REVOKE ALL ON FUNCTION public.gerar_link_assinado(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gerar_link_assinado(text, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.inserir_resposta_admin(p_codigo text, p_setor text, p_funcao text, p_answers jsonb, p_created_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_empresa_id uuid;
  v_nome text;
  v_id uuid;
  v_when timestamptz := COALESCE(p_created_at, now());
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'permissao_negada' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(p_answers) <> 'object' THEN
    RAISE EXCEPTION 'answers_invalidas' USING ERRCODE = 'P0001';
  END IF;
  SELECT id, nome INTO v_empresa_id, v_nome
  FROM public.empresas WHERE lower(codigo) = lower(trim(p_codigo)) LIMIT 1;
  IF v_empresa_id IS NULL THEN
    RAISE EXCEPTION 'empresa_nao_encontrada' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.respostas (empresa_id, codigo_empresa, nome_empresa, setor, funcao, answers, created_at)
  VALUES (
    v_empresa_id, trim(p_codigo), v_nome,
    NULLIF(trim(coalesce(p_setor, '')), ''),
    NULLIF(trim(coalesce(p_funcao, '')), ''),
    p_answers, v_when
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.inserir_resposta_admin(text, text, text, jsonb, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inserir_resposta_admin(text, text, text, jsonb, timestamptz) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.submeter_resposta_publica(p_codigo text, p_setor text, p_funcao text, p_answers jsonb, p_exp bigint DEFAULT NULL::bigint)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.submeter_resposta_assinada(p_codigo text, p_exp bigint, p_sig text, p_setor text, p_funcao text, p_answers jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.submeter_resposta_campanha(p_codigo text, p_setor text, p_funcao text, p_answers jsonb)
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
$function$;

CREATE OR REPLACE FUNCTION public.get_empresa_publica(p_codigo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

GRANT EXECUTE ON FUNCTION public.submeter_resposta_publica(text, text, text, jsonb, bigint) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submeter_resposta_assinada(text, bigint, text, text, text, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submeter_resposta_campanha(text, text, text, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_empresa_publica(text) TO anon, authenticated;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
-- Como em produção: anon e authenticated têm privilégio de tabela; quem
-- bloqueia é a RLS.
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
