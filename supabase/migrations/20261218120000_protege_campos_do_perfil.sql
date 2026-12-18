-- =====================================================================
-- Segurança: o usuário não pode alterar campos controlados do próprio perfil
-- (auditoria dez/2026, achado C2 e M1).
--
-- Antes: a policy "Users update own profile" permitia ao usuário alterar
-- QUALQUER coluna da própria linha. Bastava trocar empresa_id para ler as
-- respostas e denúncias de outra empresa, ou status para pular aprovação e
-- pagamento, ou stripe_* para agir na assinatura de outro cliente.
--
-- Depois:
--   1. Trigger bloqueia mudança de empresa_id, account_type, status, plan_id,
--      stripe_customer_id, stripe_subscription_id e user_id, exceto por admin
--      ou pelo servidor (service_role / sem usuário final, ex.: webhook).
--   2. A policy ganha WITH CHECK, para a linha não "mudar de dono".
--   3. No cadastro, account_type vindo do formulário só aceita consultor ou
--      empresa_direta; 'admin' enviado pelo navegador vira empresa_direta.
--
-- Não altera nenhum dado existente.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.proteger_campos_do_perfil()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  -- Servidor (service_role) ou operação sem usuário final (migrations,
  -- triggers internos): permitido.
  IF coalesce(auth.role(), '') = 'service_role' OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF public.has_role(auth.uid(), 'admin'::app_role) THEN
    RETURN NEW;
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.empresa_id IS DISTINCT FROM OLD.empresa_id
     OR NEW.account_type IS DISTINCT FROM OLD.account_type
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.plan_id IS DISTINCT FROM OLD.plan_id
     OR NEW.stripe_customer_id IS DISTINCT FROM OLD.stripe_customer_id
     OR NEW.stripe_subscription_id IS DISTINCT FROM OLD.stripe_subscription_id
  THEN
    RAISE EXCEPTION 'Alteração não permitida: campo controlado pelo sistema'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_proteger_campos_do_perfil ON public.profiles;
CREATE TRIGGER trg_proteger_campos_do_perfil
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.proteger_campos_do_perfil();

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Cadastro: só consultor ou empresa_direta podem vir do formulário.
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  is_seed_admin BOOLEAN := lower(NEW.email) = 'ivanjr.tstconsultoria@gmail.com';
  v_account_type account_type;
  v_plan_id uuid;
  v_status profile_status;
BEGIN
  v_account_type := CASE NEW.raw_user_meta_data->>'account_type'
    WHEN 'consultor' THEN 'consultor'::account_type
    ELSE 'empresa_direta'::account_type
  END;
  IF is_seed_admin THEN v_account_type := 'admin'::account_type; END IF;

  SELECT id INTO v_plan_id FROM public.plans
  WHERE tipo = v_account_type AND ativo = true
  ORDER BY preco_mensal ASC LIMIT 1;

  -- admin já entra ativo; demais ficam pendentes aguardando aprovação manual
  IF is_seed_admin THEN
    v_status := 'active'::profile_status;
  ELSE
    v_status := 'pending'::profile_status;
  END IF;

  INSERT INTO public.profiles (user_id, email, display_name, status, account_type, plan_id)
  VALUES (
    NEW.id, NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)),
    v_status, v_account_type, v_plan_id
  );

  IF is_seed_admin THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'admin') ON CONFLICT DO NOTHING;
  ELSIF v_account_type = 'consultor' THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'consultor') ON CONFLICT DO NOTHING;
  ELSIF v_account_type = 'empresa_direta' THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'empresa') ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$function$;
