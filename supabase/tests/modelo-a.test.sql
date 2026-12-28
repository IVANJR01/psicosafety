-- Testes do Modelo A (conta cliente dona das próprias empresas), com as
-- permissões (RLS) REAIS: tudo roda como o papel `authenticated` do Supabase,
-- com auth.uid() simulado. Rodar SÓ num Postgres local. Dados fictícios.
\pset tuples_only on
\pset format unaligned
\set ON_ERROR_STOP on

-- Ajudantes num esquema próprio, executáveis pelo papel authenticated.
DROP SCHEMA IF EXISTS teste CASCADE;
CREATE SCHEMA teste;
GRANT USAGE ON SCHEMA teste TO authenticated, anon;

CREATE FUNCTION teste.espera_erro(_sql text, _codigo text) RETURNS void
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

CREATE FUNCTION teste.confere(_cond boolean, _msg text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT coalesce(_cond, false) THEN RAISE EXCEPTION 'FALHOU: %', _msg; END IF;
END $$;

-- Quantas linhas o comando afetou (UPDATE/DELETE barrado pela RLS = 0).
CREATE FUNCTION teste.linhas(_sql text) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE _n integer;
BEGIN
  EXECUTE _sql;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;

CREATE FUNCTION teste.conta(_sql text) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE _n integer;
BEGIN
  EXECUTE 'SELECT count(*) FROM (' || _sql || ') x' INTO _n;
  RETURN _n;
END $$;

CREATE FUNCTION teste.como(_uid text) RETURNS void
LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', coalesce(_uid, ''), false) IS NOT NULL;
$$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA teste TO authenticated, anon;

-- Assinar (feito pelo "webhook", como superusuário).
CREATE FUNCTION teste.assinar(_uid uuid, _plano uuid, _status text, _inicio timestamptz, _fim timestamptz)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.assinaturas (user_id, modo, stripe_customer_id, stripe_subscription_id, plan_id, status, current_period_start, current_period_end)
  VALUES (_uid, 'test', 'cus_ma_' || _uid::text, 'sub_ma_' || _uid::text, _plano, _status, _inicio, _fim)
  ON CONFLICT (user_id, modo) DO UPDATE SET plan_id = EXCLUDED.plan_id, status = EXCLUDED.status,
    current_period_start = EXCLUDED.current_period_start, current_period_end = EXCLUDED.current_period_end;
$$;

-- ---------------------------------------------------------------------------
-- Contas fictícias
--   A  empresa_direta (Starter)          B  empresa_direta (Professional)
--   C  consultor (Starter)               D  admin
--   E  técnico interno (sem perfil)      F  "conta antiga": empresa_direta
--   G  empresa_direta que cancela           ACTIVE, sem assinatura
-- Planos oficiais (criados no teste do catálogo):
--   c001 Starter 1/100 · c002 Professional 3/300 · c003 Pro 8/800 · c004 Enterprise 25/2500
-- ---------------------------------------------------------------------------
INSERT INTO public.profiles (email, user_id, account_type, status) VALUES
  ('a@exemplo.test', '0000000a-0000-0000-0000-000000000000', 'empresa_direta', 'active'),
  ('b@exemplo.test', '0000000b-0000-0000-0000-000000000000', 'empresa_direta', 'active'),
  ('c@exemplo.test', '0000000c-0000-0000-0000-000000000000', 'consultor', 'active'),
  ('d@exemplo.test', '0000000d-0000-0000-0000-000000000000', 'admin', 'active'),
  ('f@exemplo.test', '0000000f-0000-0000-0000-000000000000', 'empresa_direta', 'active'),
  ('g@exemplo.test', '00000009-0000-0000-0000-000000000000', 'empresa_direta', 'active');
INSERT INTO public.user_roles (user_id, role) VALUES
  ('0000000c-0000-0000-0000-000000000000', 'consultor'),
  ('0000000d-0000-0000-0000-000000000000', 'admin'),
  ('0000000e-0000-0000-0000-000000000000', 'tecnico');

SELECT teste.assinar('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c001', 'active', now() - interval '2 days', now() + interval '28 days');
SELECT teste.assinar('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c002', 'active', now() - interval '2 days', now() + interval '28 days');
SELECT teste.assinar('0000000c-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c001', 'active', now() - interval '2 days', now() + interval '28 days');
SELECT teste.assinar('00000009-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c002', 'active', now() - interval '2 days', now() + interval '28 days');

UPDATE public.config_cobranca SET limites_ativos = false;

-- ===========================================================================
-- 1. Conta antiga (empresa_direta, status ACTIVE, sem assinatura): NÃO cria,
--    com a flag desligada e ligada. O status do perfil não dá acesso.
-- ===========================================================================
SET ROLE authenticated;
SELECT teste.como('0000000f-0000-0000-0000-000000000000');
SELECT teste.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('MAF1', 'Antiga', '0000000f-0000-0000-0000-000000000000')$q$, 'ASSINATURA_NAO_ATIVA');
RESET ROLE;
UPDATE public.config_cobranca SET limites_ativos = true;
SET ROLE authenticated;
SELECT teste.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('MAF2', 'Antiga', '0000000f-0000-0000-0000-000000000000')$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.confere(public.entitlement_da_conta('0000000f-0000-0000-0000-000000000000')->>'situacao' = 'sem_assinatura', 'antiga = sem assinatura');
-- Nem criando empresa "para outra pessoa".
SELECT teste.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('MAF3', 'Antiga', '0000000a-0000-0000-0000-000000000000')$q$, 'row-level security');
RESET ROLE;
UPDATE public.config_cobranca SET limites_ativos = false;

