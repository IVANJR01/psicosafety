-- Coleta de respostas e arquivamento depois do Modelo A.
-- Roda depois de modelo-a.test.sql (usa o esquema `teste` e os 4 planos).
-- Entradas públicas chamadas como `anon`, igual ao questionário real.
-- Dados fictícios. Só Postgres local.
\pset tuples_only on
\pset format unaligned
\set ON_ERROR_STOP on

RESET ROLE;
SELECT teste.como(NULL);

-- Assinatura de link igual à de produção, com o segredo FICTÍCIO local.
CREATE FUNCTION teste.sig(_codigo text, _exp bigint) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT encode(extensions.hmac((lower(trim(_codigo)) || '|' || _exp)::bytea,
    public._get_secret('link_signing_secret')::bytea, 'sha256'), 'hex');
$$;
CREATE FUNCTION teste.amanha() RETURNS bigint LANGUAGE sql AS $$
  SELECT (extract(epoch FROM now() + interval '1 day') * 1000)::bigint;
$$;
CREATE FUNCTION teste.respostas_de(_codigo text) RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT count(*)::int FROM public.respostas r JOIN public.empresas e ON e.id = r.empresa_id
  WHERE e.codigo = _codigo;
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA teste TO authenticated, anon;

-- ---------------------------------------------------------------------------
-- Contas fictícias e estrutura (gravadas pelo servidor)
--   P  empresa_direta, Starter (1 empresa / 100), ativa — 2 campanhas
--   Q  empresa_direta, Professional, ativa                — conta "B"
--   N  empresa_direta SEM assinatura (empresa criada pelo servidor)
--   X  empresa_direta que vai cancelar
--   T  tolerância (past_due há 2 dias)   BL bloqueada (past_due há 10 dias)
--   AD admin dono de empresa · SD empresa sem dono (legado)
-- ---------------------------------------------------------------------------
INSERT INTO public.profiles (email, user_id, account_type, status) VALUES
  ('p@exemplo.test',  '000000c1-0000-0000-0000-000000000000', 'empresa_direta', 'active'),
  ('q@exemplo.test',  '000000c2-0000-0000-0000-000000000000', 'empresa_direta', 'active'),
  ('n@exemplo.test',  '000000c3-0000-0000-0000-000000000000', 'empresa_direta', 'active'),
  ('x@exemplo.test',  '000000c4-0000-0000-0000-000000000000', 'empresa_direta', 'active'),
  ('t@exemplo.test',  '000000c5-0000-0000-0000-000000000000', 'empresa_direta', 'active'),
  ('bl@exemplo.test', '000000c6-0000-0000-0000-000000000000', 'empresa_direta', 'active'),
  ('ad@exemplo.test', '000000c7-0000-0000-0000-000000000000', 'admin', 'active');
INSERT INTO public.user_roles (user_id, role) VALUES ('000000c7-0000-0000-0000-000000000000', 'admin');

SELECT teste.assinar('000000c1-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c001', 'active', now() - interval '1 day', now() + interval '29 days');
SELECT teste.assinar('000000c2-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c002', 'active', now() - interval '1 day', now() + interval '29 days');
SELECT teste.assinar('000000c4-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c002', 'active', now() - interval '1 day', now() + interval '29 days');
SELECT teste.assinar('000000c5-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c002', 'past_due', now() - interval '2 days', now() + interval '28 days');
SELECT teste.assinar('000000c6-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c002', 'past_due', now() - interval '10 days', now() + interval '20 days');

