
REVOKE ALL ON FUNCTION public.atualizar_funcao_resposta(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.atualizar_funcao_resposta(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.atualizar_setor_resposta(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.atualizar_setor_resposta(uuid, text, text) TO authenticated;

DROP INDEX IF EXISTS public.user_roles_user_role_uidx;
