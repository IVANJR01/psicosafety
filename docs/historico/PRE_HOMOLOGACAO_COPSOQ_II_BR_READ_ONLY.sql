-- ============================================================================
-- PRÉ-HOMOLOGAÇÃO REMOTA READ-ONLY — COPSOQ II-Br | PSICOSAFETY
-- Projeto Supabase esperado: nzwruptcrhjepourlhzz
-- Migration de referência: 20261215183000_copsoq_ii_br_versionamento_e_protecao.sql
--
-- REGRAS DE SEGURANÇA DESTE ARQUIVO:
--   1) Contém EXCLUSIVAMENTE consultas SELECT de leitura.
--   2) NÃO executa INSERT, UPDATE, DELETE, ALTER, CREATE, DROP, TRUNCATE,
--      GRANT, REVOKE, CALL, DO nem funções que alterem dados ou configurações.
--   3) NÃO consulta respostas individuais, texto de answers, setores, cargos,
--      nomes, CPFs, e-mails ou variáveis/chaves secretas.
--   4) Seguro mesmo se `questionario_versoes` ou `versao_id` ainda NÃO
--      existirem no banco remoto (sem erro 42P01 / 42703 ao rodar tudo de uma vez).
--   5) Se você colar o arquivo inteiro no SQL Editor e clicar em "Run", a última
--      consulta (Bloco H.2) devolve UM único JSON consolidado com os Blocos A–H.
-- ============================================================================


-- ============================================================================
-- BLOCO A — EXISTÊNCIA E ESTRUTURA DAS TABELAS
-- ============================================================================

-- A.0) Contexto do banco aberto e lista de tabelas no schema public
SELECT
  current_database() AS banco_atual,
  current_schema() AS schema_atual,
  table_name AS tabela_publica
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_type = 'BASE TABLE'
ORDER BY table_name;

-- A.1) Existência e status RLS das tabelas esperadas pela migration e RPCs
SELECT
  t.tabela_esperada,
  (c.oid IS NOT NULL) AS existe_no_banco,
  COALESCE(c.relrowsecurity, false) AS rls_habilitada,
  COALESCE(c.relforcerowsecurity, false) AS rls_forcada
FROM (
  VALUES
    ('questionario_versoes'),
    ('questionario_dimensoes'),
    ('questionario_perguntas'),
    ('questionario_opcoes'),
    ('respostas'),
    ('empresas'),
    ('empresa_setores'),
    ('campanhas'),
    ('campaign_sectors'),
    ('user_roles'),
    ('app_secrets')
) AS t(tabela_esperada)
LEFT JOIN pg_namespace n ON n.nspname = 'public'
LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = t.tabela_esperada AND c.relkind IN ('r', 'p')
ORDER BY t.tabela_esperada;

-- A.2) Colunas, tipos de dados, nullable, default, PK e FK das 5 tabelas centrais
SELECT
  col.table_name AS tabela,
  col.ordinal_position AS pos,
  col.column_name AS coluna,
  col.data_type AS tipo_dado,
  col.udt_name AS udt,
  col.is_nullable AS nullable,
  col.column_default AS valor_default,
  EXISTS (
    SELECT 1
    FROM pg_constraint pk
    JOIN pg_class cl ON cl.oid = pk.conrelid
    JOIN pg_namespace ns ON ns.oid = cl.relnamespace
    JOIN pg_attribute att ON att.attrelid = cl.oid AND att.attnum = ANY(pk.conkey)
    WHERE ns.nspname = 'public'
      AND cl.relname = col.table_name
      AND pk.contype = 'p'
      AND att.attname = col.column_name
  ) AS eh_pk,
  (
    SELECT string_agg(
      fk.conname || ' -> ' || fk.confrelid::regclass::text || ' (' ||
      CASE fk.confdeltype
        WHEN 'a' THEN 'NO ACTION'
        WHEN 'r' THEN 'RESTRICT'
        WHEN 'c' THEN 'CASCADE'
        WHEN 'n' THEN 'SET NULL'
        WHEN 'd' THEN 'SET DEFAULT'
        ELSE fk.confdeltype::text
      END || ')',
      '; '
    )
    FROM pg_constraint fk
    JOIN pg_class cl ON cl.oid = fk.conrelid
    JOIN pg_namespace ns ON ns.oid = cl.relnamespace
    JOIN pg_attribute att ON att.attrelid = cl.oid AND att.attnum = ANY(fk.conkey)
    WHERE ns.nspname = 'public'
      AND cl.relname = col.table_name
      AND fk.contype = 'f'
      AND att.attname = col.column_name
  ) AS chaves_estrangeiras
FROM information_schema.columns col
WHERE col.table_schema = 'public'
  AND col.table_name IN (
    'questionario_versoes',
    'questionario_dimensoes',
    'questionario_perguntas',
    'questionario_opcoes',
    'respostas'
  )
ORDER BY col.table_name, col.ordinal_position;


-- ============================================================================
-- BLOCO B — VERSIONAMENTO (SEGURO MESMO SE questionario_versoes NÃO EXISTIR)
-- ============================================================================