INSERT INTO public.empresas (id, codigo, nome, owner_user_id) VALUES
  ('e0c10000-0000-0000-0000-000000000001', 'COLP', 'Empresa P', '000000c1-0000-0000-0000-000000000000'),
  ('e0c20000-0000-0000-0000-000000000001', 'COLQ', 'Empresa Q', '000000c2-0000-0000-0000-000000000000'),
  ('e0c20000-0000-0000-0000-000000000002', 'COLQ2', 'Empresa Q sem campanha', '000000c2-0000-0000-0000-000000000000'),
  ('e0c30000-0000-0000-0000-000000000001', 'COLN', 'Empresa N', '000000c3-0000-0000-0000-000000000000'),
  ('e0c40000-0000-0000-0000-000000000001', 'COLX', 'Empresa X', '000000c4-0000-0000-0000-000000000000'),
  ('e0c50000-0000-0000-0000-000000000001', 'COLT', 'Empresa T', '000000c5-0000-0000-0000-000000000000'),
  ('e0c60000-0000-0000-0000-000000000001', 'COLBL', 'Empresa BL', '000000c6-0000-0000-0000-000000000000'),
  ('e0c70000-0000-0000-0000-000000000001', 'COLAD', 'Empresa do admin', '000000c7-0000-0000-0000-000000000000'),
  ('e0c80000-0000-0000-0000-000000000001', 'COLSD', 'Empresa sem dono', NULL);
INSERT INTO public.campanhas (id, empresa_id, nome, codigo, inicio) VALUES
  ('ca0c1000-0000-0000-0000-000000000001', 'e0c10000-0000-0000-0000-000000000001', 'P campanha 1', 'CAMP-P1', now() - interval '2 hours'),
  ('ca0c1000-0000-0000-0000-000000000002', 'e0c10000-0000-0000-0000-000000000001', 'P campanha 2', 'CAMP-P2', now() - interval '1 hour'),
  ('ca0c2000-0000-0000-0000-000000000001', 'e0c20000-0000-0000-0000-000000000001', 'Q campanha',   'CAMP-Q1', now() - interval '1 hour'),
  ('ca0c3000-0000-0000-0000-000000000001', 'e0c30000-0000-0000-0000-000000000001', 'N campanha',   'CAMP-N1', now() - interval '1 hour'),
  ('ca0c4000-0000-0000-0000-000000000001', 'e0c40000-0000-0000-0000-000000000001', 'X campanha',   'CAMP-X1', now() - interval '1 hour'),
  ('ca0c5000-0000-0000-0000-000000000001', 'e0c50000-0000-0000-0000-000000000001', 'T campanha',   'CAMP-T1', now() - interval '1 hour'),
  ('ca0c6000-0000-0000-0000-000000000001', 'e0c60000-0000-0000-0000-000000000001', 'BL campanha',  'CAMP-BL1', now() - interval '1 hour'),
  ('ca0c7000-0000-0000-0000-000000000001', 'e0c70000-0000-0000-0000-000000000001', 'AD campanha',  'CAMP-AD1', now() - interval '1 hour'),
  ('ca0c8000-0000-0000-0000-000000000001', 'e0c80000-0000-0000-0000-000000000001', 'SD campanha',  'CAMP-SD1', now() - interval '1 hour'),
  -- campanha futura e encerrada de P (não podem ser escolhidas pelo código da empresa)
  ('ca0c1000-0000-0000-0000-000000000003', 'e0c10000-0000-0000-0000-000000000001', 'P futura',     'CAMP-PF', now() + interval '1 day'),
  ('ca0c1000-0000-0000-0000-000000000004', 'e0c10000-0000-0000-0000-000000000001', 'P encerrada',  'CAMP-PE', now() - interval '10 days');
UPDATE public.campanhas SET fim = now() - interval '1 day' WHERE codigo = 'CAMP-PE';

UPDATE public.config_cobranca SET limites_ativos = true;

