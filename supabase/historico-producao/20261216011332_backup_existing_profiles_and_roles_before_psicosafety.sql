
CREATE TABLE public._psicosafety_backup_profiles_20261215 AS
SELECT * FROM public.profiles;

CREATE TABLE public._psicosafety_backup_user_roles_20261215 AS
SELECT * FROM public.user_roles;

ALTER TABLE public._psicosafety_backup_profiles_20261215 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public._psicosafety_backup_user_roles_20261215 ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public._psicosafety_backup_profiles_20261215 FROM anon, authenticated;
REVOKE ALL ON public._psicosafety_backup_user_roles_20261215 FROM anon, authenticated;

COMMENT ON TABLE public._psicosafety_backup_profiles_20261215 IS
'Snapshot interno de profiles anterior à adaptação do banco ao PsicoSafety em 2026-12-15. Não apagar sem validação explícita.';
COMMENT ON TABLE public._psicosafety_backup_user_roles_20261215 IS
'Snapshot interno de user_roles anterior à adaptação do banco ao PsicoSafety em 2026-12-15. Não apagar sem validação explícita.';