-- ===========================================================================
-- 2. A (empresa_direta, Starter): cria, lê, altera e arquiva a própria;
--    não transfere, não exclui, não reativa sozinha.
-- ===========================================================================
SET ROLE authenticated;
SELECT teste.como('0000000a-0000-0000-0000-000000000000');
INSERT INTO public.empresas (id, codigo, nome, owner_user_id) VALUES ('ea000000-0000-0000-0000-000000000001', 'MAA1', 'Empresa A1', '0000000a-0000-0000-0000-000000000000');
-- Flag desligada: a quantidade não bloqueia (2 num plano de 1).
INSERT INTO public.empresas (id, codigo, nome, owner_user_id) VALUES ('ea000000-0000-0000-0000-000000000002', 'MAA2', 'Empresa A2', '0000000a-0000-0000-0000-000000000000');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.empresas$q$) = 2, 'A ve so as suas 2 empresas');
SELECT teste.confere(teste.linhas($q$UPDATE public.empresas SET nome = 'Empresa A1 editada' WHERE id = 'ea000000-0000-0000-0000-000000000001'$q$) = 1, 'A edita a propria');
-- UPDATE direto não arquiva (política restritiva de produção); a função sim.
SELECT teste.espera_erro($q$UPDATE public.empresas SET archived_at = now() WHERE id = 'ea000000-0000-0000-0000-000000000002'$q$, 'row-level security');
SELECT public.arquivar_empresa('ea000000-0000-0000-0000-000000000002');
SELECT teste.confere(teste.linhas($q$UPDATE public.empresas SET archived_at = NULL WHERE id = 'ea000000-0000-0000-0000-000000000002'$q$) = 0, 'A nao reativa (so admin)');
SELECT teste.espera_erro($q$UPDATE public.empresas SET owner_user_id = '0000000b-0000-0000-0000-000000000000' WHERE id = 'ea000000-0000-0000-0000-000000000001'$q$, 'row-level security');
SELECT teste.confere(teste.linhas($q$DELETE FROM public.empresas WHERE id = 'ea000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao exclui');
-- Criar empresa com outro dono: recusado.
SELECT teste.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('MAAX', 'Falsa', '0000000b-0000-0000-0000-000000000000')$q$, 'row-level security');
SELECT teste.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('MAAN', 'Sem dono', NULL)$q$, 'row-level security');
RESET ROLE;
SELECT teste.confere((SELECT owner_user_id FROM public.empresas WHERE id = 'ea000000-0000-0000-0000-000000000001') = '0000000a-0000-0000-0000-000000000000', 'dono nao mudou');
SELECT teste.confere((SELECT archived_at IS NOT NULL FROM public.empresas WHERE id = 'ea000000-0000-0000-0000-000000000002'), 'A2 segue arquivada');
-- Com a flag ligada: a 3ª empresa (A1 ativa + A2 arquivada no ciclo) passa do limite 1.
UPDATE public.config_cobranca SET limites_ativos = true;
SET ROLE authenticated;
SELECT teste.como('0000000a-0000-0000-0000-000000000000');
SELECT teste.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('MAA3', 'Empresa A3', '0000000a-0000-0000-0000-000000000000')$q$, 'LIMITE_EMPRESAS');

-- Estrutura própria de A.
INSERT INTO public.empresa_setores (id, empresa_id, nome) VALUES
  ('5a000000-0000-0000-0000-000000000001', 'ea000000-0000-0000-0000-000000000001', 'Setor A1'),
  ('5a000000-0000-0000-0000-000000000002', 'ea000000-0000-0000-0000-000000000001', 'Setor A2');
INSERT INTO public.empresa_funcoes (empresa_id, nome, setor_id) VALUES ('ea000000-0000-0000-0000-000000000001', 'Função A', '5a000000-0000-0000-0000-000000000001');
INSERT INTO public.campanhas (id, empresa_id, nome, codigo, ativa) VALUES ('ca000000-0000-0000-0000-000000000001', 'ea000000-0000-0000-0000-000000000001', 'Campanha A', 'MACA1', false);
SELECT teste.confere(teste.linhas($q$UPDATE public.campanhas SET ativa = true WHERE id = 'ca000000-0000-0000-0000-000000000001'$q$) = 1, 'A ativa a propria campanha');
INSERT INTO public.campaign_sectors (campaign_id, empresa_id, setor_id) VALUES ('ca000000-0000-0000-0000-000000000001', 'ea000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000001');
INSERT INTO public.control_measures (empresa_id, campanha_id, setor_id) VALUES ('ea000000-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000001');
INSERT INTO public.ges_efetivos (empresa_id, setor_id, ges, setor_nome, num_trabalhadores) VALUES ('ea000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000001', 'GES 1', 'Setor A1', 10);
INSERT INTO public.avaliacoes_ocupacionais (empresa_id, campanha_id) VALUES ('ea000000-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-000000000001');
INSERT INTO public.plano_acao_medidas (empresa_id) VALUES ('ea000000-0000-0000-0000-000000000001');
RESET ROLE;