-- ===========================================================================
-- 1. Funções internas fechadas; ninguém grava resposta direto.
-- ===========================================================================
SELECT teste.confere(NOT has_function_privilege('anon', 'public._registrar_resposta(uuid,text,text,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public._registrar_resposta(uuid,text,text,jsonb)', 'EXECUTE'), '_registrar_resposta fechada');
SELECT teste.confere(NOT has_function_privilege('anon', 'public._campanha_do_codigo(text)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public._motivo_bloqueio_coleta(uuid)', 'EXECUTE'), 'auxiliares fechadas');
SELECT teste.confere(has_function_privilege('anon', 'public.submeter_resposta_publica(text,text,text,jsonb,bigint)', 'EXECUTE')
  AND has_function_privilege('anon', 'public.get_empresa_publica(text)', 'EXECUTE'), 'entradas publicas abertas como em producao');
SET ROLE anon;
SELECT teste.como(NULL);
SELECT teste.espera_erro($q$INSERT INTO public.respostas (empresa_id, codigo_empresa, nome_empresa, answers) VALUES ('e0c10000-0000-0000-0000-000000000001', 'COLP', 'x', '{}')$q$, 'row-level security');
RESET ROLE;
SET ROLE authenticated;
SELECT teste.como('000000c1-0000-0000-0000-000000000000');
SELECT teste.espera_erro($q$INSERT INTO public.respostas (empresa_id, codigo_empresa, nome_empresa, answers) VALUES ('e0c10000-0000-0000-0000-000000000001', 'COLP', 'x', '{}')$q$, 'row-level security');
RESET ROLE;

-- ===========================================================================
-- 2. Código da empresa: só acha a campanha vigente; sem campanha, não coleta.
-- ===========================================================================
SET ROLE anon;
SELECT teste.como(NULL);
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_publica('COLQ2', NULL, NULL, '{}')$q$, 'COLETA_SEM_CAMPANHA');
SELECT teste.espera_erro(format($q$SELECT public.submeter_resposta_assinada('COLQ2', %s, %L, NULL, NULL, '{}')$q$, teste.amanha(), teste.sig('COLQ2', teste.amanha())), 'COLETA_SEM_CAMPANHA');
SELECT teste.confere((public.get_empresa_publica('COLQ2')->>'coleta_disponivel')::boolean = false
  AND public.get_empresa_publica('COLQ2')->>'motivo' = 'COLETA_SEM_CAMPANHA'
  AND public.get_empresa_publica('COLQ2')->>'campanha_codigo' IS NULL, 'abertura sem campanha: indisponivel');
SELECT teste.confere(teste.respostas_de('COLQ2') = 0, 'nada gravado sem campanha');
-- Com campanha vigente: o código da empresa leva à campanha mais recente (P2).
SELECT teste.confere(public.get_empresa_publica('COLP')->>'campanha_codigo' = 'CAMP-P2'
  AND (public.get_empresa_publica('COLP')->>'coleta_disponivel')::boolean, 'abertura pelo codigo da empresa usa a campanha vigente');
SELECT public.submeter_resposta_publica('COLP', NULL, NULL, '{"q1":1}') IS NOT NULL;
RESET ROLE;
SELECT teste.confere((SELECT campanha_id FROM public.respostas WHERE codigo_empresa = 'COLP' ORDER BY created_at DESC LIMIT 1) = 'ca0c1000-0000-0000-0000-000000000002', 'resposta ligada a campanha vigente');
-- Campanha futura ou encerrada não é escolhida nem aceita.
SET ROLE anon;
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_campanha('CAMP-PF', NULL, NULL, '{}')$q$, 'campanha_nao_iniciada');
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_campanha('CAMP-PE', NULL, NULL, '{}')$q$, 'campanha_encerrada');
SELECT teste.confere(public.get_empresa_publica('CAMP-PE') IS NULL, 'link de campanha encerrada nao abre');
-- Link assinado: assinatura e validade continuam obrigatórias.
SELECT teste.espera_erro(format($q$SELECT public.submeter_resposta_assinada('COLP', %s, %L, NULL, NULL, '{}')$q$, teste.amanha(), repeat('0', 64)), 'assinatura_invalida');
SELECT teste.espera_erro(format($q$SELECT public.submeter_resposta_assinada('COLP', %s, %L, NULL, NULL, '{}')$q$, 1000, teste.sig('COLP', 1000)), 'link_expirado');
SELECT public.submeter_resposta_assinada('COLP', teste.amanha(), teste.sig('COLP', teste.amanha()), NULL, NULL, '{"q1":2}') IS NOT NULL;
-- Link de campanha: grava na empresa da campanha.
SELECT public.submeter_resposta_campanha('CAMP-P1', NULL, NULL, '{"q1":3}') IS NOT NULL;
RESET ROLE;
SELECT teste.confere(teste.respostas_de('COLP') = 3, 'P recebeu 3 respostas (empresa, assinado, campanha)');
SELECT teste.confere(NOT EXISTS (SELECT 1 FROM public.respostas WHERE codigo_empresa = 'COLP' AND campanha_id IS NULL), 'nenhuma resposta nova sem campanha');

