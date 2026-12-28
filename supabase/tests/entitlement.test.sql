-- Testes da migration de entitlement. Rodar SÓ num Postgres local, depois de
-- estrutura-minima.sql e das migrations (ver scripts/testar-migrations-local.sh).
-- Todos os dados são fictícios. Qualquer falha interrompe com erro.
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

-- Usuários e plano fictícios
INSERT INTO public.plans (id, nome, tipo, max_empresas, max_avaliacoes, preco_mensal)
VALUES ('00000000-0000-0000-0000-0000000000a1', 'Starter (teste)', 'consultor', 1, 2, 49.90);

INSERT INTO public.user_roles (user_id, role) VALUES ('00000000-0000-0000-0000-00000000ad00', 'admin');

CREATE OR REPLACE FUNCTION pg_temp.assinar(_uid uuid, _status text, _inicio timestamptz, _fim timestamptz, _modo text DEFAULT 'test')
RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.assinaturas (user_id, modo, stripe_customer_id, stripe_subscription_id, plan_id, status, current_period_start, current_period_end)
  VALUES (_uid, _modo, 'cus_' || _uid::text || _modo, 'sub_' || _uid::text || _modo,
          '00000000-0000-0000-0000-0000000000a1', _status, _inicio, _fim)
  ON CONFLICT (user_id, modo) DO UPDATE SET status = EXCLUDED.status,
    current_period_start = EXCLUDED.current_period_start, current_period_end = EXCLUDED.current_period_end;
$$;

-- Grava "como" o usuário (auth.uid): as regras comerciais valem para quem
-- grava; o servidor e as migrations (sem usuário) são isentos.
CREATE OR REPLACE FUNCTION pg_temp.como(_uid text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', coalesce(_uid, ''), false) IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION pg_temp.ent(_uid uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public._entitlement_calcular(_uid)
$$;

-- 1. Ao aplicar, os limites estão DESLIGADOS: com assinatura ativa, a
--    quantidade não bloqueia (2 empresas num plano de 1).
SELECT pg_temp.confere((SELECT NOT limites_ativos AND modo_vigente = 'test' FROM public.config_cobranca), 'config nasce desligada e em test');
SELECT pg_temp.assinar('00000000-0000-0000-0000-000000000001', 'active', now() - interval '1 day', now() + interval '29 days');
SELECT pg_temp.como('00000000-0000-0000-0000-000000000001');
INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('T1A', 'Empresa Fictícia 1A', '00000000-0000-0000-0000-000000000001');
INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('T1B', 'Empresa Fictícia 1B', '00000000-0000-0000-0000-000000000001');
SELECT pg_temp.confere((pg_temp.ent('00000000-0000-0000-0000-000000000001')->>'pode_criar_empresa')::boolean, 'desligado: pode criar');

-- 1b. Regra 1 NÃO depende da flag: sem assinatura, mesmo desligado, recusa.
SELECT pg_temp.como('00000000-0000-0000-0000-000000000002');
SELECT pg_temp.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('T1X', 'Fictícia 1X', '00000000-0000-0000-0000-000000000002')$q$, 'ASSINATURA_NAO_ATIVA');
SELECT pg_temp.confere(NOT (pg_temp.ent('00000000-0000-0000-0000-000000000002')->>'pode_operar')::boolean, 'sem assinatura nao opera');
-- O servidor (sem usuário) continua isento.
SELECT pg_temp.como(NULL);
INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('T1S', 'Fictícia servidor', '00000000-0000-0000-0000-000000000002');

UPDATE public.config_cobranca SET limites_ativos = true;

-- 2. Conta sem assinatura (como as contas antigas): somente leitura.
SELECT pg_temp.como('00000000-0000-0000-0000-000000000002');
SELECT pg_temp.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('T2A', 'Fictícia 2A', '00000000-0000-0000-0000-000000000002')$q$, 'ASSINATURA_NAO_ATIVA');
SELECT pg_temp.espera_erro($q$UPDATE public.empresas SET nome = 'x' WHERE codigo = 'T1S'$q$, 'ASSINATURA_NAO_ATIVA');
SELECT pg_temp.confere(pg_temp.ent('00000000-0000-0000-0000-000000000002')->>'situacao' = 'sem_assinatura', 'sem assinatura');

-- 3. Ativa, limite 1: a segunda empresa é recusada.
SELECT pg_temp.assinar('00000000-0000-0000-0000-000000000003', 'active', now() - interval '1 day', now() + interval '29 days');
SELECT pg_temp.como('00000000-0000-0000-0000-000000000003');
INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('T3A', 'Fictícia 3A', '00000000-0000-0000-0000-000000000003');
SELECT pg_temp.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('T3B', 'Fictícia 3B', '00000000-0000-0000-0000-000000000003')$q$, 'LIMITE_EMPRESAS');