-- ===========================================================================
-- 3. B (empresa_direta, Professional) com dados completos.
-- ===========================================================================
SET ROLE authenticated;
SELECT teste.como('0000000b-0000-0000-0000-000000000000');
INSERT INTO public.empresas (id, codigo, nome, owner_user_id) VALUES ('eb000000-0000-0000-0000-000000000001', 'MAB1', 'Empresa B1', '0000000b-0000-0000-0000-000000000000');
INSERT INTO public.empresa_setores (id, empresa_id, nome) VALUES ('5b000000-0000-0000-0000-000000000001', 'eb000000-0000-0000-0000-000000000001', 'Setor B1');
INSERT INTO public.empresa_funcoes (id, empresa_id, nome, setor_id) VALUES ('fb000000-0000-0000-0000-000000000001', 'eb000000-0000-0000-0000-000000000001', 'Função B', '5b000000-0000-0000-0000-000000000001');
INSERT INTO public.campanhas (id, empresa_id, nome, codigo) VALUES ('cb000000-0000-0000-0000-000000000001', 'eb000000-0000-0000-0000-000000000001', 'Campanha B', 'MACB1');
INSERT INTO public.control_measures (empresa_id) VALUES ('eb000000-0000-0000-0000-000000000001');
INSERT INTO public.ges_efetivos (empresa_id, ges, setor_nome, num_trabalhadores) VALUES ('eb000000-0000-0000-0000-000000000001', 'GES B', 'Setor B1', 5);
INSERT INTO public.avaliacoes_ocupacionais (empresa_id) VALUES ('eb000000-0000-0000-0000-000000000001');
INSERT INTO public.plano_acao_medidas (empresa_id) VALUES ('eb000000-0000-0000-0000-000000000001');
RESET ROLE;
-- Respostas e denúncias chegam pelo servidor / canal público.
INSERT INTO public.respostas (id, empresa_id, codigo_empresa, nome_empresa, setor, answers, campanha_id) VALUES
  ('7b000000-0000-0000-0000-000000000001', 'eb000000-0000-0000-0000-000000000001', 'MAB1', 'Empresa B1', 'Setor B1', '{}', 'cb000000-0000-0000-0000-000000000001'),
  ('7a000000-0000-0000-0000-000000000001', 'ea000000-0000-0000-0000-000000000001', 'MAA1', 'Empresa A1', 'Setor A1', '{}', 'ca000000-0000-0000-0000-000000000001');
INSERT INTO public.denuncias (id, empresa_id, descricao) VALUES
  ('db000000-0000-0000-0000-000000000001', 'eb000000-0000-0000-0000-000000000001', 'Denúncia fictícia de B'),
  ('da000000-0000-0000-0000-000000000001', 'ea000000-0000-0000-0000-000000000001', 'Denúncia fictícia de A');