-- ===========================================================================
-- 3. Sem assinatura (N): não abre, não coleta, não consome quota, e o código
--    da empresa não contorna.
-- ===========================================================================
SET ROLE anon;
SELECT teste.confere(public.get_empresa_publica('COLN')->>'motivo' = 'COLETA_BLOQUEADA'
  AND public.get_empresa_publica('CAMP-N1')->>'motivo' = 'COLETA_BLOQUEADA', 'sem assinatura: questionario nao abre');
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_campanha('CAMP-N1', NULL, NULL, '{}')$q$, 'COLETA_BLOQUEADA');
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_publica('COLN', NULL, NULL, '{}')$q$, 'COLETA_BLOQUEADA');
SELECT teste.espera_erro(format($q$SELECT public.submeter_resposta_assinada('COLN', %s, %L, NULL, NULL, '{}')$q$, teste.amanha(), teste.sig('COLN', teste.amanha())), 'COLETA_BLOQUEADA');
RESET ROLE;
SELECT teste.confere(teste.respostas_de('COLN') = 0, 'sem assinatura: nada gravado');
-- Mesmo com a Regra 2 desligada, a assinatura continua obrigatória.
UPDATE public.config_cobranca SET limites_ativos = false;
SET ROLE anon;
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_publica('COLN', NULL, NULL, '{}')$q$, 'COLETA_BLOQUEADA');
RESET ROLE;
UPDATE public.config_cobranca SET limites_ativos = true;

-- ===========================================================================
-- 4. Tolerância coleta; bloqueada não; admin e empresa sem dono coletam.
-- ===========================================================================
SET ROLE anon;
SELECT public.submeter_resposta_campanha('CAMP-T1', NULL, NULL, '{}') IS NOT NULL;
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_campanha('CAMP-BL1', NULL, NULL, '{}')$q$, 'COLETA_BLOQUEADA');
SELECT public.submeter_resposta_publica('COLAD', NULL, NULL, '{}') IS NOT NULL;
SELECT public.submeter_resposta_publica('COLSD', NULL, NULL, '{}') IS NOT NULL;
RESET ROLE;
SELECT teste.confere(teste.respostas_de('COLT') = 1 AND teste.respostas_de('COLBL') = 0
  AND teste.respostas_de('COLAD') = 1 AND teste.respostas_de('COLSD') = 1, 'tolerancia/bloqueada/admin/sem dono');