-- B.1) Versões cadastradas e quantidade agregada de respostas/dimensões vinculadas
SELECT
  x.codigo_versao,
  x.uuid_versao,
  x.vigente,
  x.criado_em,
  x.qtd_respostas_vinculadas,
  x.qtd_dimensoes_vinculadas,
  x.status_tabela
FROM (
  SELECT
    CASE
      WHEN to_regclass('public.questionario_versoes') IS NULL THEN
        query_to_xml(
          'SELECT NULL::text AS codigo_versao, NULL::uuid AS uuid_versao, NULL::boolean AS vigente, NULL::timestamptz AS criado_em, 0::bigint AS qtd_respostas_vinculadas, 0::bigint AS qtd_dimensoes_vinculadas, ''AUSENTE: tabela public.questionario_versoes nao existe neste banco''::text AS status_tabela',
          false, false, ''
        )
      ELSE
        query_to_xml(
          format(
            'SELECT qv.codigo::text AS codigo_versao, qv.id AS uuid_versao, qv.vigente, qv.created_at AS criado_em, %s AS qtd_respostas_vinculadas, %s AS qtd_dimensoes_vinculadas, ''EXISTE''::text AS status_tabela FROM public.questionario_versoes qv ORDER BY qv.created_at, qv.codigo',
            CASE
              WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'respostas' AND column_name = 'versao_id')
              THEN '(SELECT count(*) FROM public.respostas r WHERE r.versao_id = qv.id)'
              ELSE 'NULL::bigint'
            END,
            CASE
              WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'questionario_dimensoes' AND column_name = 'versao_id')
              THEN '(SELECT count(*) FROM public.questionario_dimensoes d WHERE d.versao_id = qv.id)'
              ELSE 'NULL::bigint'
            END
          ),
          false, false, ''
        )
    END AS doc
) s
CROSS JOIN LATERAL xmltable(
  '/table/row' PASSING s.doc
  COLUMNS
    codigo_versao text PATH 'codigo_versao',
    uuid_versao uuid PATH 'uuid_versao',
    vigente boolean PATH 'vigente',
    criado_em timestamptz PATH 'criado_em',
    qtd_respostas_vinculadas bigint PATH 'qtd_respostas_vinculadas',
    qtd_dimensoes_vinculadas bigint PATH 'qtd_dimensoes_vinculadas',
    status_tabela text PATH 'status_tabela'
) AS x;

-- B.2) Diagnóstico agregado de integridade em questionario_versoes
SELECT
  x.tabela_presente,
  x.total_versoes,
  x.qtd_versoes_vigentes,
  x.qtd_sem_codigo,
  x.qtd_interno_v1,
  x.qtd_copsoq_ii_br_v1
FROM (
  SELECT
    CASE
      WHEN to_regclass('public.questionario_versoes') IS NULL THEN
        query_to_xml(
          'SELECT false AS tabela_presente, 0::bigint AS total_versoes, 0::bigint AS qtd_versoes_vigentes, 0::bigint AS qtd_sem_codigo, 0::bigint AS qtd_interno_v1, 0::bigint AS qtd_copsoq_ii_br_v1',
          false, false, ''
        )
      ELSE
        query_to_xml(
          'SELECT true AS tabela_presente, count(*) AS total_versoes, count(*) FILTER (WHERE vigente = true) AS qtd_versoes_vigentes, count(*) FILTER (WHERE codigo IS NULL OR length(trim(codigo)) = 0) AS qtd_sem_codigo, count(*) FILTER (WHERE codigo = ''interno-v1'') AS qtd_interno_v1, count(*) FILTER (WHERE codigo = ''copsoq-ii-br-v1'') AS qtd_copsoq_ii_br_v1 FROM public.questionario_versoes',
          false, false, ''
        )
    END AS doc
) s
CROSS JOIN LATERAL xmltable(
  '/table/row' PASSING s.doc
  COLUMNS
    tabela_presente boolean PATH 'tabela_presente',
    total_versoes bigint PATH 'total_versoes',
    qtd_versoes_vigentes bigint PATH 'qtd_versoes_vigentes',
    qtd_sem_codigo bigint PATH 'qtd_sem_codigo',
    qtd_interno_v1 bigint PATH 'qtd_interno_v1',
    qtd_copsoq_ii_br_v1 bigint PATH 'qtd_copsoq_ii_br_v1'
) AS x;

-- B.3) Verificação explícita de duplicidade de códigos (0 linhas quando íntegro ou ausente)
SELECT
  x.codigo,
  x.ocorrencias,
  x.uuids_duplicados
FROM (
  SELECT
    CASE
      WHEN to_regclass('public.questionario_versoes') IS NULL THEN
        query_to_xml(
          'SELECT NULL::text AS codigo, 0::bigint AS ocorrencias, NULL::text AS uuids_duplicados WHERE false',
          false, false, ''
        )
      ELSE
        query_to_xml(
          'SELECT codigo::text AS codigo, count(*) AS ocorrencias, array_agg(id ORDER BY created_at)::text AS uuids_duplicados FROM public.questionario_versoes GROUP BY codigo HAVING count(*) > 1',
          false, false, ''
        )
    END AS doc
) s
CROSS JOIN LATERAL xmltable(
  '/table/row' PASSING s.doc
  COLUMNS
    codigo text PATH 'codigo',
    ocorrencias bigint PATH 'ocorrencias',
    uuids_duplicados text PATH 'uuids_duplicados'
) AS x;