-- ===========================================================================
-- 4. A × B: A não vê, não altera, não arquiva e não cria nada em B.
-- ===========================================================================
SET ROLE authenticated;
SELECT teste.como('0000000a-0000-0000-0000-000000000000');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.empresas WHERE id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao le empresa de B');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.campanhas WHERE empresa_id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao le campanha de B');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.empresa_setores WHERE empresa_id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao le setor de B');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.empresa_funcoes WHERE empresa_id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao le funcao de B');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.control_measures WHERE empresa_id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao le medida de B');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.denuncias WHERE empresa_id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao le denuncia de B');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.respostas WHERE empresa_id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao le resposta de B');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.ges_efetivos WHERE empresa_id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao le GES de B');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.avaliacoes_ocupacionais WHERE empresa_id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao le avaliacao de B');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.plano_acao_medidas WHERE empresa_id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao le plano de B');
-- A lê os próprios (inclusive respostas e denúncias: leitura/exportação).
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.respostas$q$) = 1, 'A le so a sua resposta');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.denuncias$q$) = 1, 'A le so a sua denuncia');
-- Alterar / arquivar B: nenhuma linha.
SELECT teste.confere(teste.linhas($q$UPDATE public.empresas SET nome = 'invadida' WHERE id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao altera B');
SELECT teste.confere(teste.linhas($q$UPDATE public.empresas SET archived_at = now() WHERE id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao arquiva B');
SELECT teste.espera_erro($q$SELECT public.arquivar_empresa('eb000000-0000-0000-0000-000000000001')$q$, 'permissao_negada');
SELECT teste.confere(teste.linhas($q$UPDATE public.campanhas SET ativa = false WHERE id = 'cb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao altera campanha de B');
SELECT teste.confere(teste.linhas($q$UPDATE public.empresa_setores SET nome = 'x' WHERE empresa_id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao altera setor de B');
SELECT teste.confere(teste.linhas($q$DELETE FROM public.empresa_setores WHERE empresa_id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao exclui setor de B');
SELECT teste.confere(teste.linhas($q$UPDATE public.denuncias SET status = 'arquivada' WHERE id = 'db000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao trata denuncia de B');
SELECT teste.confere(teste.linhas($q$UPDATE public.plano_acao_medidas SET state = '{}' WHERE empresa_id = 'eb000000-0000-0000-0000-000000000001'$q$) = 0, 'A nao altera plano de B');
-- Criar em B: recusado pela RLS.
SELECT teste.espera_erro($q$INSERT INTO public.campanhas (empresa_id, nome, codigo) VALUES ('eb000000-0000-0000-0000-000000000001', 'Intrusa', 'MAX1')$q$, 'row-level security');
SELECT teste.espera_erro($q$INSERT INTO public.empresa_setores (empresa_id, nome) VALUES ('eb000000-0000-0000-0000-000000000001', 'Intruso')$q$, 'row-level security');
SELECT teste.espera_erro($q$INSERT INTO public.empresa_funcoes (empresa_id, nome) VALUES ('eb000000-0000-0000-0000-000000000001', 'Intrusa')$q$, 'row-level security');
SELECT teste.espera_erro($q$INSERT INTO public.control_measures (empresa_id) VALUES ('eb000000-0000-0000-0000-000000000001')$q$, 'row-level security');
SELECT teste.espera_erro($q$INSERT INTO public.ges_efetivos (empresa_id, ges, setor_nome, num_trabalhadores) VALUES ('eb000000-0000-0000-0000-000000000001', 'G', 'S', 1)$q$, 'row-level security');
SELECT teste.espera_erro($q$INSERT INTO public.campaign_sectors (campaign_id, empresa_id, setor_id) VALUES ('cb000000-0000-0000-0000-000000000001', 'eb000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001')$q$, 'row-level security');
-- Mover a própria campanha para a empresa de B: recusado.
SELECT teste.espera_erro($q$UPDATE public.campanhas SET empresa_id = 'eb000000-0000-0000-0000-000000000001' WHERE id = 'ca000000-0000-0000-0000-000000000001'$q$, 'VINCULO_CRUZADO');
-- Funções do servidor sobre dados de B.
SELECT teste.espera_erro($q$SELECT public.atualizar_setor_resposta('7b000000-0000-0000-0000-000000000001', 'Outro')$q$, 'permissao_negada');
SELECT teste.espera_erro($q$SELECT public.atualizar_funcao_resposta('7b000000-0000-0000-0000-000000000001', 'Outra')$q$, 'permissao_negada');
SELECT teste.espera_erro($q$SELECT public.unificar_setores('5b000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001')$q$, 'setores_iguais');
SELECT teste.espera_erro($q$SELECT public.entitlement_da_conta('0000000b-0000-0000-0000-000000000000')$q$, 'NAO_AUTORIZADO');

-- ===========================================================================
-- 5. Vínculos cruzados: A não liga a própria estrutura a dados de B.
-- ===========================================================================
SELECT teste.espera_erro($q$INSERT INTO public.campaign_sectors (campaign_id, empresa_id, setor_id) VALUES ('cb000000-0000-0000-0000-000000000001', 'ea000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000002')$q$, 'VINCULO_CRUZADO');
SELECT teste.espera_erro($q$INSERT INTO public.campaign_sectors (campaign_id, empresa_id, setor_id) VALUES ('ca000000-0000-0000-0000-000000000001', 'ea000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001')$q$, 'VINCULO_CRUZADO');
SELECT teste.espera_erro($q$INSERT INTO public.empresa_funcoes (empresa_id, nome, setor_id) VALUES ('ea000000-0000-0000-0000-000000000001', 'Cruzada', '5b000000-0000-0000-0000-000000000001')$q$, 'VINCULO_CRUZADO');
SELECT teste.espera_erro($q$INSERT INTO public.control_measures (empresa_id, campanha_id) VALUES ('ea000000-0000-0000-0000-000000000001', 'cb000000-0000-0000-0000-000000000001')$q$, 'VINCULO_CRUZADO');
SELECT teste.espera_erro($q$INSERT INTO public.control_measures (empresa_id, setor_id) VALUES ('ea000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001')$q$, 'VINCULO_CRUZADO');
SELECT teste.espera_erro($q$INSERT INTO public.control_measures (empresa_id, funcao_id) VALUES ('ea000000-0000-0000-0000-000000000001', 'fb000000-0000-0000-0000-000000000001')$q$, 'VINCULO_CRUZADO');
SELECT teste.espera_erro($q$INSERT INTO public.campanhas (empresa_id, nome, codigo, parent_campaign_id, ativa) VALUES ('ea000000-0000-0000-0000-000000000001', 'Filha', 'MAX2', 'cb000000-0000-0000-0000-000000000001', false)$q$, 'VINCULO_CRUZADO');
SELECT teste.espera_erro($q$INSERT INTO public.ges_efetivos (empresa_id, setor_id, ges, setor_nome, num_trabalhadores) VALUES ('ea000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000001', 'G', 'S', 1)$q$, 'VINCULO_CRUZADO');
SELECT teste.espera_erro($q$INSERT INTO public.avaliacoes_ocupacionais (empresa_id, campanha_id) VALUES ('ea000000-0000-0000-0000-000000000001', 'cb000000-0000-0000-0000-000000000001')$q$, 'VINCULO_CRUZADO');
SELECT teste.espera_erro($q$UPDATE public.empresa_setores SET merged_into_sector_id = '5b000000-0000-0000-0000-000000000001' WHERE id = '5a000000-0000-0000-0000-000000000002'$q$, 'VINCULO_CRUZADO');
SELECT teste.espera_erro($q$UPDATE public.empresa_funcoes SET empresa_id = 'eb000000-0000-0000-0000-000000000001' WHERE empresa_id = 'ea000000-0000-0000-0000-000000000001'$q$, 'VINCULO_CRUZADO');

-- ===========================================================================
-- 6. A opera a própria estrutura (dono + assinatura ativa).
-- ===========================================================================
SELECT public.atualizar_setor_resposta('7a000000-0000-0000-0000-000000000001', 'Setor A2');
SELECT public.atualizar_funcao_resposta('7a000000-0000-0000-0000-000000000001', 'Função A');
SELECT teste.confere((public.unificar_setores('5a000000-0000-0000-0000-000000000002', '5a000000-0000-0000-0000-000000000001')->>'origem_arquivada')::boolean, 'A unifica os proprios setores');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.setor_merge_history$q$) = 1, 'A le o proprio historico');
SELECT teste.confere(teste.linhas($q$UPDATE public.denuncias SET status = 'em_analise' WHERE id = 'da000000-0000-0000-0000-000000000001'$q$) = 1, 'A trata a propria denuncia');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.respostas WHERE setor = 'Setor A1'$q$) = 1, 'resposta de A reclassificada e unificada');
RESET ROLE;

-- ===========================================================================
-- 7. Consultor C: mesmas regras de dono; não vê A nem B.
-- ===========================================================================
SET ROLE authenticated;
SELECT teste.como('0000000c-0000-0000-0000-000000000000');
INSERT INTO public.empresas (id, codigo, nome, owner_user_id) VALUES ('ec000000-0000-0000-0000-000000000001', 'MAC1', 'Cliente do consultor', '0000000c-0000-0000-0000-000000000000');
INSERT INTO public.campanhas (empresa_id, nome, codigo) VALUES ('ec000000-0000-0000-0000-000000000001', 'Campanha C', 'MACC1');
SELECT teste.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('MAC2', 'Segunda', '0000000c-0000-0000-0000-000000000000')$q$, 'LIMITE_EMPRESAS');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.empresas$q$) = 1, 'C ve so a sua');
SELECT teste.confere(teste.linhas($q$UPDATE public.empresas SET nome = 'x' WHERE id = 'ea000000-0000-0000-0000-000000000001'$q$) = 0, 'C nao altera A');
SELECT teste.espera_erro($q$INSERT INTO public.campanhas (empresa_id, nome, codigo) VALUES ('ea000000-0000-0000-0000-000000000001', 'Intrusa', 'MAX3')$q$, 'row-level security');
RESET ROLE;
-- Consultor sem assinatura também não cria (decisão 1).
DELETE FROM public.assinaturas WHERE user_id = '0000000c-0000-0000-0000-000000000000';
SET ROLE authenticated;
SELECT teste.como('0000000c-0000-0000-0000-000000000000');
SELECT teste.espera_erro($q$INSERT INTO public.campanhas (empresa_id, nome, codigo) VALUES ('ec000000-0000-0000-0000-000000000001', 'Sem assinatura', 'MACC2')$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.campanhas$q$) = 1, 'C sem assinatura ainda le');
RESET ROLE;

-- ===========================================================================
-- 8. Admin D: vê e altera tudo, sem assinatura e sem limite.
-- ===========================================================================
SET ROLE authenticated;
SELECT teste.como('0000000d-0000-0000-0000-000000000000');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.empresas WHERE id IN ('ea000000-0000-0000-0000-000000000001','eb000000-0000-0000-0000-000000000001','ec000000-0000-0000-0000-000000000001')$q$) = 3, 'admin le todas');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.respostas$q$) >= 2, 'admin le respostas');
INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('MAD1', 'Do admin 1', '0000000d-0000-0000-0000-000000000000');
INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('MAD2', 'Do admin 2', '0000000d-0000-0000-0000-000000000000');
INSERT INTO public.empresas (codigo, nome) VALUES ('MAD3', 'Sem dono');
SELECT teste.confere(teste.linhas($q$UPDATE public.empresas SET nome = 'Empresa B1 (admin)' WHERE id = 'eb000000-0000-0000-0000-000000000001'$q$) = 1, 'admin altera B');
SELECT teste.confere(public.entitlement_da_conta('0000000d-0000-0000-0000-000000000000')->>'situacao' = 'admin', 'admin isento');
-- Integridade vale até para o admin.
SELECT teste.espera_erro($q$UPDATE public.campanhas SET empresa_id = 'eb000000-0000-0000-0000-000000000001' WHERE id = 'ca000000-0000-0000-0000-000000000001'$q$, 'VINCULO_CRUZADO');
RESET ROLE;

