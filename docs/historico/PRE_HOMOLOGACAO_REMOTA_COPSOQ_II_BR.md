# PRÉ-HOMOLOGAÇÃO REMOTA READ-ONLY — MIGRATION COPSOQ II-Br (`copsoq-ii-br-v1`)

**Projeto esperado (produção Vercel):** PSICOSAFETY (`nzwruptcrhjepourlhzz`, conforme [supabase/config.toml](file:///c:/Users/ivanj/psicosafety/supabase/config.toml) e variável configurada na Vercel)  
**Data e hora da confirmação de IDs:** `2026-12-15 21:19:25 (-03:00)`  
**Projeto efetivamente consultado até agora (divergente):** `zfprrisalnagbyylvztk` (`PISCOSAFETY`, `us-east-1`, conta/conexão 2 `...NTA_02` — projeto legado de IPTV/XPremium com `payments`, `subscriptions`, `test_leads`, `xpremium_access`)  
**Migration em análise:** [20261215183000_copsoq_ii_br_versionamento_e_protecao.sql](file:///c:/Users/ivanj/psicosafety/supabase/migrations/20261215183000_copsoq_ii_br_versionamento_e_protecao.sql)  
**Script `READ-ONLY` executado:** [PRE_HOMOLOGACAO_COPSOQ_II_BR_READ_ONLY.sql](file:///c:/Users/ivanj/psicosafety/PRE_HOMOLOGACAO_COPSOQ_II_BR_READ_ONLY.sql)  
**Referências:** [AUDITORIA_MIGRATION_COPSOQ_II_BR.md](file:///c:/Users/ivanj/psicosafety/AUDITORIA_MIGRATION_COPSOQ_II_BR.md) e [HOMOLOGACAO_FUNCIONAL_COPSOQ_II_BR.md](file:///c:/Users/ivanj/psicosafety/HOMOLOGACAO_FUNCIONAL_COPSOQ_II_BR.md)

> [!CAUTION]
> **PARECER TÉCNICO FINAL:**
> - **Para o banco consultado (`zfprrisalnagbyylvztk` / `PISCOSAFETY` em `us-east-1` na conexão 2):** **`C. INCOMPATÍVEL`** — trata-se de outro produto/sistema legado (tabelas de IPTV/XPremium de abril–maio/2026: `payments`, `profiles`, `subscriptions`, `test_leads`, `user_roles`, `xpremium_access`). **NUNCA aplicar a migration neste projeto.**
> - **Para o projeto alvo real (`nzwruptcrhjepourlhzz`, confirmado na Vercel para produção):** **`D. NÃO TESTADO`** — a segunda conexão Supabase (`...NTA_02`) não acessa `nzwruptcrhjepourlhzz`; é necessário conectar a conta/organização proprietária de **`nzwruptcrhjepourlhzz`** (primeira conexão / conta principal ou Lovable Cloud) para rodar a leitura `READ-ONLY`.
> - **Decisão:** **NÃO aplicar** a migration, **NÃO ativar** `copsoq-ii-br-v1` e manter código, Git e Vercel sem alterações até inspecionar **`nzwruptcrhjepourlhzz`**.

---

## 1. Conectividade e Evidência Real Obtida (`H.2` em `2026-12-15T23:47:09Z`)

Não havia conexão MCP/CLI autorizada localmente (`supabase_mcp` aguardando OAuth, sem `.env`, sem CLI `supabase`/`psql`), portanto a inspeção foi executada pelo usuário em modo `READ-ONLY` no SQL Editor usando [PRE_HOMOLOGACAO_COPSOQ_II_BR_READ_ONLY.sql](file:///c:/Users/ivanj/psicosafety/PRE_HOMOLOGACAO_COPSOQ_II_BR_READ_ONLY.sql), retornando integralmente a saída consolidada `relatorio_consolidado_blocos_a_h`.

### 1.1 Prova de que o painel `...NTA_02` NÃO é o banco atual do PsicoSafety (`nzwruptcrhjepourlhzz`)
Os metadados reais retornados às `23:47:09Z` comprovam de forma inequívoca a divergência de ambiente:
1. **`tabelas_public` retornadas (6 tabelas):**
   `payments`, `profiles`, `subscriptions`, `test_leads`, `user_roles`, `xpremium_access`.
   - **Nenhuma** dessas tabelas (`test_leads`, `xpremium_access`, `payments`) existe em `src/` nem em `supabase/migrations/*.sql` do repositório PsicoSafety.
   - **Nenhuma** das tabelas do PsicoSafety (`empresas`, `empresa_setores`, `campanhas`, `campaign_sectors`, `respostas`, `questionario_dimensoes`, `questionario_perguntas`, `questionario_opcoes`, `questionario_versoes`, `control_measures`, `app_secrets`) existe nesse banco.
2. **`migrations_aplicadas` retornadas (18 registros):**
   `20260420213613` até `20260503152939` (de 20/04/2026 a 03/05/2026) — todas anteriores à primeira migration do repositório PsicoSafety (`20260511164310`).
3. **Integridade após a tentativa abortada na Aba 2:**
   Como a consulta JSON rodou **depois** do erro `42P01` da Aba 2 (`20:38` vs `20:47`), confirma-se que `"questionario_versoes"` **não** está em `tabelas_public`: a transação foi revertida integralmente e nada residual foi criado nesse banco `...NTA_02`.

---

## 2. Resultados Reais por Bloco (A–H)

| Bloco | Escopo | Status no Banco Consultado (`...NTA_02`) | Resultado Real Obtido no JSON (`23:47:09Z`) | Status no Projeto Alvo (`nzwruptcrhjepourlhzz`) |
|---|---|---|---|---|
| **A** | Estrutura das 5 tabelas e dependências | **EXECUTADO / INCOMPATÍVEL** | `bloco_a_colunas: []`. Apenas `user_roles` aparece em `bloco_a_rls_tabelas` (`rls: true`, `force_rls: false`). As 5 tabelas centrais e `empresas`/`campanhas` não existem. | **NÃO TESTADO** |
| **B** | Versionamento (`questionario_versoes`) | **EXECUTADO / INCOMPATÍVEL** | `bloco_b_versoes: []`. Tabela `public.questionario_versoes` inexistente (`42P01` confirmado antes). | **NÃO TESTADO** |
| **C** | Índices e constraints | **EXECUTADO / INCOMPATÍVEL** | `bloco_c_constraints: []`, `bloco_c_indices: []` nas 5 tabelas alvo (nenhuma delas existe). | **NÃO TESTADO** |
| **D** | RPCs, funções auxiliares e permissões | **EXECUTADO / INCOMPATÍVEL** | Apenas `has_role(_user_id uuid, _role app_role)` (`secdef: true`, `search_path=public`, `exec_public=true`, `exec_anon=true`, `exec_auth=true`) e `pgcrypto 1.3` (`schema: extensions`). As 4 RPCs, `_get_secret`, `_resolver_versao_submissao` e `grants_rotinas` retornaram vazios (`[]`). | **NÃO TESTADO** |
| **E** | Políticas RLS (`pg_policies`) | **EXECUTADO / INCOMPATÍVEL** | `bloco_e_policies: []` (nenhuma policy nas 5 tabelas alvo porque elas não existem). | **NÃO TESTADO** |
| **F** | Triggers | **EXECUTADO / INCOMPATÍVEL** | `bloco_f_triggers: []` (nenhum trigger nas 5 tabelas alvo). | **NÃO TESTADO** |
| **G** | Histórico agregado de respostas | **EXECUTADO / INCOMPATÍVEL** | `{"tabela_respostas": false}` — tabela `public.respostas` inexistente. | **NÃO TESTADO** |
| **H** | Compatibilidade consolidada com `20261215183000` | **EXECUTADO / INCOMPATÍVEL** | Divergência total de schema e histórico de migrations (`20260420`–`20260503`). Impossível aplicar `20261215183000` neste banco. | **NÃO TESTADO** |

---

## 3. Confronto com os 12 Pontos da Migration `20261215183000`

| # | Verificação Obrigatória | Banco Consultado (`...NTA_02`) | Projeto Real `nzwruptcrhjepourlhzz` |
|---|---|---|---|
| 1 | Tabelas e colunas existem | **INCOMPATÍVEL** (`questionario_*`, `respostas`, `empresas`, `campanhas` ausentes) | **NÃO TESTADO** |
| 2 | Duplicidades de versões | **INCOMPATÍVEL** (`questionario_versoes` ausente) | **NÃO TESTADO** |
| 3 | Mais de uma versão vigente | **INCOMPATÍVEL** (`questionario_versoes` ausente) | **NÃO TESTADO** |
| 4 | FKs com regras esperadas | **INCOMPATÍVEL** (sem FKs/tabelas alvo) | **NÃO TESTADO** |
| 5 | Overloads das 4 RPCs | **INCOMPATÍVEL** (0 das 4 RPCs existem) | **NÃO TESTADO** |
| 6 | Compatibilidade de `p_versao_id` | **INCOMPATÍVEL** (sem RPCs alvo) | **NÃO TESTADO** |
| 7 | `GRANT`s e `EXECUTE` | **INCOMPATÍVEL** (`grants_rotinas: []`; somente `has_role` com `exec_public/anon=true`) | **NÃO TESTADO** |
| 8 | Policies RLS compatíveis | **INCOMPATÍVEL** (`bloco_e_policies: []`; além disso, leitura de definição não substitui teste funcional) | **NÃO TESTADO** |
| 9 | Triggers que sobrescrevem `versao_id` | **INCOMPATÍVEL** (`bloco_f_triggers: []`, `respostas` ausente) | **NÃO TESTADO** |
| 10 | Respostas históricas sem versão | **INCOMPATÍVEL** (`tabela_respostas: false`) | **NÃO TESTADO** |
| 11 | Funções `SECURITY DEFINER` adequadas | **INCOMPATÍVEL** (existe apenas `has_role` com `search_path=public` e `pgcrypto 1.3`; falta `_get_secret`) | **NÃO TESTADO** |
| 12 | Aplicação sem conflito com objetos existentes | **INCOMPATÍVEL** (`42P01` comprovado em `questionario_dimensoes`) | **NÃO TESTADO** |

---

## 4. Incompatibilidades, Ajustes na Migration e Riscos de Aplicação

- **Incompatibilidade principal observada:** o usuário estava conectado ao projeto legado `zfprrisalnagbyylvztk` (`PISCOSAFETY` / `us-east-1` na conta `...NTA_02`), com schema de abril–maio/2026 (`payments`, `subscriptions`, `test_leads`, `xpremium_access` e campos de credenciais IPTV), incompatível com toda a base do PsicoSafety.
- **Ajustes na migration `20261215183000`:** **nenhum ajuste deve ser feito ainda**, porque o schema verdadeiro do projeto `nzwruptcrhjepourlhzz` ainda não foi lido. Qualquer modificação baseada em `zfprrisalnagbyylvztk` seria errada.
- **Riscos de aplicação:**
  1. **Risco crítico — Aplicar migration no projeto errado:** tentar rodar `20261215183000` em projeto errado causa falha (`42P01`) ou, em cenários parciais, criaria tabelas soltas fora do ambiente produtivo real.
  2. **Riscos pendentes no projeto correto (`nzwruptcrhjepourlhzz`):** dessincronização `PGRST202` se o frontend for publicado antes da migration; possíveis overloads de RPCs; FKs com nomes customizados; triggers pré-existentes alterando `versao_id`; e policies RLS legadas em `respostas`.

---

## 5. Verificações Pendentes e Próximos Passos

1. **Localizar e abrir o projeto Supabase correto (`nzwruptcrhjepourlhzz`):**
   - Abrir diretamente `https://supabase.com/dashboard/project/nzwruptcrhjepourlhzz/sql/new` (ou trocar a conta/organização no menu superior esquerdo onde aparece `...NTA_02` para a conta que gerencia `www.psicosafety.com` / Vercel `SUPABASE_URL`, sem expor chaves).
2. **Executar [PRE_HOMOLOGACAO_COPSOQ_II_BR_READ_ONLY.sql](file:///c:/Users/ivanj/psicosafety/PRE_HOMOLOGACAO_COPSOQ_II_BR_READ_ONLY.sql) no projeto `nzwruptcrhjepourlhzz`** e enviar o JSON `relatorio_consolidado_blocos_a_h` aqui para classificação real dos Blocos A–H.
3. **Somente após pré-homologação compatível:** preparar aplicação em homologação e executar testes funcionais de RLS em runtime (`anon`, `authenticated` comum, `empresa`, `consultor`, `tecnico`, `visualizador`, `admin`), visto que a inspeção de `pg_policies` não comprova segurança sozinha.

---

## 6. Parecer Técnico Final

- **Banco consultado (`zfprrisalnagbyylvztk` / `PISCOSAFETY` em `us-east-1`):** **`C. INCOMPATÍVEL`** (projeto legado de IPTV/XPremium sem nenhuma tabela de questionário/respostas do PsicoSafety).
- **Projeto real (`nzwruptcrhjepourlhzz`):** **`D. NÃO TESTADO`** (aguardando execução dos `SELECT`s no projeto correto).
- **Recomendação:** manter migration, ativação de `copsoq-ii-br-v1`, Vercel e Git completamente congelados até inspecionar `nzwruptcrhjepourlhzz`.
