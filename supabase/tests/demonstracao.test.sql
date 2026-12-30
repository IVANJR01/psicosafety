-- Testes da demonstração com prazo. Rodar SÓ num Postgres local (ver
-- scripts/testar-migrations-local.sh). Dados fictícios.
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
CREATE OR REPLACE FUNCTION pg_temp.como(_uid text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', coalesce(_uid, ''), false) IS NOT NULL;
$$;

SELECT pg_temp.como('');
INSERT INTO public.plans (id, nome, tipo, max_empresas, max_avaliacoes, preco_mensal)
VALUES ('00000000-0000-0000-0000-0000000d0001', 'Demo (teste)', 'consultor', 1, 50, 0)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles (user_id, role) VALUES ('00000000-0000-0000-0000-0000000dad00', 'admin')
ON CONFLICT DO NOTHING;
INSERT INTO public.profiles (email, user_id, account_type, status) VALUES
  ('demo1@exemplo.test', '00000000-0000-0000-0000-0000000d0011', 'empresa_direta', 'active'),
  ('demo2@exemplo.test', '00000000-0000-0000-0000-0000000d0012', 'empresa_direta', 'active');

CREATE TEMP TABLE antes AS SELECT count(*) n FROM public.respostas;

-- 1. Sem demonstração: somente leitura.
SELECT pg_temp.confere(public._entitlement_calcular('00000000-0000-0000-0000-0000000d0011')->>'situacao' = 'sem_assinatura', 'sem demo: sem_assinatura');
SELECT pg_temp.como('00000000-0000-0000-0000-0000000d0011');
SELECT pg_temp.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('DM0', 'Demo 0', '00000000-0000-0000-0000-0000000d0011')$q$, 'ASSINATURA_NAO_ATIVA');

-- 2. Cliente não libera a própria demonstração; nem grava direto na tabela.
SELECT pg_temp.espera_erro($q$SELECT public.liberar_demonstracao('00000000-0000-0000-0000-0000000d0011', '00000000-0000-0000-0000-0000000d0001', 7)$q$, 'SOMENTE_ADMIN');
SET ROLE authenticated;
SELECT pg_temp.espera_erro($q$INSERT INTO public.demonstracoes (user_id, plan_id, ate) VALUES ('00000000-0000-0000-0000-0000000d0011', '00000000-0000-0000-0000-0000000d0001', now() + interval '30 days')$q$, 'permission denied');
RESET ROLE;

-- 3. Admin libera 7 dias: opera com o plano da demonstração.
SELECT pg_temp.como('00000000-0000-0000-0000-0000000dad00');
SELECT pg_temp.espera_erro($q$SELECT public.liberar_demonstracao('00000000-0000-0000-0000-0000000d0011', '00000000-0000-0000-0000-0000000d0001', 0)$q$, 'PRAZO_INVALIDO');
SELECT public.liberar_demonstracao('00000000-0000-0000-0000-0000000d0011', '00000000-0000-0000-0000-0000000d0001', 7);
SELECT pg_temp.confere(public._entitlement_calcular('00000000-0000-0000-0000-0000000d0011')->>'situacao' = 'ativa' AND (public._entitlement_calcular('00000000-0000-0000-0000-0000000d0011')->>'demonstracao')::boolean, 'com demo: ativa + demonstracao');
SELECT pg_temp.confere((public._entitlement_calcular('00000000-0000-0000-0000-0000000d0011')->>'pode_operar')::boolean, 'demo opera');
SELECT pg_temp.confere(public._entitlement_calcular('00000000-0000-0000-0000-0000000d0011')->>'plano_nome' = 'Demo (teste)', 'plano da demo');
SELECT pg_temp.confere(public._entitlement_calcular('00000000-0000-0000-0000-0000000d0011')->>'demonstracao_ate' IS NOT NULL, 'demo informa o prazo');
SELECT pg_temp.como('00000000-0000-0000-0000-0000000d0011');
INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('DM1', 'Demo 1', '00000000-0000-0000-0000-0000000d0011');