-- ===========================================================================
-- 9. Técnico E: leitura interna; não cria nem altera empresa.
-- ===========================================================================
-- Mesmo com assinatura, o técnico não é conta cliente: a RLS recusa.
SELECT teste.assinar('0000000e-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c004', 'active', now() - interval '1 day', now() + interval '29 days');
SET ROLE authenticated;
SELECT teste.como('0000000e-0000-0000-0000-000000000000');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.empresas$q$) >= 3, 'tecnico le (papel interno)');
SELECT teste.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('MAE1', 'Tecnico', '0000000e-0000-0000-0000-000000000000')$q$, 'row-level security');
SELECT teste.confere(teste.linhas($q$UPDATE public.empresas SET nome = 'x' WHERE id = 'ea000000-0000-0000-0000-000000000001'$q$) = 0, 'tecnico nao altera empresa');
SELECT teste.espera_erro($q$INSERT INTO public.campanhas (empresa_id, nome, codigo) VALUES ('ea000000-0000-0000-0000-000000000001', 'Tec', 'MAX4')$q$, 'row-level security');
RESET ROLE;

-- Anônimo: não lê empresas nem usa as funções de permissão.
SET ROLE anon;
SELECT teste.como(NULL);
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.empresas$q$) = 0, 'anon nao le empresas');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.respostas$q$) = 0, 'anon nao le respostas');
RESET ROLE;
SELECT teste.confere(NOT has_function_privilege('anon', 'public.e_dono_da_empresa(uuid)', 'EXECUTE'), 'anon sem e_dono');
SELECT teste.confere(NOT has_function_privilege('authenticated', 'public._exigir_conta_operante(uuid)', 'EXECUTE'), 'trava interna fechada');
SELECT teste.como(NULL);
SELECT teste.confere(NOT public.e_dono_da_empresa('ea000000-0000-0000-0000-000000000001'), 'sem usuario: false');
SELECT teste.como('0000000a-0000-0000-0000-000000000000');
SELECT teste.confere(public.e_dono_da_empresa('ea000000-0000-0000-0000-000000000001'), 'dono: true');
SELECT teste.confere(NOT public.e_dono_da_empresa('ea000000-0000-0000-0000-000000000002'), 'arquivada: false');
SELECT teste.confere(NOT public.e_dono_da_empresa('eb000000-0000-0000-0000-000000000001'), 'outro dono: false');
SELECT teste.confere(NOT public.e_dono_da_empresa('00000000-0000-0000-0000-0000000000ff'), 'inexistente: false');
SELECT teste.como('0000000d-0000-0000-0000-000000000000');
SELECT teste.confere(NOT public.e_dono_da_empresa('ea000000-0000-0000-0000-000000000001'), 'admin nao e dono');
SELECT teste.confere(NOT public.e_cliente_operacional(), 'admin nao e cliente operacional');
SELECT teste.como('0000000c-0000-0000-0000-000000000000');
SELECT teste.confere(public.e_cliente_operacional(), 'consultor e cliente operacional');
SELECT teste.como('0000000e-0000-0000-0000-000000000000');
SELECT teste.confere(NOT public.e_cliente_operacional(), 'tecnico nao e cliente operacional');

