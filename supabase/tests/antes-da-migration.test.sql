-- Reproduz, na réplica, o comportamento ATUAL de produção (antes das
-- migrations desta branch). Tudo dentro de uma transação desfeita no fim.
-- Serve de prova de que o bloqueador existia e de que a réplica tem as
-- funções reais. Dados fictícios. Só Postgres local.
\set ON_ERROR_STOP on
\pset tuples_only on
BEGIN;
INSERT INTO public.empresas (id, codigo, nome, owner_user_id)
  VALUES ('a0000000-0000-0000-0000-0000000000a1', 'ANT1', 'Antes 1', '0000aaaa-0000-0000-0000-000000000001');
INSERT INTO public.user_roles (user_id, role) VALUES ('0000aaaa-0000-0000-0000-0000000000ad', 'admin');

SET ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', false);
-- 1) Só o código da empresa, sem campanha, sem assinatura: ACEITA (bug).
SELECT public.submeter_resposta_publica('ANT1', NULL, NULL, '{}'::jsonb) IS NOT NULL;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT count(*) FROM public.respostas WHERE empresa_id = 'a0000000-0000-0000-0000-0000000000a1' AND campanha_id IS NULL) <> 1 THEN
    RAISE EXCEPTION 'FALHOU: esperava reproduzir a coleta sem campanha';
  END IF;
END $$;
-- 2) Link assinado pelo código da empresa: também ACEITA sem campanha (bug).
DO $$
DECLARE
  v_exp bigint := (extract(epoch FROM now() + interval '1 day') * 1000)::bigint;
  v_sig text := encode(extensions.hmac(('ant1|' || v_exp)::bytea, 'segredo-ficticio-de-teste'::bytea, 'sha256'), 'hex');
BEGIN
  PERFORM public.submeter_resposta_assinada('ANT1', v_exp, v_sig, NULL, NULL, '{}'::jsonb);
  IF (SELECT count(*) FROM public.respostas WHERE empresa_id = 'a0000000-0000-0000-0000-0000000000a1' AND campanha_id IS NULL) <> 2 THEN
    RAISE EXCEPTION 'FALHOU: esperava reproduzir a coleta assinada sem campanha';
  END IF;
END $$;
-- 3) arquivar_empresa(text) de produção: só admin.
SELECT set_config('request.jwt.claim.sub', '0000aaaa-0000-0000-0000-000000000001', false);
DO $$ BEGIN
  PERFORM public.arquivar_empresa('ANT1');
  RAISE EXCEPTION 'FALHOU: dono não admin arquivou';
EXCEPTION WHEN others THEN
  IF SQLERRM NOT LIKE '%permissao_negada_admin%' THEN RAISE; END IF;
END $$;
ROLLBACK;
SELECT 'OK: comportamento de produção reproduzido (coleta pelo código da empresa aceita; arquivar só admin)';