-- 4. Demonstração de um não vale para outro; cada um só lê a própria linha.
SELECT pg_temp.confere(public._entitlement_calcular('00000000-0000-0000-0000-0000000d0012')->>'situacao' = 'sem_assinatura', 'outro usuario segue sem acesso');
SET ROLE authenticated;
SELECT pg_temp.como('00000000-0000-0000-0000-0000000d0012');
SELECT pg_temp.confere((SELECT count(*) FROM public.demonstracoes) = 0, 'outro nao ve a demo alheia');
SELECT pg_temp.como('00000000-0000-0000-0000-0000000d0011');
SELECT pg_temp.confere((SELECT count(*) FROM public.demonstracoes) = 1, 'dono ve a propria demo');
RESET ROLE;

-- 5. Encerrar: volta a somente leitura e a empresa continua lá.
SELECT pg_temp.como('00000000-0000-0000-0000-0000000dad00');
SELECT public.encerrar_demonstracao('00000000-0000-0000-0000-0000000d0011');
SELECT pg_temp.confere(public._entitlement_calcular('00000000-0000-0000-0000-0000000d0011')->>'situacao' = 'sem_assinatura', 'encerrada: sem_assinatura');
SELECT pg_temp.confere((SELECT count(*) FROM public.empresas WHERE codigo = 'DM1') = 1, 'empresa preservada');
SELECT pg_temp.confere((SELECT count(*) FROM public.demonstracoes WHERE user_id = '00000000-0000-0000-0000-0000000d0011') = 1, 'historico preservado');
SELECT pg_temp.como('00000000-0000-0000-0000-0000000d0011');
SELECT pg_temp.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('DM2', 'Demo 2', '00000000-0000-0000-0000-0000000d0011')$q$, 'ASSINATURA_NAO_ATIVA');

-- 6. Vencida por data também não opera.
SELECT pg_temp.como('');
UPDATE public.demonstracoes SET inicio = now() - interval '10 days', ate = now() - interval '1 minute' WHERE user_id = '00000000-0000-0000-0000-0000000d0011';
SELECT pg_temp.confere(public._entitlement_calcular('00000000-0000-0000-0000-0000000d0011')->>'situacao' = 'sem_assinatura', 'vencida: sem_assinatura');

-- 7. Assinatura em dia tem prioridade sobre a demonstração.
SELECT pg_temp.como('00000000-0000-0000-0000-0000000dad00');
SELECT public.liberar_demonstracao('00000000-0000-0000-0000-0000000d0012', '00000000-0000-0000-0000-0000000d0001', 14);
SELECT pg_temp.como('');
INSERT INTO public.assinaturas (user_id, modo, stripe_customer_id, stripe_subscription_id, plan_id, status, current_period_start, current_period_end)
SELECT '00000000-0000-0000-0000-0000000d0012', modo_vigente, 'cus_dm2', 'sub_dm2', '00000000-0000-0000-0000-0000000d0001', 'active', now() - interval '1 day', now() + interval '29 days'
FROM public.config_cobranca;
SELECT pg_temp.confere(public._entitlement_calcular('00000000-0000-0000-0000-0000000d0012')->>'situacao' = 'ativa' AND NOT (public._entitlement_calcular('00000000-0000-0000-0000-0000000d0012')->>'demonstracao')::boolean, 'assinatura ativa prevalece');
-- Assinatura cancelada + demo no prazo: vale a demo.
UPDATE public.assinaturas SET status = 'canceled' WHERE user_id = '00000000-0000-0000-0000-0000000d0012';
SELECT pg_temp.confere(public._entitlement_calcular('00000000-0000-0000-0000-0000000d0012')->>'demonstracao' = 'true', 'cancelada + demo: demonstracao');

-- 8. Nenhuma resposta apagada.
SELECT pg_temp.confere((SELECT count(*) FROM public.respostas) = (SELECT n FROM antes), 'respostas intactas');
SELECT 'demonstracao.test.sql: OK';
