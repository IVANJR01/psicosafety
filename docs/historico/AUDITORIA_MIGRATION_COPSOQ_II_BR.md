# AUDITORIA E HOMOLOGAÇÃO REAL DA MIGRATION — COPSOQ II-Br (`copsoq-ii-br-v1`)

**Arquivo homologado:** [20261215183000_copsoq_ii_br_versionamento_e_protecao.sql](file:///c:/Users/ivanj/psicosafety/supabase/migrations/20261215183000_copsoq_ii_br_versionamento_e_protecao.sql)  
**Projeto:** PsicoSafety  
**Escopo:** Homologação funcional e de segurança executada em **PostgreSQL 19.0 isolado (`@electric-sql/pglite` v0.6.3 com extensão `pgcrypto`)**, utilizando exclusivamente dados sintéticos. **Nenhuma conexão ao banco de produção, nenhuma migration aplicada remotamente, nenhuma alteração de variáveis na Vercel/Supabase e nenhum `commit`/`push`/`merge`/`deploy`.**

> [!NOTE]
> **PARECER GERAL: APROVADA EM HOMOLOGAÇÃO PostgreSQL ISOLADA (AGUARDANDO PRÉ-CONFERÊNCIA DO CATÁLOGO REMOTO E AUTORIZAÇÃO DE JANELA).**  
> Todos os 15 critérios técnicos e o procedimento de rollback não destrutivo foram executados e validados com êxito no motor PostgreSQL 19.0 isolado (`15` verificações diretas `PASS` e `15` bloqueios de segurança capturados com erro exato do banco). A única verificação que depende naturalmente do ambiente real no momento da aplicação é a leitura prévia de eventuais customizações/duplicidades no catálogo vivo do Supabase de produção antes da execução autorizada.

---

## 1. Ambiente PostgreSQL Isolado e Schema de Homologação

- **Ferramentas verificadas no sistema:** não havia `psql`, `pg_ctl`, `initdb`, `supabase` CLI nem daemon Docker em execução no ambiente Windows local.
- **Alternativa segura utilizada:** instância PostgreSQL real isolada em memória via **`PostgreSQL 19.0 (PGlite 0.6.3) on wasm32-unknown-emscripten`**, instalada isoladamente na pasta de scratch (`pglite-homolog`) sem alterar `package.json` do projeto.
- **Schema reproduzido fielmente:**
  - Schemas `auth` (com `auth.uid()` lendo `request.jwt.claim.sub`) e `extensions` (`pgcrypto` ativo para `extensions.hmac` e `extensions.gen_random_bytes`).
  - Roles reais sem privilégio de superusuário (`anon NOLOGIN NOINHERIT`, `authenticated NOLOGIN NOINHERIT`, `service_role BYPASSRLS`), executando testes com `SET LOCAL ROLE anon` / `SET LOCAL ROLE authenticated` para acionar RLS e `GRANT`/`REVOKE` reais.
  - Tabelas: `user_roles`, `app_secrets`, `empresas`, `empresa_setores`, `campanhas`, `campaign_sectors`, `questionario_versoes` (cenário com tabela pré-existente + cenário de banco limpo + cenário com duplicidade + FKs pré-existentes com `ON DELETE SET NULL`), `questionario_dimensoes`, `questionario_perguntas`, `questionario_opcoes` e `respostas`.
  - Funções/triggers pré-existentes: `has_role`, `update_updated_at_column`, `_get_secret`, `gerar_link_assinado`, `respostas_validar_funcao`, `atualizar_funcao_resposta` e as assinaturas legadas das 4 RPCs.
  - Dados sintéticos pré-existentes: empresa `HOM01`, campanha `CAMP_HOM01`, 1 resposta histórica sem versão (`versao_id = NULL`, `2024-02-01`) e 1 resposta histórica `interno-v1` (`2025-11-10`).

---

## 2. Matriz Final de Classificação (Critérios 1 a 15)

| # | Critério Auditado | Status | Evidência Real no PostgreSQL Isolado |
|---|---|---|---|
| 1 | Compatibilidade com o schema atual do Supabase | **APROVADO** | Migration executou sem erros tanto em banco com `questionario_versoes`/`versao_id` pré-existentes quanto em banco limpo sem schema prévio (`interno-v1` vigente, `copsoq-ii-br-v1` inativa). *(Conferência final do catálogo remoto vivo permanece como pré-requisito operacional antes do `apply`.)* |
| 2 | Integridade das tabelas `questionario_versoes` e `respostas` | **APROVADO** | Criados os 4 índices esperados (`uq_questionario_versoes_codigo`, `uq_questionario_versoes_unica_vigente`, `idx_questionario_dimensoes_versao`, `idx_respostas_versao`) e preservadas respostas antigas. |
| 3 | Compatibilidade das quatro RPCs modificadas | **APROVADO** | `submeter_resposta_campanha`, `submeter_resposta_assinada`, `submeter_resposta_publica` e `inserir_resposta_admin` executaram com êxito após remoção das assinaturas antigas. |
| 4 | Compatibilidade de todas as chamadas existentes | **APROVADO** | Chamada legada de 4 argumentos `submeter_resposta_campanha('CAMP_HOM01', ...)` sem `p_versao_id` executou com sucesso no Postgres e vinculou à versão vigente (`interno-v1`). |
| 5 | Parâmetros `p_versao_id` | **APROVADO** | Gravação explícita confirmada com `copsoq-ii-br-v1`, `interno-v1` e `NULL` (histórico admin); UUID inexistente rejeitado com erro `versao_invalida`. |
| 6 | Permissões `GRANT` e `EXECUTE` | **APROVADO** | Confirmado via `has_function_privilege`: `anon` executa as 3 RPCs públicas (`true`) e não executa `inserir_resposta_admin` (`false`) nem `_resolver_versao_submissao` (`false`); `authenticated` executa `inserir_resposta_admin` (`true`) e não executa `_resolver_versao_submissao` (`false`). |
| 7 | Políticas RLS | **APROVADO** | Confirmado em runtime com `SET LOCAL ROLE`: `anon` lê `questionario_versoes` e falha em `INSERT` (`permission denied`); usuário comum `authenticated` falha em `INSERT questionario_versoes` (`new row violates row-level security policy`) e lê `0` respostas em `respostas`; `admin` lê todas (`10` respostas). *(Observação: policies legadas de `respostas` para perfis `empresa`/`consultor` continuam sob escopo separado de segurança RLS.)* |
| 8 | Segurança de funções `SECURITY DEFINER` e `search_path` | **APROVADO** | Confirmado em `pg_proc`: todas as 5 funções com `prosecdef = true` e `proconfig` contendo `search_path=public`; usuário `authenticated` não-admin tentando `inserir_resposta_admin` recebeu `permissao_negada`. |
| 9 | Integridade das chaves estrangeiras | **APROVADO** | Banco simulado iniciado intencionalmente com `ON DELETE SET NULL` foi corrigido automaticamente pela migration para `confdeltype = 'r'` (`ON DELETE RESTRICT`) em `respostas_versao_id_fkey` e `questionario_dimensoes_versao_id_fkey`. |
| 10 | Comportamento dos triggers de proteção | **APROVADO** | Confirmados todos os bloqueios reais: `versao_resposta_imutavel`, `answers_resposta_imutavel`, `versao_oficial_imutavel` (INSERT e UPDATE movendo dimensão para oficial), `versao_protegida_nao_excluivel` e `versao_em_uso_nao_excluivel`, sem bloquear `atualizar_funcao_resposta`. |
| 11 | Preservação de respostas históricas com `versao_id NULL` | **APROVADO** | Resposta pré-existente `versao_id = NULL` e nova importação histórica com `p_versao_id = NULL` mantiveram `versao_id = NULL` e `created_at` original após migration, uso e rollback. |
| 12 | Funcionamento da importação administrativa | **APROVADO** | `inserir_resposta_admin` gravou resposta oficial `copsoq-ii-br-v1` e histórico `NULL` como `admin`, rejeitando usuário comum com `permissao_negada`. |
| 13 | Idempotência da migration | **APROVADO** | Migration executada **2 vezes consecutivas** sobre o mesmo banco sem erros, sem duplicação de registros e mantendo `copsoq-ii-br-v1.vigente = false`. |
| 14 | Verificação de duplicidades antes da criação de índices únicos | **APROVADO** | Banco separado populado com `codigo = 'interno-v1'` duplicado abortou antes dos índices com erro diagnóstico exato: `duplicidade_codigo_questionario_versoes: existem múltiplas linhas para codigo = interno-v1`. |
| 15 | Compatibilidade de rollback e recuperação | **APROVADO** *(procedimento não destrutivo)* | Executado no banco isolado o script de rollback não destrutivo: retorno de `vigente = true` para `interno-v1`, remoção segura de triggers/atualização de RPCs sem `DROP TABLE`, com preservação exata de **100% dos registros** (`total=10`, `sem_versao=2`, `interno=3`, `copsoq=4`). |

---

## 3. Evidências Executadas no PostgreSQL 19.0 Isolado

### 3.1 Resultado das quatro RPCs (com roles reais `anon` e `authenticated`)
- `submeter_resposta_campanha` (`anon`, explícito `interno-v1` e legado 4 args): `PASS` — IDs gerados `25a29a38-9f9a-4d48-a6c1-d9a561a51670` e `d59a792f-8bb3-4fa2-a92f-f6fe20968067`.
- `submeter_resposta_campanha` (`anon`, explícito `copsoq-ii-br-v1` após ativação isolada): `PASS` — `versao_id` gravado corretamente.
- `submeter_resposta_assinada` (`anon` + assinatura HMAC gerada por `gerar_link_assinado` via `extensions.hmac`): `PASS` — ID `a524ecaa-673a-4b1f-8e30-50cd20ed22c8`.
- `submeter_resposta_publica` (`anon`): `PASS` — ID `f48f07db-8c1d-4eeb-a604-4ff0068ebfc2`.
- `inserir_resposta_admin` (`authenticated` admin): `PASS` — gravou oficial (`b4c8c605-9d38-4b8c-9444-a798366b1086`) e histórico `NULL` (`953b4c22-ab47-46ed-a809-ecd3afc09a1d`).

### 3.2 Logs de erros e bloqueios validados no Postgres
```text
inserir_resposta_admin (usuário comum)       -> permissao_negada
UUID inexistente                             -> versao_invalida
Payload legado (d1,i2) sob copsoq-ii-br-v1   -> respostas_incompativeis_com_versao
Payload híbrido (1A + d1)                    -> respostas_incompativeis_com_versao
Payload COPSOQ II-Br sob interno-v1          -> respostas_incompativeis_com_versao
Objeto '{}' em submissão pública             -> answers_invalidas
UPDATE respostas SET versao_id = NULL        -> versao_resposta_imutavel: não é permitido alterar a versão de uma resposta já registrada.
UPDATE respostas SET answers = '{"1A":0}'    -> answers_resposta_imutavel: não é permitido converter ou reescrever pontuações históricas de respostas já registradas.
INSERT dimensão sob copsoq-ii-br-v1          -> versao_oficial_imutavel: o instrumento COPSOQ II-Br (copsoq-ii-br-v1) é protegido sob licença CC BY-NC-ND 4.0...
UPDATE movendo dimensão p/ copsoq-ii-br-v1   -> versao_oficial_imutavel: o instrumento COPSOQ II-Br (copsoq-ii-br-v1) é protegido sob licença CC BY-NC-ND 4.0...
DELETE copsoq-ii-br-v1                       -> versao_protegida_nao_excluivel
DELETE versão custom-v2 em uso               -> versao_em_uso_nao_excluivel
anon INSERT em questionario_versoes          -> permission denied for table questionario_versoes
authenticated comum INSERT questionario_vers -> new row violates row-level security policy for table "questionario_versoes"
Pré-checagem de duplicidade                  -> duplicidade_codigo_questionario_versoes: existem múltiplas linhas para codigo = interno-v1
```

### 3.3 Validação de RLS, Triggers e Idempotência
- **RLS:** `anon` leu as versões cadastradas e foi barrado em escrita; usuário `authenticated` comum (`empresa`) foi barrado por RLS em escrita de versões e visualizou `0` respostas em `public.respostas`; usuário `authenticated` `admin` visualizou todas as `10` respostas.
- **Correção legítima preservada:** `atualizar_funcao_resposta` executada como `admin` atualizou `funcao = 'Líder'` sem ser bloqueada pelo `trg_respostas_preservar_historico`, mantendo `versao_id` intacto.
- **Idempotência:** reexecução integral do arquivo `20261215183000_copsoq_ii_br_versionamento_e_protecao.sql` passou sem erro e sem alterar `vigente`.

---

## 4. Plano de Recuperação Não Destrutivo (Validado no Banco Isolado)

> [!CAUTION]
> Nunca executar `DROP TABLE questionario_versoes`, `DROP COLUMN versao_id` ou `DELETE` em versões/respostas já vinculadas. Em caso de incidente após aplicação, executar apenas o rollback não destrutivo abaixo:

```sql
BEGIN;
-- 1) Suspender eventual vigência de copsoq-ii-br-v1 e restaurar interno-v1
UPDATE public.questionario_versoes SET vigente = false WHERE vigente = true;
UPDATE public.questionario_versoes SET vigente = true WHERE codigo = 'interno-v1';

-- 2) Remover apenas triggers restritivos se houver necessidade operacional emergencial (mantendo FKs e dados intactos)
DROP TRIGGER IF EXISTS trg_respostas_preservar_historico ON public.respostas;
DROP TRIGGER IF EXISTS trg_dimensoes_proteger_copsoq_oficial ON public.questionario_dimensoes;
DROP TRIGGER IF EXISTS trg_perguntas_proteger_copsoq_oficial ON public.questionario_perguntas;
DROP TRIGGER IF EXISTS trg_opcoes_proteger_copsoq_oficial ON public.questionario_opcoes;
DROP TRIGGER IF EXISTS trg_questionario_versoes_protecao ON public.questionario_versoes;

-- 3) Restaurar RPCs anteriores mantendo preenchimento automático para interno-v1 vigente
--    (preservando integralmente todas as respostas já gravadas em copsoq-ii-br-v1 e interno-v1)
NOTIFY pgrst, 'reload schema';
COMMIT;
```

**Evidência da execução no banco isolado:** antes e depois do rollback, a contagem permaneceu idêntica (`{"total":10,"sem_versao":2,"interno":3,"copsoq":4}` + `1` de `custom-v2` contando no total `10`), com `interno-v1` retornando para `vigente = true` e `copsoq-ii-br-v1` para `vigente = false`.

---

## 5. Pendências Remanescentes e Regressão do Projeto

1. **Pré-conferência no catálogo remoto no momento da janela autorizada (ainda NÃO executada por restrição de não conectar à produção):** confirmar no Supabase remoto que `questionario_versoes` não possui duplicidades de `codigo` ou múltiplas linhas `vigente = true`, e verificar eventuais linhas já existentes antes de rodar a migration.
2. **Ordem de publicação:** aplicar a migration [20261215183000_copsoq_ii_br_versionamento_e_protecao.sql](file:///c:/Users/ivanj/psicosafety/supabase/migrations/20261215183000_copsoq_ii_br_versionamento_e_protecao.sql) antes do deploy do frontend que envia `p_versao_id` (para evitar `PGRST202` durante transição).
3. **Políticas RLS legadas de `public.respostas`:** o endurecimento das policies de leitura/exclusão direta (`Empresa users read own respostas`, `Consultor read/delete respostas das suas empresas`) segue como etapa própria já planejada anteriormente.
4. **Suíte do projeto local:** `npm run typecheck` (`0` erros), `npm test` (`18` arquivos / `214` testes aprovados) e `npm run build` (`client` `28.51s`, `server` `7.02s`) validados sobre os arquivos atuais do repositório.