-- ============================================================================
-- BLOCO C — ÍNDICES E CONSTRAINTS
-- ============================================================================

-- C.1) Constraints das 5 tabelas (PK, UNIQUE, CHECK, FK + regra ON DELETE)
SELECT
  cl.relname AS tabela,
  con.conname AS nome_constraint,
  CASE con.contype
    WHEN 'p' THEN 'PRIMARY KEY'
    WHEN 'u' THEN 'UNIQUE'
    WHEN 'c' THEN 'CHECK'
    WHEN 'f' THEN 'FOREIGN KEY'
    ELSE con.contype::text
  END AS tipo,
  CASE con.confdeltype
    WHEN 'a' THEN 'NO ACTION'
    WHEN 'r' THEN 'RESTRICT'
    WHEN 'c' THEN 'CASCADE'
    WHEN 'n' THEN 'SET NULL'
    WHEN 'd' THEN 'SET DEFAULT'
    ELSE NULL
  END AS regra_on_delete,
  pg_get_constraintdef(con.oid) AS definicao
FROM pg_constraint con
JOIN pg_class cl ON cl.oid = con.conrelid
JOIN pg_namespace ns ON ns.oid = cl.relnamespace
WHERE ns.nspname = 'public'
  AND cl.relname IN (
    'questionario_versoes',
    'questionario_dimensoes',
    'questionario_perguntas',
    'questionario_opcoes',
    'respostas'
  )
ORDER BY cl.relname, con.contype, con.conname;

-- C.2) Índices existentes (incluindo índices únicos e índices parciais)
SELECT
  t.relname AS tabela,
  i.relname AS nome_indice,
  ix.indisunique AS eh_unico,
  ix.indisprimary AS eh_pk,
  (ix.indpred IS NOT NULL) AS eh_parcial,
  pg_get_indexdef(ix.indexrelid) AS definicao_indice
FROM pg_index ix
JOIN pg_class t ON t.oid = ix.indrelid
JOIN pg_class i ON i.oid = ix.indexrelid
JOIN pg_namespace ns ON ns.oid = t.relnamespace
WHERE ns.nspname = 'public'
  AND t.relname IN (
    'questionario_versoes',
    'questionario_dimensoes',
    'questionario_perguntas',
    'questionario_opcoes',
    'respostas'
  )
ORDER BY t.relname, i.relname;


-- ============================================================================
-- BLOCO D — RPCs E FUNÇÕES
-- ============================================================================

-- D.1) Assinaturas, retorno, SECURITY DEFINER, search_path e privilégios
SELECT
  p.proname AS nome_funcao,
  pg_get_function_identity_arguments(p.oid) AS argumentos,
  pg_get_function_result(p.oid) AS retorno,
  CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END AS modo_seguranca,
  COALESCE(array_to_string(p.proconfig, ', '), '(não definido)') AS configuracoes_funcao,
  has_function_privilege('public', p.oid, 'EXECUTE') AS exec_public,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS exec_anon,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS exec_authenticated
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'submeter_resposta_campanha',
    'submeter_resposta_assinada',
    'submeter_resposta_publica',
    'inserir_resposta_admin',
    '_resolver_versao_submissao',
    'versao_questionario_vigente',
    'has_role',
    '_get_secret',
    'gerar_link_assinado',
    'respostas_validar_funcao',
    'atualizar_funcao_resposta'
  )
ORDER BY p.proname, argumentos;

-- D.2) Grants explícitos registrados em information_schema.role_routine_grants
SELECT
  routine_name AS nome_funcao,
  specific_name,
  grantee,
  privilege_type
FROM information_schema.role_routine_grants
WHERE routine_schema = 'public'
  AND routine_name IN (
    'submeter_resposta_campanha',
    'submeter_resposta_assinada',
    'submeter_resposta_publica',
    'inserir_resposta_admin',
    '_resolver_versao_submissao'
  )
ORDER BY routine_name, specific_name, grantee;

-- D.3) Verificar extensão pgcrypto e schema extensions
SELECT
  e.extname AS extensao,
  n.nspname AS schema_extensao,
  e.extversion AS versao
FROM pg_extension e
JOIN pg_namespace n ON n.oid = e.extnamespace
WHERE e.extname = 'pgcrypto';


-- ============================================================================
-- BLOCO E — POLÍTICAS RLS
-- ============================================================================

SELECT
  tablename AS tabela,
  policyname AS nome_policy,
  permissive AS tipo,
  cmd AS comando,
  roles AS roles_autorizadas,
  qual AS expressao_using,
  with_check AS expressao_with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'questionario_versoes',
    'questionario_dimensoes',
    'questionario_perguntas',
    'questionario_opcoes',
    'respostas'
  )