-- ===========================================================================
-- 10. Os 4 planos: limite exato passa, limite + 1 é recusado.
-- ===========================================================================
DO $$
DECLARE
  _planos text[][] := ARRAY[
    ['00000000-0000-0000-0000-00000000c001', '1', 'p1'],
    ['00000000-0000-0000-0000-00000000c002', '3', 'p2'],
    ['00000000-0000-0000-0000-00000000c003', '8', 'p3'],
    ['00000000-0000-0000-0000-00000000c004', '25', 'p4']];
  _i int;
  _n int;
  _uid uuid;
BEGIN
  FOR _i IN 1..4 LOOP
    _uid := ('0000' || _i || '000-0000-0000-0000-00000000aaaa')::uuid;
    _n := _planos[_i][2]::int;
    INSERT INTO public.profiles (email, user_id, account_type, status)
      VALUES (_planos[_i][3] || '@exemplo.test', _uid, 'empresa_direta', 'active');
    PERFORM teste.assinar(_uid, _planos[_i][1]::uuid, 'active', now() - interval '1 day', now() + interval '29 days');
  END LOOP;
END $$;

SET ROLE authenticated;
DO $$
DECLARE
  _lim int[] := ARRAY[1, 3, 8, 25];
  _i int;
  _k int;
  _uid text;
  _ent jsonb;
BEGIN
  FOR _i IN 1..4 LOOP
    _uid := '0000' || _i || '000-0000-0000-0000-00000000aaaa';
    PERFORM teste.como(_uid);
    FOR _k IN 1.._lim[_i] LOOP
      INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('PL' || _i || '-' || _k, 'Plano ' || _i || ' empresa ' || _k, _uid::uuid);
    END LOOP;
    PERFORM teste.espera_erro(format($f$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('PL%s-x', 'Excedente', %L)$f$, _i, _uid), 'LIMITE_EMPRESAS');
    _ent := public.entitlement_da_conta(_uid::uuid);
    PERFORM teste.confere((_ent->>'max_empresas')::int = _lim[_i] AND (_ent->>'empresas_ocupadas')::int = _lim[_i], 'plano ' || _i || ' limite exato');
    PERFORM teste.confere((_ent->>'quota_mensal')::int = (ARRAY[100, 300, 800, 2500])[_i], 'plano ' || _i || ' quota');
    PERFORM teste.confere(NOT (_ent->>'pode_criar_empresa')::boolean, 'plano ' || _i || ' sem vaga');
  END LOOP;