-- ===========================================================================
-- 5. Cancelamento (X): ativa → coleta; cancelada → nada novo por nenhum
--    caminho; leitura e exportação continuam; nada apagado.
-- ===========================================================================
SET ROLE anon;
SELECT public.submeter_resposta_campanha('CAMP-X1', NULL, NULL, '{}') IS NOT NULL;
RESET ROLE;
SELECT teste.assinar('000000c4-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c002', 'canceled', now() - interval '40 days', now() - interval '10 days');
SELECT teste.confere((SELECT ativa FROM public.campanhas WHERE codigo = 'CAMP-X1'), 'campanha de X segue marcada ativa (sem mudanca silenciosa)');
SET ROLE anon;
SELECT teste.confere(public.get_empresa_publica('CAMP-X1')->>'motivo' = 'COLETA_BLOQUEADA', 'cancelada: questionario nao abre');
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_campanha('CAMP-X1', NULL, NULL, '{}')$q$, 'COLETA_BLOQUEADA');
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_publica('COLX', NULL, NULL, '{}')$q$, 'COLETA_BLOQUEADA');
SELECT teste.espera_erro(format($q$SELECT public.submeter_resposta_assinada('COLX', %s, %L, NULL, NULL, '{}')$q$, teste.amanha(), teste.sig('COLX', teste.amanha())), 'COLETA_BLOQUEADA');
RESET ROLE;
SET ROLE authenticated;
SELECT teste.como('000000c4-0000-0000-0000-000000000000');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.respostas WHERE codigo_empresa = 'COLX'$q$) = 1, 'cancelada le/exporta a resposta antiga');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.campanhas WHERE codigo = 'CAMP-X1'$q$) = 1, 'cancelada le a campanha');
RESET ROLE;
SELECT teste.confere(teste.respostas_de('COLX') = 1, 'nada apagado, nada novo');

-- ===========================================================================
-- 6. Quota (Starter = 100) com duas campanhas da mesma conta.
-- ===========================================================================
-- P já tem 3 respostas no ciclo; o servidor completa até 98.
INSERT INTO public.respostas (empresa_id, codigo_empresa, nome_empresa, answers, campanha_id)
  SELECT 'e0c10000-0000-0000-0000-000000000001', 'COLP', 'Empresa P', '{}', 'ca0c1000-0000-0000-0000-000000000001'
  FROM generate_series(1, 95);
SET ROLE anon;
SELECT public.submeter_resposta_campanha('CAMP-P1', NULL, NULL, '{}') IS NOT NULL;  -- 99
SELECT public.submeter_resposta_campanha('CAMP-P2', NULL, NULL, '{}') IS NOT NULL;  -- 100 (limite exato)
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_campanha('CAMP-P1', NULL, NULL, '{}')$q$, 'QUOTA_ESGOTADA');
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_campanha('CAMP-P2', NULL, NULL, '{}')$q$, 'QUOTA_ESGOTADA');
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_publica('COLP', NULL, NULL, '{}')$q$, 'QUOTA_ESGOTADA');
SELECT teste.espera_erro(format($q$SELECT public.submeter_resposta_assinada('COLP', %s, %L, NULL, NULL, '{}')$q$, teste.amanha(), teste.sig('COLP', teste.amanha())), 'QUOTA_ESGOTADA');
SELECT teste.confere(public.get_empresa_publica('COLP')->>'motivo' = 'QUOTA_ESGOTADA', 'quota esgotada: questionario nao abre');
RESET ROLE;
SELECT teste.confere(teste.respostas_de('COLP') = 100, 'exatamente 100 respostas');
SELECT teste.confere((public._entitlement_calcular('000000c1-0000-0000-0000-000000000000')->>'respostas_consumidas')::int = 100, 'entitlement conta 100');
-- Respostas de outra conta não consomem a quota de P.
SET ROLE anon;
SELECT public.submeter_resposta_campanha('CAMP-Q1', NULL, NULL, '{}') IS NOT NULL;
RESET ROLE;
SELECT teste.confere((public._entitlement_calcular('000000c1-0000-0000-0000-000000000000')->>'respostas_consumidas')::int = 100
  AND (public._entitlement_calcular('000000c2-0000-0000-0000-000000000000')->>'respostas_consumidas')::int = 1, 'quota por conta');