ORDER BY tablename, cmd, policyname;


-- ============================================================================
-- BLOCO F — TRIGGERS
-- ============================================================================

-- F.1) Triggers instalados nas 5 tabelas envolvidas
SELECT
  cl.relname AS tabela,
  tg.tgname AS nome_trigger,
  CASE WHEN (tg.tgtype & 2) <> 0 THEN 'BEFORE' ELSE 'AFTER' END AS momento,
  concat_ws(', ',
    CASE WHEN (tg.tgtype & 4) <> 0 THEN 'INSERT' END,
    CASE WHEN (tg.tgtype & 8) <> 0 THEN 'DELETE' END,
    CASE WHEN (tg.tgtype & 16) <> 0 THEN 'UPDATE' END
  ) AS eventos,
  tg.tgenabled AS status_trigger,
  pr.proname AS funcao_associada,
  pg_get_triggerdef(tg.oid) AS definicao_trigger
FROM pg_trigger tg
JOIN pg_class cl ON cl.oid = tg.tgrelid
JOIN pg_namespace ns ON ns.oid = cl.relnamespace
JOIN pg_proc pr ON pr.oid = tg.tgfoid
WHERE ns.nspname = 'public'
  AND NOT tg.tgisinternal
  AND cl.relname IN (
    'questionario_versoes',
    'questionario_dimensoes',
    'questionario_perguntas',
    'questionario_opcoes',
    'respostas'
  )
ORDER BY cl.relname, tg.tgname;

-- F.2) Definição das funções de trigger vinculadas às tabelas envolvidas
SELECT DISTINCT
  pr.proname AS funcao_trigger,
  CASE WHEN pr.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END AS modo_seguranca,
  COALESCE(array_to_string(pr.proconfig, ', '), '(não definido)') AS configuracoes,
  pg_get_functiondef(pr.oid) AS definicao_sql
FROM pg_trigger tg
JOIN pg_class cl ON cl.oid = tg.tgrelid
JOIN pg_namespace ns ON ns.oid = cl.relnamespace
JOIN pg_proc pr ON pr.oid = tg.tgfoid
WHERE ns.nspname = 'public'
  AND NOT tg.tgisinternal
  AND cl.relname IN (
    'questionario_versoes',
    'questionario_dimensoes',
    'questionario_perguntas',
    'questionario_opcoes',
    'respostas'
  )
ORDER BY pr.proname;


-- ============================================================================
-- BLOCO G — HISTÓRICO DE RESPOSTAS (CONTAGENS AGREGADAS E SEGURO SEM versao_id)
-- ============================================================================

-- G.1) Totais agregados por categoria de versão
SELECT
  x.total_respostas,
  x.qtd_versao_null_historico,
  x.qtd_interno_v1,
  x.qtd_copsoq_ii_br_v1,
  x.qtd_outras_versoes,
  x.qtd_versao_id_inexistente_orfao,
  x.observacao
FROM (
  SELECT
    CASE
      WHEN to_regclass('public.respostas') IS NULL THEN
        query_to_xml(
          'SELECT 0::bigint AS total_respostas, 0::bigint AS qtd_versao_null_historico, 0::bigint AS qtd_interno_v1, 0::bigint AS qtd_copsoq_ii_br_v1, 0::bigint AS qtd_outras_versoes, 0::bigint AS qtd_versao_id_inexistente_orfao, ''AUSENTE: tabela public.respostas nao existe''::text AS observacao',
          false, false, ''
        )
      WHEN NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'respostas' AND column_name = 'versao_id'
      ) THEN
        query_to_xml(
          'SELECT count(*) AS total_respostas, count(*) AS qtd_versao_null_historico, 0::bigint AS qtd_interno_v1, 0::bigint AS qtd_copsoq_ii_br_v1, 0::bigint AS qtd_outras_versoes, 0::bigint AS qtd_versao_id_inexistente_orfao, ''Coluna respostas.versao_id ainda nao existe no remoto''::text AS observacao FROM public.respostas',
          false, false, ''
        )
      WHEN to_regclass('public.questionario_versoes') IS NULL THEN
        query_to_xml(
          'SELECT count(*) AS total_respostas, count(*) FILTER (WHERE r.versao_id IS NULL) AS qtd_versao_null_historico, 0::bigint AS qtd_interno_v1, 0::bigint AS qtd_copsoq_ii_br_v1, 0::bigint AS qtd_outras_versoes, count(*) FILTER (WHERE r.versao_id IS NOT NULL) AS qtd_versao_id_inexistente_orfao, ''respostas.versao_id existe, mas public.questionario_versoes nao existe''::text AS observacao FROM public.respostas r',
          false, false, ''
        )
      ELSE
        query_to_xml(
          'SELECT count(*) AS total_respostas, count(*) FILTER (WHERE r.versao_id IS NULL) AS qtd_versao_null_historico, count(*) FILTER (WHERE qv.codigo = ''interno-v1'') AS qtd_interno_v1, count(*) FILTER (WHERE qv.codigo = ''copsoq-ii-br-v1'') AS qtd_copsoq_ii_br_v1, count(*) FILTER (WHERE r.versao_id IS NOT NULL AND qv.id IS NOT NULL AND qv.codigo NOT IN (''interno-v1'', ''copsoq-ii-br-v1'')) AS qtd_outras_versoes, count(*) FILTER (WHERE r.versao_id IS NOT NULL AND qv.id IS NULL) AS qtd_versao_id_inexistente_orfao, ''OK: versionamento estrutural presente''::text AS observacao FROM public.respostas r LEFT JOIN public.questionario_versoes qv ON qv.id = r.versao_id',
          false, false, ''
        )
    END AS doc
) s
CROSS JOIN LATERAL xmltable(
  '/table/row' PASSING s.doc
  COLUMNS
    total_respostas bigint PATH 'total_respostas',
    qtd_versao_null_historico bigint PATH 'qtd_versao_null_historico',
    qtd_interno_v1 bigint PATH 'qtd_interno_v1',
    qtd_copsoq_ii_br_v1 bigint PATH 'qtd_copsoq_ii_br_v1',
    qtd_outras_versoes bigint PATH 'qtd_outras_versoes',
    qtd_versao_id_inexistente_orfao bigint PATH 'qtd_versao_id_inexistente_orfao',
    observacao text PATH 'observacao'
) AS x;

