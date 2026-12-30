-- =====================================================================
-- Demonstração automática no cadastro: toda conta nova (consultor ou
-- empresa direta) ganha, na hora em que se cadastra, uma demonstração de
-- 3 dias no plano ativo mais barato. Sem esperar o administrador.
--
-- - Usa a mesma tabela `demonstracoes` (o entitlement já sabe ler).
-- - Vale só para cadastros NOVOS (gatilho AFTER INSERT em profiles).
--   As contas antigas não são alteradas.
-- - Conta de administrador não recebe demonstração.
-- - Se algo falhar aqui, o cadastro segue normalmente (só registra aviso):
--   a demonstração nunca impede alguém de se cadastrar.
-- - Ao vencer, a conta volta a ser somente consulta. Nada é apagado.
--
-- Não lê, não altera e não apaga respostas.
-- =====================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public._demonstracao_no_cadastro()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _plano uuid;
  _dias constant integer := 3;
BEGIN
  IF NEW.account_type = 'admin'::account_type THEN
    RETURN NEW;
  END IF;

  BEGIN
    SELECT id INTO _plano
      FROM public.plans
     WHERE ativo = true
     ORDER BY preco_mensal ASC, nome ASC
     LIMIT 1;

    IF _plano IS NOT NULL THEN
      INSERT INTO public.demonstracoes (user_id, plan_id, inicio, ate, liberado_por)
      VALUES (NEW.user_id, _plano, now(), now() + make_interval(days => _dias), NULL)
      ON CONFLICT (user_id) DO NOTHING;
    END IF;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'demonstracao automatica nao criada para %: %', NEW.user_id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public._demonstracao_no_cadastro() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS demonstracao_no_cadastro ON public.profiles;
CREATE TRIGGER demonstracao_no_cadastro
  AFTER INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public._demonstracao_no_cadastro();

COMMIT;