-- Novo ciclo: volta a coletar.
SELECT teste.assinar('000000c1-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c001', 'active', now() + interval '1 second', now() + interval '30 days');
SELECT pg_sleep(1.1);
SET ROLE anon;
SELECT public.submeter_resposta_campanha('CAMP-P1', NULL, NULL, '{}') IS NOT NULL;
RESET ROLE;
SELECT teste.confere((public._entitlement_calcular('000000c1-0000-0000-0000-000000000000')->>'respostas_consumidas')::int = 1, 'novo ciclo');

-- ===========================================================================
-- 7. A × B pelo caminho anônimo e logado: o código de B só grava em B,
--    nunca em A, nunca consome a quota de A; A não lê nada de B.
-- ===========================================================================
SET ROLE authenticated;
SELECT teste.como('000000c1-0000-0000-0000-000000000000');
SELECT public.submeter_resposta_campanha('CAMP-Q1', NULL, NULL, '{"de":"logado A"}') IS NOT NULL;
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.respostas WHERE empresa_id = 'e0c20000-0000-0000-0000-000000000001'$q$) = 0, 'A nao le respostas de B');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.campanhas WHERE codigo = 'CAMP-Q1'$q$) = 0, 'A nao le campanha de B');
SELECT teste.espera_erro($q$SELECT public.arquivar_empresa('COLQ')$q$, 'permissao_negada');
SELECT teste.confere(teste.linhas($q$UPDATE public.empresas SET nome = 'x' WHERE codigo = 'COLQ'$q$) = 0, 'A nao edita B');
SELECT teste.espera_erro($q$INSERT INTO public.campanhas (empresa_id, nome, codigo) VALUES ('e0c20000-0000-0000-0000-000000000001', 'Intrusa', 'CAMP-INV')$q$, 'row-level security');
RESET ROLE;
SELECT teste.confere((SELECT empresa_id FROM public.respostas WHERE answers->>'de' = 'logado A') = 'e0c20000-0000-0000-0000-000000000001', 'codigo de B grava em B');
SELECT teste.confere((public._entitlement_calcular('000000c1-0000-0000-0000-000000000000')->>'respostas_consumidas')::int = 1, 'quota de A intacta');

-- ===========================================================================
-- 8. Arquivamento: uma função só (a de produção), admin e dono.
-- ===========================================================================
SELECT teste.confere((SELECT count(*) FROM pg_proc WHERE proname = 'arquivar_empresa' AND pronamespace = 'public'::regnamespace) = 1
  AND to_regprocedure('public.arquivar_empresa(text)') IS NOT NULL
  AND to_regprocedure('public.arquivar_empresa(uuid)') IS NULL, 'uma unica arquivar_empresa(text)');