-- G.2) Distribuição agregada por versao_id (sem dados pessoais)
SELECT
  x.versao_id,
  x.codigo_identificado,
  x.total_respostas,
  x.primeira_resposta_em,
  x.ultima_resposta_em
FROM (
  SELECT
    CASE
      WHEN to_regclass('public.respostas') IS NULL THEN
        query_to_xml(
          'SELECT NULL::uuid AS versao_id, ''(tabela respostas ausente)''::text AS codigo_identificado, 0::bigint AS total_respostas, NULL::timestamptz AS primeira_resposta_em, NULL::timestamptz AS ultima_resposta_em',
          false, false, ''
        )
      WHEN NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'respostas' AND column_name = 'versao_id'
      ) THEN
        query_to_xml(
          'SELECT NULL::uuid AS versao_id, ''(coluna respostas.versao_id ausente no remoto)''::text AS codigo_identificado, count(*) AS total_respostas, min(created_at) AS primeira_resposta_em, max(created_at) AS ultima_resposta_em FROM public.respostas',
          false, false, ''
        )
      WHEN to_regclass('public.questionario_versoes') IS NULL THEN
        query_to_xml(
          'SELECT r.versao_id, CASE WHEN r.versao_id IS NULL THEN ''(sem versao — historico)'' ELSE ''(questionario_versoes ausente)'' END::text AS codigo_identificado, count(*) AS total_respostas, min(r.created_at) AS primeira_resposta_em, max(r.created_at) AS ultima_resposta_em FROM public.respostas r GROUP BY r.versao_id ORDER BY total_respostas DESC',
          false, false, ''
        )
      ELSE
        query_to_xml(
          'SELECT r.versao_id, COALESCE(qv.codigo, CASE WHEN r.versao_id IS NULL THEN ''(sem versao — historico)'' ELSE ''(UUID orfao/inexistente)'' END)::text AS codigo_identificado, count(*) AS total_respostas, min(r.created_at) AS primeira_resposta_em, max(r.created_at) AS ultima_resposta_em FROM public.respostas r LEFT JOIN public.questionario_versoes qv ON qv.id = r.versao_id GROUP BY r.versao_id, qv.codigo ORDER BY total_respostas DESC',
          false, false, ''
        )
    END AS doc
) s
CROSS JOIN LATERAL xmltable(
  '/table/row' PASSING s.doc
  COLUMNS
    versao_id uuid PATH 'versao_id',
    codigo_identificado text PATH 'codigo_identificado',
    total_respostas bigint PATH 'total_respostas',
    primeira_resposta_em timestamptz PATH 'primeira_resposta_em',
    ultima_resposta_em timestamptz PATH 'ultima_resposta_em'
) AS x;


-- ============================================================================
-- BLOCO H — COMPATIBILIDADE COM A MIGRATION 20261215183000 + RESUMO ÚNICO JSON
-- ============================================================================

