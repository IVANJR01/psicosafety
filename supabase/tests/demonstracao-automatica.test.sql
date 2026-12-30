-- Demonstração automática no cadastro. Rodar SÓ num Postgres local (ver
-- scripts/testar-migrations-local.sh). Dados fictícios.
\pset tuples_only on
\pset format unaligned
\set ON_ERROR_STOP on

CREATE OR REPLACE FUNCTION pg_temp.confere(_cond boolean, _msg text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT coalesce(_cond, false) THEN RAISE EXCEPTION 'FALHOU: %', _msg; END IF;
END $$;

CREATE TEMP TABLE antes AS SELECT count(*) n FROM public.respostas;
CREATE TEMP TABLE demos_antes AS SELECT user_id FROM public.demonstracoes;

-- 1. Cadastro novo (consultor e empresa direta) ganha demo de 3 dias e opera.
INSERT INTO public.profiles (email, user_id, account_type, status) VALUES
  ('auto1@exemplo.test', '00000000-0000-0000-0000-0000000a0011', 'consultor', 'pending'),
  ('auto2@exemplo.test', '00000000-0000-0000-0000-0000000a0012', 'empresa_direta', 'pending');
SELECT pg_temp.confere(
  (SELECT count(*) FROM public.demonstracoes
    WHERE user_id IN ('00000000-0000-0000-0000-0000000a0011', '00000000-0000-0000-0000-0000000a0012')
      AND ate BETWEEN now() + interval '3 days' - interval '1 minute' AND now() + interval '3 days' + interval '1 minute'
      AND liberado_por IS NULL) = 2,
  'cadastro novo ganha demo de 3 dias');
SELECT pg_temp.confere(
  (SELECT plan_id FROM public.demonstracoes WHERE user_id = '00000000-0000-0000-0000-0000000a0011')
  = (SELECT id FROM public.plans WHERE ativo ORDER BY preco_mensal, nome LIMIT 1),
  'demo usa o plano ativo mais barato');
SELECT pg_temp.confere(
  (public._entitlement_calcular('00000000-0000-0000-0000-0000000a0011')->>'pode_operar')::boolean
  AND (public._entitlement_calcular('00000000-0000-0000-0000-0000000a0011')->>'demonstracao')::boolean,
  'cadastro novo já opera em demonstração');

-- 2. Admin não ganha demo.
INSERT INTO public.profiles (email, user_id, account_type, status) VALUES
  ('auto-admin@exemplo.test', '00000000-0000-0000-0000-0000000a00ad', 'admin', 'active');
SELECT pg_temp.confere(NOT EXISTS (SELECT 1 FROM public.demonstracoes WHERE user_id = '00000000-0000-0000-0000-0000000a00ad'), 'admin sem demo');

-- 3. Contas que já existiam não foram tocadas pela migration.
SELECT pg_temp.confere(
  (SELECT count(*) FROM public.demonstracoes d
    WHERE d.user_id NOT IN (SELECT user_id FROM demos_antes)
      AND d.user_id NOT IN ('00000000-0000-0000-0000-0000000a0011', '00000000-0000-0000-0000-0000000a0012')) = 0,
  'contas antigas não ganham demo');

-- 4. Respostas intactas.
SELECT pg_temp.confere((SELECT count(*) FROM public.respostas) = (SELECT n FROM antes), 'respostas intactas');

SELECT 'OK: demonstração automática no cadastro';