SELECT teste.confere(NOT has_function_privilege('anon', 'public.arquivar_empresa(text)', 'EXECUTE'), 'anon nao arquiva');
-- Respostas e campanhas de T antes.
SET ROLE authenticated;
-- Dono sem assinatura (N) e dono cancelado (X): recusado.
SELECT teste.como('000000c3-0000-0000-0000-000000000000');
SELECT teste.espera_erro($q$SELECT public.arquivar_empresa('COLN')$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.como('000000c4-0000-0000-0000-000000000000');
SELECT teste.espera_erro($q$SELECT public.arquivar_empresa('COLX')$q$, 'ASSINATURA_NAO_ATIVA');
-- Outra conta, inexistente: mesmo erro para quem não é admin.
SELECT teste.como('000000c5-0000-0000-0000-000000000000');
SELECT teste.espera_erro($q$SELECT public.arquivar_empresa('COLP')$q$, 'permissao_negada');
SELECT teste.espera_erro($q$SELECT public.arquivar_empresa('NAO-EXISTE')$q$, 'permissao_negada');
-- Dono em dia (tolerância) arquiva a própria; campanhas desativadas.
SELECT public.arquivar_empresa('colt');
SELECT teste.espera_erro($q$SELECT public.arquivar_empresa('COLT')$q$, 'permissao_negada');
-- Reativar: o dono não consegue.
SELECT teste.confere(teste.linhas($q$UPDATE public.empresas SET archived_at = NULL WHERE codigo = 'COLT'$q$) = 0, 'dono nao reativa');
-- Admin arquiva empresa de cliente (comportamento de produção).
SELECT teste.como('000000c7-0000-0000-0000-000000000000');
SELECT teste.espera_erro($q$SELECT public.arquivar_empresa('NAO-EXISTE')$q$, 'empresa_nao_encontrada_ou_ja_arquivada');
SELECT teste.espera_erro($q$SELECT public.arquivar_empresa('COLT')$q$, 'empresa_nao_encontrada_ou_ja_arquivada');
SELECT public.arquivar_empresa('COLBL');
-- Admin também não reativa pela API (a política restritiva vale para todos).
SELECT teste.confere(teste.linhas($q$UPDATE public.empresas SET archived_at = NULL WHERE codigo = 'COLBL'$q$) = 0, 'admin nao reativa pela API');
RESET ROLE;
SELECT teste.confere((SELECT archived_at IS NOT NULL FROM public.empresas WHERE codigo = 'COLT')
  AND NOT EXISTS (SELECT 1 FROM public.campanhas WHERE empresa_id = 'e0c50000-0000-0000-0000-000000000001' AND ativa), 'dono arquivou e campanhas desativadas');
SELECT teste.confere((SELECT archived_at IS NOT NULL FROM public.empresas WHERE codigo = 'COLBL')
  AND NOT EXISTS (SELECT 1 FROM public.campanhas WHERE empresa_id = 'e0c60000-0000-0000-0000-000000000001' AND ativa), 'admin arquivou e campanhas desativadas');
SELECT teste.confere(teste.respostas_de('COLT') = 1, 'respostas preservadas ao arquivar');
SELECT teste.confere((SELECT archived_at IS NULL FROM public.empresas WHERE codigo = 'COLN')
  AND (SELECT archived_at IS NULL FROM public.empresas WHERE codigo = 'COLX')
  AND (SELECT archived_at IS NULL FROM public.empresas WHERE codigo = 'COLP'), 'recusas nao arquivaram nada');
-- Empresa arquivada não coleta por nenhum caminho.
SET ROLE anon;
SELECT teste.confere(public.get_empresa_publica('COLT') IS NULL AND public.get_empresa_publica('CAMP-T1') IS NULL, 'arquivada nao abre');
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_campanha('CAMP-T1', NULL, NULL, '{}')$q$, 'campanha_nao_encontrada');
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_publica('COLT', NULL, NULL, '{}')$q$, 'COLETA_SEM_CAMPANHA');
RESET ROLE;
-- Reativação só pelo servidor (sem usuário): continua possível.
UPDATE public.empresas SET archived_at = NULL WHERE codigo = 'COLBL';
SELECT teste.confere((SELECT archived_at IS NULL FROM public.empresas WHERE codigo = 'COLBL'), 'servidor reativa');

-- Importação do admin continua igual (não passa pela regra de coleta).
SET ROLE authenticated;
SELECT teste.como('000000c7-0000-0000-0000-000000000000');
SELECT public.inserir_resposta_admin('COLN', NULL, NULL, '{"importada":true}', now() - interval '400 days') IS NOT NULL;
SELECT teste.como('000000c1-0000-0000-0000-000000000000');
SELECT teste.espera_erro($q$SELECT public.inserir_resposta_admin('COLP', NULL, NULL, '{}', NULL)$q$, 'permissao_negada');
RESET ROLE;
SELECT teste.confere(teste.respostas_de('COLN') = 1, 'importacao do admin preservada');