-- H.1) Checklist automático de pré-condições de objetos, índices e funções
SELECT item, status_no_remoto, detalhe FROM (
  SELECT
    '01. Tabela public.questionario_versoes' AS item,
    CASE WHEN to_regclass('public.questionario_versoes') IS NOT NULL THEN 'JA EXISTE' ELSE 'AUSENTE (migration criara)' END AS status_no_remoto,
    'Esperada com colunas id, codigo, nome, descricao, vigente, created_at' AS detalhe

  UNION ALL
  SELECT
    '02. Coluna public.respostas.versao_id',
    CASE WHEN EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'respostas' AND column_name = 'versao_id'
    ) THEN 'JA EXISTE' ELSE 'AUSENTE (migration criara)' END,
    'Tipo esperado: uuid'

  UNION ALL
  SELECT
    '03. Coluna public.questionario_dimensoes.versao_id',
    CASE WHEN EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'questionario_dimensoes' AND column_name = 'versao_id'
    ) THEN 'JA EXISTE' ELSE 'AUSENTE (migration criara)' END,
    'Tipo esperado: uuid'

  UNION ALL
  SELECT
    '04. Colunas extras NOT NULL sem DEFAULT em questionario_versoes',
    CASE WHEN EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'questionario_versoes'
        AND is_nullable = 'NO'
        AND column_default IS NULL
        AND column_name NOT IN ('id', 'codigo', 'nome', 'vigente', 'created_at')
    ) THEN 'ATENCAO: COLUNA EXTRA NOT NULL' ELSE 'OK / NENHUMA INCOMPATIVEL' END,
    'Se houver coluna extra NOT NULL sem default, o INSERT da migration falhara'

  UNION ALL
  SELECT
    '05. Funcao public.has_role(uuid, app_role)',
    CASE WHEN EXISTS (
      SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = 'has_role'
    ) THEN 'JA EXISTE' ELSE 'AUSENTE (BLOQUEANTE)' END,
    'Necessaria para RLS de questionario_versoes e inserir_resposta_admin'

  UNION ALL
  SELECT
    '06. Funcao public._get_secret(text)',
    CASE WHEN EXISTS (
      SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = '_get_secret'
    ) THEN 'JA EXISTE' ELSE 'AUSENTE (BLOQUEANTE)' END,
    'Necessaria para submeter_resposta_assinada'

  UNION ALL
  SELECT
    '07. Extensao pgcrypto',
    CASE WHEN EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgcrypto') THEN 'JA EXISTE' ELSE 'AUSENTE (BLOQUEANTE)' END,
    'Necessaria para extensions.hmac em submeter_resposta_assinada'

  UNION ALL
  SELECT
    '08. FKs versao_id com nome diferente do padrao',
    CASE WHEN EXISTS (
      SELECT 1
      FROM pg_constraint con
      JOIN pg_class cl ON cl.oid = con.conrelid
      JOIN pg_namespace ns ON ns.oid = cl.relnamespace
      JOIN pg_attribute att ON att.attrelid = cl.oid AND att.attnum = ANY(con.conkey)
      WHERE ns.nspname = 'public'
        AND cl.relname IN ('respostas', 'questionario_dimensoes')
        AND con.contype = 'f'
        AND att.attname = 'versao_id'
        AND con.conname NOT IN ('respostas_versao_id_fkey', 'questionario_dimensoes_versao_id_fkey')
    ) THEN 'ATENCAO: FK COM NOME DIFERENTE' ELSE 'OK (nomes padrao ou ausente)' END,
    'Verificar regra ON DELETE no Bloco C.1 caso o nome difira'

  UNION ALL
  SELECT
    '09. Overloads extras das 4 RPCs fora do esperado',
    CASE WHEN EXISTS (
      SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND (
          (p.proname = 'submeter_resposta_campanha' AND pg_get_function_identity_arguments(p.oid) <> 'p_codigo text, p_setor text, p_funcao text, p_answers jsonb')
          OR (p.proname = 'submeter_resposta_assinada' AND pg_get_function_identity_arguments(p.oid) <> 'p_codigo text, p_exp bigint, p_sig text, p_setor text, p_funcao text, p_answers jsonb')
          OR (p.proname = 'submeter_resposta_publica' AND pg_get_function_identity_arguments(p.oid) <> 'p_codigo text, p_setor text, p_funcao text, p_answers jsonb, p_exp bigint')
          OR (p.proname = 'inserir_resposta_admin' AND pg_get_function_identity_arguments(p.oid) <> 'p_codigo text, p_setor text, p_funcao text, p_answers jsonb, p_created_at timestamp with time zone')
        )
    ) THEN 'ATENCAO: VERIFICAR ASSINATURAS NO BLOCO D.1' ELSE 'OK (assinaturas compativeis com DROP FUNCTION)' END,
    'Qualquer overload nao dropado gera ambiguidade no PostgREST'

  UNION ALL
  SELECT
    '10. UNIQUE global legado em questionario_dimensoes(slug) / questionario_perguntas(codigo)',
    CASE WHEN EXISTS (
      SELECT 1
      FROM pg_constraint con
      JOIN pg_class cl ON cl.oid = con.conrelid
      JOIN pg_namespace ns ON ns.oid = cl.relnamespace
      WHERE ns.nspname = 'public'
        AND cl.relname IN ('questionario_dimensoes', 'questionario_perguntas')
        AND con.contype = 'u'
        AND pg_get_constraintdef(con.oid) IN ('UNIQUE (slug)', 'UNIQUE (codigo)')
    ) THEN 'ATENCAO: UNIQUE GLOBAL LEGADO PRESENTE' ELSE 'OK (UNIQUE composto ou ausente)' END,
    'Impede coexistencia de slugs/codigos entre versoes se questionario_dimensoes for usado por duas versoes'
) AS checklist
ORDER BY item;