-- 4. Arquivar dentro do ciclo não libera a vaga até o fim do ciclo.
UPDATE public.empresas SET archived_at = now() WHERE codigo = 'T3A';
SELECT pg_temp.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('T3C', 'Fictícia 3C', '00000000-0000-0000-0000-000000000003')$q$, 'LIMITE_EMPRESAS');
-- ...mas reativar a própria empresa arquivada é permitido (é a mesma vaga).
UPDATE public.empresas SET archived_at = NULL WHERE codigo = 'T3A';

-- 5. Empresa arquivada antes do ciclo não ocupa vaga.
SELECT pg_temp.assinar('00000000-0000-0000-0000-000000000005', 'active', now() - interval '1 day', now() + interval '29 days');
SELECT pg_temp.como('00000000-0000-0000-0000-000000000005');
INSERT INTO public.empresas (codigo, nome, owner_user_id, archived_at)
  VALUES ('T5A', 'Fictícia 5A', '00000000-0000-0000-0000-000000000005', now() - interval '40 days');
INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('T5B', 'Fictícia 5B', '00000000-0000-0000-0000-000000000005');
-- Reativar a antiga agora estoura o limite.
SELECT pg_temp.espera_erro($q$UPDATE public.empresas SET archived_at = NULL WHERE codigo = 'T5A'$q$, 'LIMITE_EMPRESAS');

-- 6. Cancelada: leitura continua, criar empresa não.
SELECT pg_temp.assinar('00000000-0000-0000-0000-000000000006', 'canceled', now() - interval '40 days', now() - interval '10 days');
SELECT pg_temp.como('00000000-0000-0000-0000-000000000006');
SELECT pg_temp.confere(pg_temp.ent('00000000-0000-0000-0000-000000000006')->>'situacao' = 'cancelada', 'cancelada');
SELECT pg_temp.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('T6A', 'Fictícia 6A', '00000000-0000-0000-0000-000000000006')$q$, 'ASSINATURA_NAO_ATIVA');

-- 7. Tolerância: past_due há 3 dias passa; há 8 dias bloqueia.
SELECT pg_temp.assinar('00000000-0000-0000-0000-000000000007', 'past_due', now() - interval '3 days', now() + interval '27 days');
SELECT pg_temp.como('00000000-0000-0000-0000-000000000007');
SELECT pg_temp.confere(pg_temp.ent('00000000-0000-0000-0000-000000000007')->>'situacao' = 'tolerancia', 'tolerancia 3 dias');
INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('T7A', 'Fictícia 7A', '00000000-0000-0000-0000-000000000007');
SELECT pg_temp.assinar('00000000-0000-0000-0000-000000000007', 'past_due', now() - interval '8 days', now() + interval '22 days');
SELECT pg_temp.confere(pg_temp.ent('00000000-0000-0000-0000-000000000007')->>'situacao' = 'bloqueada', 'tolerancia vencida');
SELECT pg_temp.espera_erro($q$UPDATE public.empresas SET nome = 'x' WHERE codigo = 'T7A'$q$, 'ASSINATURA_NAO_ATIVA');

-- 8. Quota: com 2 respostas no ciclo (quota 2), ativar campanha é recusado;
--    resposta de antes do ciclo não conta.
SELECT pg_temp.assinar('00000000-0000-0000-0000-000000000008', 'active', now() - interval '5 days', now() + interval '25 days');
SELECT pg_temp.como('00000000-0000-0000-0000-000000000008');
INSERT INTO public.empresas (id, codigo, nome, owner_user_id)
  VALUES ('00000000-0000-0000-0000-0000000000e8', 'T8A', 'Fictícia 8A', '00000000-0000-0000-0000-000000000008');
INSERT INTO public.campanhas (id, empresa_id, nome, codigo)
  VALUES ('00000000-0000-0000-0000-0000000000c8', '00000000-0000-0000-0000-0000000000e8', 'Campanha fictícia', 'C8A');
INSERT INTO public.respostas (empresa_id, codigo_empresa, nome_empresa, answers, created_at) VALUES
  ('00000000-0000-0000-0000-0000000000e8', 'T8A', 'Fictícia 8A', '{}', now() - interval '10 days'),
  ('00000000-0000-0000-0000-0000000000e8', 'T8A', 'Fictícia 8A', '{}', now() - interval '1 day');