END $$;
RESET ROLE;

-- ===========================================================================
-- 11. Quota (Starter, 100/ciclo): zerada, 1, exata, excedente e novo ciclo.
-- ===========================================================================
-- A tem 1 resposta no ciclo (seção 3). Completa até 99.
INSERT INTO public.respostas (empresa_id, codigo_empresa, nome_empresa, answers)
  SELECT 'ea000000-0000-0000-0000-000000000001', 'MAA1', 'Empresa A1', '{}' FROM generate_series(1, 98);
SET ROLE authenticated;
SELECT teste.como('0000000a-0000-0000-0000-000000000000');
SELECT teste.confere((public.entitlement_da_conta('0000000a-0000-0000-0000-000000000000')->>'respostas_restantes')::int = 1, 'resta 1');
INSERT INTO public.campanhas (empresa_id, nome, codigo) VALUES ('ea000000-0000-0000-0000-000000000001', 'Ultima vaga', 'MAQ1');
RESET ROLE;
INSERT INTO public.respostas (empresa_id, codigo_empresa, nome_empresa, answers)
  VALUES ('ea000000-0000-0000-0000-000000000001', 'MAA1', 'Empresa A1', '{}');
SET ROLE authenticated;
SELECT teste.confere((public.entitlement_da_conta('0000000a-0000-0000-0000-000000000000')->>'respostas_consumidas')::int = 100, 'limite exato 100');
SELECT teste.espera_erro($q$INSERT INTO public.campanhas (empresa_id, nome, codigo) VALUES ('ea000000-0000-0000-0000-000000000001', 'Sem quota', 'MAQ2')$q$, 'QUOTA_ESGOTADA');
-- Rascunho inativo pode; ativar não.
INSERT INTO public.campanhas (empresa_id, nome, codigo, ativa) VALUES ('ea000000-0000-0000-0000-000000000001', 'Rascunho', 'MAQ3', false);
SELECT teste.espera_erro($q$UPDATE public.campanhas SET ativa = true WHERE codigo = 'MAQ3'$q$, 'QUOTA_ESGOTADA');
RESET ROLE;
-- Excedente: a resposta é ACEITA (Regra nº 1) e só a conta mostra 0 restantes.
INSERT INTO public.respostas (empresa_id, codigo_empresa, nome_empresa, answers)
  VALUES ('ea000000-0000-0000-0000-000000000001', 'MAA1', 'Empresa A1', '{}');
SELECT teste.confere((public._entitlement_calcular('0000000a-0000-0000-0000-000000000000')->>'respostas_consumidas')::int = 101
  AND (public._entitlement_calcular('0000000a-0000-0000-0000-000000000000')->>'respostas_restantes')::int = 0, 'excedente aceito');
-- Novo ciclo: as respostas anteriores não contam.
SELECT teste.assinar('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c001', 'active', now() + interval '1 second', now() + interval '30 days');
SELECT pg_sleep(1.1);
SET ROLE authenticated;
SELECT teste.confere((public.entitlement_da_conta('0000000a-0000-0000-0000-000000000000')->>'respostas_consumidas')::int = 0, 'novo ciclo zera');
SELECT teste.confere(teste.linhas($q$UPDATE public.campanhas SET ativa = true WHERE codigo = 'MAQ3'$q$) = 1, 'novo ciclo reabre coleta');
RESET ROLE;