-- ===========================================================================
-- 9. Limite de respostas de cada um dos 4 planos, pelo envio real:
--    limite-1 já usadas → 1 aceita (limite exato) → a próxima é recusada.
-- ===========================================================================
UPDATE public.config_cobranca SET limites_ativos = true;
DO $$
DECLARE
  r record;
  v_user uuid;
  v_emp uuid;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('00000000-0000-0000-0000-00000000c001'::uuid, 'Starter', 100, 1),
    ('00000000-0000-0000-0000-00000000c002'::uuid, 'Professional', 300, 2),
    ('00000000-0000-0000-0000-00000000c003'::uuid, 'Pro', 800, 3),
    ('00000000-0000-0000-0000-00000000c004'::uuid, 'Enterprise', 2500, 4)
  ) AS t(plano, nome, limite, n) LOOP
    IF (SELECT max_avaliacoes FROM public.plans WHERE id = r.plano) <> r.limite THEN
      RAISE EXCEPTION 'FALHOU: % deveria ter % respostas/mês', r.nome, r.limite;
    END IF;
    v_user := ('000000d' || r.n || '-0000-0000-0000-000000000000')::uuid;
    v_emp := ('e0d' || r.n || '0000-0000-0000-0000-000000000001')::uuid;
    INSERT INTO public.profiles (email, user_id, account_type, status)
      VALUES ('plano' || r.n || '@exemplo.test', v_user, 'empresa_direta', 'active');
    PERFORM teste.assinar(v_user, r.plano, 'active', now() - interval '1 day', now() + interval '29 days');
    INSERT INTO public.empresas (id, codigo, nome, owner_user_id) VALUES (v_emp, 'PL' || r.n, 'Plano ' || r.nome, v_user);
    INSERT INTO public.campanhas (empresa_id, nome, codigo, inicio) VALUES (v_emp, 'Plano ' || r.nome, 'CAMP-PL' || r.n, now() - interval '1 hour');
    INSERT INTO public.respostas (empresa_id, codigo_empresa, nome_empresa, answers)
      SELECT v_emp, 'PL' || r.n, 'x', '{}' FROM generate_series(1, r.limite - 1);
  END LOOP;
END $$;
SET ROLE anon;
SELECT public.submeter_resposta_campanha('CAMP-PL1', NULL, NULL, '{}') IS NOT NULL;
SELECT public.submeter_resposta_campanha('CAMP-PL2', NULL, NULL, '{}') IS NOT NULL;
SELECT public.submeter_resposta_campanha('CAMP-PL3', NULL, NULL, '{}') IS NOT NULL;
SELECT public.submeter_resposta_campanha('CAMP-PL4', NULL, NULL, '{}') IS NOT NULL;
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_campanha('CAMP-PL1', NULL, NULL, '{}')$q$, 'QUOTA_ESGOTADA');
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_campanha('CAMP-PL2', NULL, NULL, '{}')$q$, 'QUOTA_ESGOTADA');
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_campanha('CAMP-PL3', NULL, NULL, '{}')$q$, 'QUOTA_ESGOTADA');
SELECT teste.espera_erro($q$SELECT public.submeter_resposta_campanha('CAMP-PL4', NULL, NULL, '{}')$q$, 'QUOTA_ESGOTADA');
RESET ROLE;
SELECT teste.confere(teste.respostas_de('PL1') = 100 AND teste.respostas_de('PL2') = 300
  AND teste.respostas_de('PL3') = 800 AND teste.respostas_de('PL4') = 2500, 'cada plano para exatamente no limite');
-- Com a Regra 2 desligada (como está em produção), a quota não bloqueia;
-- a assinatura continua obrigatória (testado na seção 3).
UPDATE public.config_cobranca SET limites_ativos = false;
SET ROLE anon;
SELECT public.submeter_resposta_campanha('CAMP-PL1', NULL, NULL, '{}') IS NOT NULL;
RESET ROLE;
SELECT teste.confere(teste.respostas_de('PL1') = 101, 'limites desligados: excedente aceito e contado');

SELECT teste.como(NULL);
UPDATE public.config_cobranca SET limites_ativos = false;
SELECT 'OK: todos os testes de coleta e arquivamento passaram';