-- H.2) RELATÓRIO ÚNICO CONSOLIDADO (JSON) — AO COLAR O ARQUIVO INTEIRO NO SQL EDITOR,
-- ESTA É A ÚLTIMA CONSULTA E RETORNA TODOS OS BLOCOS A–H EM UMA ÚNICA CÉLULA JSON.
WITH
  b_versoes AS (
    SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb) AS dados
    FROM (
      SELECT CASE
        WHEN to_regclass('public.questionario_versoes') IS NULL THEN
          query_to_xml('SELECT ''[]''::text AS j', false, false, '')
        ELSE
          query_to_xml('SELECT COALESCE(jsonb_agg(row_to_json(t)), ''[]''::jsonb)::text AS j FROM (SELECT id, codigo, vigente, created_at FROM public.questionario_versoes ORDER BY created_at, codigo) t', false, false, '')
      END AS doc
    ) s
    CROSS JOIN LATERAL xmltable('/table/row' PASSING s.doc COLUMNS j text PATH 'j') AS raw
    CROSS JOIN LATERAL jsonb_array_elements(raw.j::jsonb) AS x
  ),
  g_totais AS (
    SELECT (raw.j::jsonb) AS dados
    FROM (
      SELECT CASE
        WHEN to_regclass('public.respostas') IS NULL THEN
          query_to_xml('SELECT jsonb_build_object(''tabela_respostas'', false)::text AS j', false, false, '')
        WHEN NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'respostas' AND column_name = 'versao_id'
        ) THEN
          query_to_xml('SELECT jsonb_build_object(''tabela_respostas'', true, ''coluna_versao_id'', false, ''total_respostas'', count(*), ''min_created_at'', min(created_at), ''max_created_at'', max(created_at))::text AS j FROM public.respostas', false, false, '')
        WHEN to_regclass('public.questionario_versoes') IS NULL THEN
          query_to_xml('SELECT jsonb_build_object(''tabela_respostas'', true, ''coluna_versao_id'', true, ''tabela_versoes'', false, ''total_respostas'', count(*), ''versao_null'', count(*) FILTER (WHERE versao_id IS NULL), ''versao_nao_null'', count(*) FILTER (WHERE versao_id IS NOT NULL), ''min_created_at'', min(created_at), ''max_created_at'', max(created_at))::text AS j FROM public.respostas', false, false, '')
        ELSE
          query_to_xml('SELECT jsonb_build_object(''tabela_respostas'', true, ''coluna_versao_id'', true, ''tabela_versoes'', true, ''total_respostas'', count(*), ''versao_null'', count(*) FILTER (WHERE r.versao_id IS NULL), ''interno_v1'', count(*) FILTER (WHERE qv.codigo = ''interno-v1''), ''copsoq_ii_br_v1'', count(*) FILTER (WHERE qv.codigo = ''copsoq-ii-br-v1''), ''outras_versoes'', count(*) FILTER (WHERE r.versao_id IS NOT NULL AND qv.id IS NOT NULL AND qv.codigo NOT IN (''interno-v1'', ''copsoq-ii-br-v1'')), ''orfaos'', count(*) FILTER (WHERE r.versao_id IS NOT NULL AND qv.id IS NULL), ''min_created_at'', min(r.created_at), ''max_created_at'', max(r.created_at))::text AS j FROM public.respostas r LEFT JOIN public.questionario_versoes qv ON qv.id = r.versao_id', false, false, '')
      END AS doc
    ) s
    CROSS JOIN LATERAL xmltable('/table/row' PASSING s.doc COLUMNS j text PATH 'j') AS raw
  ),
  m_hist AS (
    SELECT (raw.j::jsonb) AS dados
    FROM (
      SELECT CASE
        WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN
          query_to_xml('SELECT ''[]''::text AS j', false, false, '')
        ELSE
          query_to_xml('SELECT COALESCE(jsonb_agg(version ORDER BY version), ''[]''::jsonb)::text AS j FROM supabase_migrations.schema_migrations', false, false, '')
      END AS doc
    ) s
    CROSS JOIN LATERAL xmltable('/table/row' PASSING s.doc COLUMNS j text PATH 'j') AS raw
  )