-- ===========================================================================
-- 12. Cancelamento: ativa → cancelada com período encerrado.
--     Leitura/exportação sim; criar, editar e ativar não.
-- ===========================================================================
SET ROLE authenticated;
SELECT teste.como('00000009-0000-0000-0000-000000000000');
INSERT INTO public.empresas (id, codigo, nome, owner_user_id) VALUES ('e9000000-0000-0000-0000-000000000001', 'MAG1', 'Empresa G', '00000009-0000-0000-0000-000000000000');
INSERT INTO public.empresa_setores (id, empresa_id, nome) VALUES ('59000000-0000-0000-0000-000000000001', 'e9000000-0000-0000-0000-000000000001', 'Setor G');
INSERT INTO public.campanhas (id, empresa_id, nome, codigo) VALUES ('c9000000-0000-0000-0000-000000000001', 'e9000000-0000-0000-0000-000000000001', 'Campanha G', 'MACG1');
INSERT INTO public.campanhas (id, empresa_id, nome, codigo, ativa) VALUES ('c9000000-0000-0000-0000-000000000002', 'e9000000-0000-0000-0000-000000000001', 'Rascunho G', 'MACG2', false);
INSERT INTO public.control_measures (id, empresa_id) VALUES ('c3900000-0000-0000-0000-000000000001', 'e9000000-0000-0000-0000-000000000001');
RESET ROLE;
INSERT INTO public.respostas (id, empresa_id, codigo_empresa, nome_empresa, answers) VALUES ('79000000-0000-0000-0000-000000000001', 'e9000000-0000-0000-0000-000000000001', 'MAG1', 'Empresa G', '{}');
INSERT INTO public.denuncias (id, empresa_id, descricao) VALUES ('d9000000-0000-0000-0000-000000000001', 'e9000000-0000-0000-0000-000000000001', 'Denúncia fictícia de G');
SELECT teste.assinar('00000009-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c002', 'canceled', now() - interval '40 days', now() - interval '10 days');
SET ROLE authenticated;
SELECT teste.como('00000009-0000-0000-0000-000000000000');
SELECT teste.confere(public.entitlement_da_conta('00000009-0000-0000-0000-000000000000')->>'situacao' = 'cancelada', 'G cancelada');
-- Leitura e exportação.
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.empresas$q$) = 1, 'G le empresa');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.campanhas$q$) = 2, 'G le campanhas');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.respostas$q$) = 1, 'G le respostas');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.denuncias$q$) = 1, 'G le denuncias');
SELECT teste.confere(teste.conta($q$SELECT 1 FROM public.empresa_setores$q$) = 1, 'G le setores');
-- Nada operacional.
SELECT teste.espera_erro($q$INSERT INTO public.empresas (codigo, nome, owner_user_id) VALUES ('MAG2', 'Nova', '00000009-0000-0000-0000-000000000000')$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.espera_erro($q$UPDATE public.empresas SET nome = 'Editada' WHERE id = 'e9000000-0000-0000-0000-000000000001'$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.espera_erro($q$SELECT public.arquivar_empresa('e9000000-0000-0000-0000-000000000001')$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.espera_erro($q$INSERT INTO public.campanhas (empresa_id, nome, codigo) VALUES ('e9000000-0000-0000-0000-000000000001', 'Nova', 'MACG3')$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.espera_erro($q$UPDATE public.campanhas SET ativa = true WHERE id = 'c9000000-0000-0000-0000-000000000002'$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.espera_erro($q$UPDATE public.campanhas SET nome = 'Editada' WHERE id = 'c9000000-0000-0000-0000-000000000001'$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.espera_erro($q$INSERT INTO public.empresa_setores (empresa_id, nome) VALUES ('e9000000-0000-0000-0000-000000000001', 'Novo')$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.espera_erro($q$UPDATE public.empresa_setores SET nome = 'x' WHERE id = '59000000-0000-0000-0000-000000000001'$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.espera_erro($q$DELETE FROM public.empresa_setores WHERE id = '59000000-0000-0000-0000-000000000001'$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.espera_erro($q$UPDATE public.control_measures SET description = 'x' WHERE id = 'c3900000-0000-0000-0000-000000000001'$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.espera_erro($q$INSERT INTO public.plano_acao_medidas (empresa_id) VALUES ('e9000000-0000-0000-0000-000000000001')$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.espera_erro($q$UPDATE public.denuncias SET status = 'em_analise' WHERE id = 'd9000000-0000-0000-0000-000000000001'$q$, 'ASSINATURA_NAO_ATIVA');
SELECT teste.espera_erro($q$SELECT public.atualizar_setor_resposta('79000000-0000-0000-0000-000000000001', 'Setor G')$q$, 'ASSINATURA_NAO_ATIVA');
RESET ROLE;
-- Nada foi apagado e a campanha ativa continua ativa (respostas nunca se perdem).
SELECT teste.confere((SELECT count(*) FROM public.campanhas WHERE empresa_id = 'e9000000-0000-0000-0000-000000000001') = 2, 'campanhas de G mantidas');
SELECT teste.confere((SELECT ativa FROM public.campanhas WHERE id = 'c9000000-0000-0000-0000-000000000001'), 'campanha ativa de G nao foi desligada');
SELECT teste.confere((SELECT nome FROM public.empresas WHERE id = 'e9000000-0000-0000-0000-000000000001') = 'Empresa G', 'empresa de G intacta');
-- Reassinou: volta a operar.
SELECT teste.assinar('00000009-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000c002', 'active', now() - interval '1 day', now() + interval '29 days');
SET ROLE authenticated;
SELECT teste.como('00000009-0000-0000-0000-000000000000');
SELECT teste.confere(teste.linhas($q$UPDATE public.empresas SET nome = 'Empresa G (de volta)' WHERE id = 'e9000000-0000-0000-0000-000000000001'$q$) = 1, 'reassinatura reabre edicao');
RESET ROLE;

-- ===========================================================================
-- 13. Nenhuma política de exclusão para empresas e campanhas; respostas sem
--     escrita direta.
-- ===========================================================================
SELECT teste.confere(NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename IN ('empresas', 'campanhas') AND cmd IN ('DELETE', 'ALL')), 'sem DELETE em empresas/campanhas');
SELECT teste.confere(NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'respostas' AND cmd <> 'SELECT'), 'respostas so leitura');
SELECT teste.confere(NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
  AND (coalesce(qual, '') || coalesce(with_check, '')) LIKE '%''consultor''%'), 'nenhuma politica depende do papel consultor');

RESET ROLE;
SELECT teste.como(NULL);
SELECT 'OK: todos os testes do Modelo A passaram' AS resultado;
