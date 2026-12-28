
-- Compatibilidade preservando as 263 contas já existentes.
DO $$
BEGIN
  CREATE TYPE public.profile_status AS ENUM ('pending', 'active', 'blocked');
EXCEPTION WHEN duplicate_object THEN
  NULL;
END
$$;

-- profiles: mantém os IDs existentes e cria a coluna de vínculo usada pelo PsicoSafety.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS user_id uuid;
UPDATE public.profiles SET user_id = id WHERE user_id IS NULL;
ALTER TABLE public.profiles ALTER COLUMN user_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_user_id_fkey'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END
$$;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_id_fkey;
ALTER TABLE public.profiles ALTER COLUMN id SET DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS profiles_user_id_uidx ON public.profiles(user_id);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS display_name text;
UPDATE public.profiles
SET display_name = NULLIF(trim(name), '')
WHERE display_name IS NULL;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS status public.profile_status NOT NULL DEFAULT 'pending';
-- Os perfis anteriores já existiam antes da ativação do fluxo de aprovação.
-- Mantém esses usuários ativos; novos cadastros entram como pending pelo trigger.
UPDATE public.profiles SET status = 'active' WHERE status = 'pending';
ALTER TABLE public.profiles ALTER COLUMN name SET DEFAULT '';

-- user_roles: acrescenta unicidade necessária aos INSERTs idempotentes do app.
CREATE UNIQUE INDEX IF NOT EXISTS user_roles_user_role_uidx
  ON public.user_roles(user_id, role);

-- Helpers de autorização e atualização.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
$$;

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- Políticas de acesso a roles e perfis. As políticas legadas permanecem válidas
-- enquanto também passa a existir o vínculo explícito por user_id.
DROP POLICY IF EXISTS "Users see own roles" ON public.user_roles;
CREATE POLICY "Users see own roles" ON public.user_roles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins see all roles" ON public.user_roles;
CREATE POLICY "Admins see all roles" ON public.user_roles
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins insert roles" ON public.user_roles;
CREATE POLICY "Admins insert roles" ON public.user_roles
  FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins delete roles" ON public.user_roles;
CREATE POLICY "Admins delete roles" ON public.user_roles
  FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'));

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users see own profile" ON public.profiles;
CREATE POLICY "Users see own profile" ON public.profiles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins see all profiles" ON public.profiles;
CREATE POLICY "Admins see all profiles" ON public.profiles
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins update profiles" ON public.profiles;
CREATE POLICY "Admins update profiles" ON public.profiles
  FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- O trigger auth.users já existia no projeto e continua ligado a esta função.
-- A função passa a preencher o modelo compatível com PsicoSafety.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_seed_admin boolean := lower(coalesce(NEW.email, '')) = 'ivanjr.tstconsultoria@gmail.com';
BEGIN
  INSERT INTO public.profiles (user_id, email, display_name, status)
  VALUES (
    NEW.id,
    coalesce(NEW.email, ''),
    coalesce(NEW.raw_user_meta_data->>'display_name', split_part(coalesce(NEW.email, ''), '@', 1)),
    CASE WHEN is_seed_admin THEN 'active'::public.profile_status ELSE 'pending'::public.profile_status END
  );

  IF is_seed_admin THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'admin'::public.app_role)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

-- Empresas.
CREATE TABLE public.empresas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE,
  nome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.empresas ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read empresas" ON public.empresas
  FOR SELECT TO public USING (true);

CREATE POLICY "Admins manage empresas insert" ON public.empresas
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins manage empresas update" ON public.empresas
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

-- Não criar política de DELETE para empresas: evita apagar registros que podem
-- estar ligados a respostas, campanhas e histórico. O descarte será por arquivo.

DROP TRIGGER IF EXISTS trg_empresas_updated_at ON public.empresas;
CREATE TRIGGER trg_empresas_updated_at
  BEFORE UPDATE ON public.empresas
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Setores.
CREATE TABLE public.empresa_setores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  nome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, nome)
);
ALTER TABLE public.empresa_setores ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone reads setores" ON public.empresa_setores
  FOR SELECT TO public USING (true);

CREATE POLICY "Admins insert setores" ON public.empresa_setores
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins update setores" ON public.empresa_setores
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins delete setores" ON public.empresa_setores
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

-- Funções/cargos.
CREATE TABLE public.empresa_funcoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  nome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, nome)
);
ALTER TABLE public.empresa_funcoes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone reads funcoes" ON public.empresa_funcoes
  FOR SELECT TO public USING (true);

CREATE POLICY "Admins insert funcoes" ON public.empresa_funcoes
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins update funcoes" ON public.empresa_funcoes
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins delete funcoes" ON public.empresa_funcoes
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

-- Respostas: RESTRICT impede apagar empresa que possua avaliações.
CREATE TABLE public.respostas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  codigo_empresa text NOT NULL,
  nome_empresa text NOT NULL,
  setor text,
  funcao text,
  answers jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_respostas_empresa ON public.respostas(empresa_id);
CREATE INDEX idx_respostas_created ON public.respostas(created_at DESC);
ALTER TABLE public.respostas ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can submit respostas" ON public.respostas
  FOR INSERT TO public WITH CHECK (true);

CREATE POLICY "Admins read respostas" ON public.respostas
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins delete respostas" ON public.respostas
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));