SELECT jsonb_pretty(
  jsonb_build_object(
    'contexto', jsonb_build_object(
      'banco', current_database(),
      'schema', current_schema(),
      'executed_at', now(),
      'tabelas_public', (
        SELECT COALESCE(jsonb_agg(table_name ORDER BY table_name), '[]'::jsonb)
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ),
      'migrations_aplicadas', (SELECT dados FROM m_hist)
    ),
    'bloco_a_colunas', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'tabela', col.table_name,
        'coluna', col.column_name,
        'tipo', col.udt_name,
        'nullable', col.is_nullable,
        'default', col.column_default
      ) ORDER BY col.table_name, col.ordinal_position), '[]'::jsonb)
      FROM information_schema.columns col
      WHERE col.table_schema = 'public'
        AND col.table_name IN ('questionario_versoes', 'questionario_dimensoes', 'questionario_perguntas', 'questionario_opcoes', 'respostas')
    ),
    'bloco_b_versoes', (SELECT dados FROM b_versoes),
    'bloco_c_constraints', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'tabela', cl.relname,
        'nome', con.conname,
        'tipo', con.contype,
        'on_delete', con.confdeltype,
        'def', pg_get_constraintdef(con.oid)
      ) ORDER BY cl.relname, con.conname), '[]'::jsonb)
      FROM pg_constraint con
      JOIN pg_class cl ON cl.oid = con.conrelid
      JOIN pg_namespace ns ON ns.oid = cl.relnamespace
      WHERE ns.nspname = 'public'
        AND cl.relname IN ('questionario_versoes', 'questionario_dimensoes', 'questionario_perguntas', 'questionario_opcoes', 'respostas')
    ),
    'bloco_c_indices', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'tabela', t.relname,
        'indice', i.relname,
        'unico', ix.indisunique,
        'def', pg_get_indexdef(ix.indexrelid)
      ) ORDER BY t.relname, i.relname), '[]'::jsonb)
      FROM pg_index ix
      JOIN pg_class t ON t.oid = ix.indrelid
      JOIN pg_class i ON i.oid = ix.indexrelid
      JOIN pg_namespace ns ON ns.oid = t.relnamespace
      WHERE ns.nspname = 'public'
        AND t.relname IN ('questionario_versoes', 'questionario_dimensoes', 'questionario_perguntas', 'questionario_opcoes', 'respostas')
    ),
    'bloco_d_rpcs_e_extensao', jsonb_build_object(
      'funcoes', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'nome', p.proname,
          'args', pg_get_function_identity_arguments(p.oid),
          'secdef', p.prosecdef,
          'config', p.proconfig,
          'exec_public', has_function_privilege('public', p.oid, 'EXECUTE'),
          'exec_anon', has_function_privilege('anon', p.oid, 'EXECUTE'),
          'exec_auth', has_function_privilege('authenticated', p.oid, 'EXECUTE')
        ) ORDER BY p.proname, pg_get_function_identity_arguments(p.oid)), '[]'::jsonb)
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN (
            'submeter_resposta_campanha', 'submeter_resposta_assinada', 'submeter_resposta_publica',
            'inserir_resposta_admin', '_resolver_versao_submissao', 'versao_questionario_vigente',
            'has_role', '_get_secret', 'gerar_link_assinado', 'respostas_validar_funcao', 'atualizar_funcao_resposta'
          )
      ),
      'pgcrypto', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object('schema', n.nspname, 'versao', e.extversion)), '[]'::jsonb)
        FROM pg_extension e
        JOIN pg_namespace n ON n.oid = e.extnamespace
        WHERE e.extname = 'pgcrypto'
      ),
      'grants_rotinas', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object('funcao', routine_name, 'grantee', grantee, 'priv', privilege_type) ORDER BY routine_name, grantee), '[]'::jsonb)
        FROM information_schema.role_routine_grants
        WHERE routine_schema = 'public'
          AND routine_name IN ('submeter_resposta_campanha', 'submeter_resposta_assinada', 'submeter_resposta_publica', 'inserir_resposta_admin', '_resolver_versao_submissao')
      )
    ),
    'bloco_a_rls_tabelas', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('tabela', c.relname, 'rls', c.relrowsecurity, 'force_rls', c.relforcerowsecurity) ORDER BY c.relname), '[]'::jsonb)
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind IN ('r', 'p')
        AND c.relname IN ('questionario_versoes', 'questionario_dimensoes', 'questionario_perguntas', 'questionario_opcoes', 'respostas', 'empresas', 'empresa_setores', 'campanhas', 'campaign_sectors', 'user_roles', 'app_secrets')
    ),
    'bloco_e_policies', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'tabela', tablename,
        'policy', policyname,
        'tipo', permissive,
        'cmd', cmd,
        'roles', roles,
        'using', qual,
        'with_check', with_check
      ) ORDER BY tablename, cmd, policyname), '[]'::jsonb)
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename IN ('questionario_versoes', 'questionario_dimensoes', 'questionario_perguntas', 'questionario_opcoes', 'respostas')
    ),
    'bloco_f_triggers', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'tabela', cl.relname,
        'trigger', tg.tgname,
        'funcao', pr.proname,
        'def_trigger', pg_get_triggerdef(tg.oid),
        'def_funcao', pg_get_functiondef(pr.oid)
      ) ORDER BY cl.relname, tg.tgname), '[]'::jsonb)
      FROM pg_trigger tg
      JOIN pg_class cl ON cl.oid = tg.tgrelid
      JOIN pg_namespace ns ON ns.oid = cl.relnamespace
      JOIN pg_proc pr ON pr.oid = tg.tgfoid
      WHERE ns.nspname = 'public'
        AND NOT tg.tgisinternal
        AND cl.relname IN ('questionario_versoes', 'questionario_dimensoes', 'questionario_perguntas', 'questionario_opcoes', 'respostas')
    ),
    'bloco_g_respostas_agregado', (SELECT dados FROM g_totais)
  )
) AS relatorio_consolidado_blocos_a_h;