SELECT pg_temp.confere((pg_temp.ent('00000000-0000-0000-0000-000000000008')->>'respostas_consumidas')::int = 1, 'só 1 resposta no ciclo');
INSERT INTO public.respostas (empresa_id, codigo_empresa, nome_empresa, answers)
  VALUES ('00000000-0000-0000-0000-0000000000e8', 'T8A', 'Fictícia 8A', '{}');
SELECT pg_temp.confere((pg_temp.ent('00000000-0000-0000-0000-000000000008')->>'respostas_restantes')::int = 0, 'quota esgotada');
SELECT pg_temp.confere(NOT (pg_temp.ent('00000000-0000-0000-0000-000000000008')->>'pode_coletar')::boolean, 'nao pode coletar');
SELECT pg_temp.espera_erro($q$INSERT INTO public.campanhas (empresa_id, nome, codigo) VALUES ('00000000-0000-0000-0000-0000000000e8', 'Nova', 'C8B')$q$, 'QUOTA_ESGOTADA');
-- Campanha inativa pode ser criada (fica pronta para o próximo ciclo).
INSERT INTO public.campanhas (empresa_id, nome, codigo, ativa) VALUES ('00000000-0000-0000-0000-0000000000e8', 'Rascunho', 'C8C', false);
SELECT pg_temp.espera_erro($q$UPDATE public.campanhas SET ativa = true WHERE codigo = 'C8C'$q$, 'QUOTA_ESGOTADA');

-- 9. Campanha já ativa: editar o nome não é bloqueado, e ela NUNCA é desativada.
UPDATE public.campanhas SET nome = 'Renomeada' WHERE codigo = 'C8A';
SELECT pg_temp.confere((SELECT ativa FROM public.campanhas WHERE codigo = 'C8A'), 'campanha continua ativa');
-- Desativar é sempre permitido.
UPDATE public.campanhas SET ativa = false WHERE codigo = 'C8A';

-- 10. Admin não tem limite nem precisa de assinatura.
SELECT pg_temp.como('00000000-0000-0000-0000-00000000ad00');
INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('TADA', 'Fictícia Admin A', '00000000-0000-0000-0000-00000000ad00');
INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('TADB', 'Fictícia Admin B', '00000000-0000-0000-0000-00000000ad00');
SELECT pg_temp.confere(pg_temp.ent('00000000-0000-0000-0000-00000000ad00')->>'situacao' = 'admin', 'admin');

-- 11. Quem pode perguntar: o próprio, o admin, o servidor; outro usuário não; anon não.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', false);
SELECT pg_temp.confere(public.entitlement_da_conta('00000000-0000-0000-0000-000000000003')->>'situacao' = 'ativa', 'proprio usuario le');
SELECT pg_temp.espera_erro($q$SELECT public.entitlement_da_conta('00000000-0000-0000-0000-000000000008')$q$, 'NAO_AUTORIZADO');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000ad00', false);
SELECT pg_temp.confere(public.entitlement_da_conta('00000000-0000-0000-0000-000000000008') ? 'quota_mensal', 'admin le de outro');
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT pg_temp.confere(NOT has_function_privilege('anon', 'public.entitlement_da_conta(uuid)', 'EXECUTE'), 'anon nao executa');
SELECT pg_temp.confere(NOT has_function_privilege('authenticated', 'public._entitlement_calcular(uuid)', 'EXECUTE'), 'calculo interno fechado');

-- 12. Ativa com período vencido além da folga de 6h: bloqueada.
SELECT pg_temp.assinar('00000000-0000-0000-0000-000000000012', 'active', now() - interval '31 days', now() - interval '7 hours');
SELECT pg_temp.confere(pg_temp.ent('00000000-0000-0000-0000-000000000012')->>'situacao' = 'bloqueada', 'vencida alem da folga');
SELECT pg_temp.assinar('00000000-0000-0000-0000-000000000012', 'active', now() - interval '30 days', now() - interval '5 hours');
SELECT pg_temp.confere(pg_temp.ent('00000000-0000-0000-0000-000000000012')->>'situacao' = 'ativa', 'dentro da folga de 6h');

-- 13. Assinatura LIVE não conta enquanto o modo vigente é TEST.
SELECT pg_temp.assinar('00000000-0000-0000-0000-000000000013', 'active', now() - interval '1 day', now() + interval '29 days', 'live');
SELECT pg_temp.confere(pg_temp.ent('00000000-0000-0000-0000-000000000013')->>'situacao' = 'sem_assinatura', 'live ignorada em modo test');

-- 14. Regra nº 1: nenhum gatilho novo atua em respostas.
SELECT pg_temp.confere(NOT EXISTS (
  SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.respostas'::regclass AND tgname LIKE '%limite%'
), 'nenhum gatilho de limite em respostas');

SELECT 'OK: todos os testes de entitlement passaram' AS resultado;
