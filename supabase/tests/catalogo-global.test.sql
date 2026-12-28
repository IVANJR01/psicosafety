-- Testes das regras do catálogo comercial único (migration da Central de
-- Planos revisada). Rodar SÓ num Postgres local. Dados fictícios.
\pset tuples_only on
\pset format unaligned
\set ON_ERROR_STOP on

CREATE OR REPLACE FUNCTION pg_temp.espera_erro(_sql text, _codigo text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE _sql;
  RAISE EXCEPTION 'FALHOU: era esperado o erro % em: %', _codigo, _sql;
EXCEPTION WHEN others THEN
  IF SQLERRM LIKE 'FALHOU:%' THEN RAISE; END IF;
  IF position(_codigo IN SQLERRM) = 0 THEN
    RAISE EXCEPTION 'FALHOU: esperado %, veio: %', _codigo, SQLERRM;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.confere(_cond boolean, _msg text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT coalesce(_cond, false) THEN RAISE EXCEPTION 'FALHOU: %', _msg; END IF;
END $$;

SELECT set_config('request.jwt.claim.sub', '', false);

-- Isola este teste: guarda os planos de outros testes como inativos.
UPDATE public.plans SET destaque = false;

-- 1. plans.tipo aceita NULL (catálogo comercial) e o índice antigo sumiu.
INSERT INTO public.plans (id, nome, tipo, max_empresas, max_avaliacoes, preco_mensal) VALUES
  ('00000000-0000-0000-0000-00000000c001', 'Starter',      NULL, 1,  100,  49.90),
  ('00000000-0000-0000-0000-00000000c002', 'Professional', NULL, 3,  300,  99.90),
  ('00000000-0000-0000-0000-00000000c003', 'Pro',          NULL, 8,  800, 199.90),
  ('00000000-0000-0000-0000-00000000c004', 'Enterprise',   NULL, 25, 2500, 499.90);
SELECT pg_temp.confere(to_regclass('public.plans_um_destaque_por_tipo') IS NULL, 'indice por tipo removido');
SELECT pg_temp.confere(to_regclass('public.plans_um_destaque') IS NOT NULL, 'indice global criado');

-- Planos antigos fictícios, com tipo (histórico).
INSERT INTO public.plans (id, nome, tipo, max_empresas, max_avaliacoes, preco_mensal) VALUES
  ('00000000-0000-0000-0000-00000000a0c1', 'Antigo Consultor', 'consultor', 20, 3000, 697),
  ('00000000-0000-0000-0000-00000000a0e1', 'Antigo Empresa', 'empresa_direta', 1, 100, 197);

-- 2. Um destaque em TODO o catálogo, entre tipos diferentes.
UPDATE public.plans SET destaque = true WHERE id = '00000000-0000-0000-0000-00000000c002';
UPDATE public.plans SET destaque = true WHERE id = '00000000-0000-0000-0000-00000000a0c1';
SELECT pg_temp.confere((SELECT count(*) FROM public.plans WHERE destaque) = 1, 'um destaque global (update)');
SELECT pg_temp.confere((SELECT destaque FROM public.plans WHERE id = '00000000-0000-0000-0000-00000000a0c1'), 'o ultimo marcado fica');
UPDATE public.plans SET destaque = true WHERE id = '00000000-0000-0000-0000-00000000c002';
-- Inserir já em destaque também desmarca os outros.
INSERT INTO public.plans (id, nome, tipo, max_empresas, max_avaliacoes, preco_mensal, destaque, ativo)
  VALUES ('00000000-0000-0000-0000-00000000c0ff', 'Rascunho destaque', NULL, 1, 1, 1, true, false);
SELECT pg_temp.confere((SELECT count(*) FROM public.plans WHERE destaque) = 1, 'um destaque global (insert)');
UPDATE public.plans SET destaque = true WHERE id = '00000000-0000-0000-0000-00000000c002';
SELECT pg_temp.confere((SELECT count(*) FROM public.plans WHERE destaque) = 1
  AND (SELECT destaque FROM public.plans WHERE id = '00000000-0000-0000-0000-00000000c002'), 'Professional em destaque');

-- 3. Desativar os antigos (de qualquer tipo) é permitido enquanto houver
--    outro plano ativo no catálogo — sem apagar nada.
UPDATE public.plans SET ativo = false WHERE tipo IS NOT NULL;
SELECT pg_temp.confere((SELECT count(*) FROM public.plans WHERE id IN ('00000000-0000-0000-0000-00000000a0c1','00000000-0000-0000-0000-00000000a0e1')) = 2, 'antigos mantidos');
SELECT pg_temp.confere(NOT EXISTS (SELECT 1 FROM public.plans WHERE tipo IS NOT NULL AND ativo), 'antigos inativos');

-- 4. Último plano ativo do catálogo não pode ser desativado.
UPDATE public.plans SET ativo = false WHERE id IN ('00000000-0000-0000-0000-00000000c001','00000000-0000-0000-0000-00000000c002','00000000-0000-0000-0000-00000000c003');
SELECT pg_temp.espera_erro($q$UPDATE public.plans SET ativo = false WHERE id = '00000000-0000-0000-0000-00000000c004'$q$, 'ULTIMO_PLANO_ATIVO');
UPDATE public.plans SET ativo = true WHERE id IN ('00000000-0000-0000-0000-00000000c001','00000000-0000-0000-0000-00000000c002','00000000-0000-0000-0000-00000000c003');

-- 5. Tipo de plano em uso não muda (histórico das assinaturas).
INSERT INTO public.profiles (email, user_id, plan_id) VALUES ('ficticio@exemplo.test', '00000000-0000-0000-0000-00000000c0aa', '00000000-0000-0000-0000-00000000a0e1');
SELECT pg_temp.espera_erro($q$UPDATE public.plans SET tipo = NULL WHERE id = '00000000-0000-0000-0000-00000000a0e1'$q$, 'PLANO_EM_USO');
DELETE FROM public.profiles WHERE user_id = '00000000-0000-0000-0000-00000000c0aa';

-- 6. Os 4 planos oficiais ficam com os limites aprovados.
SELECT pg_temp.confere((
  SELECT string_agg(nome || ':' || max_empresas || ':' || max_avaliacoes || ':' || preco_mensal, ',' ORDER BY preco_mensal)
  FROM public.plans WHERE tipo IS NULL AND ativo
) = 'Starter:1:100:49.90,Professional:3:300:99.90,Pro:8:800:199.90,Enterprise:25:2500:499.90', 'limites oficiais');

SELECT 'OK: todos os testes do catálogo global passaram' AS resultado;
