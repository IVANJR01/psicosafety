# HOMOLOGAÇÃO FUNCIONAL LOCAL — COPSOQ II-Br (`copsoq-ii-br-v1`)

**Projeto:** PsicoSafety  
**Ambiente:** Local (`c:\Users\ivanj\psicosafety`) — **sem ativação remota**, sem execução de migration remota, sem alteração de variáveis na Vercel/Supabase e sem `commit`/`push`/`merge`/`deploy`.  
**Dados utilizados:** Coorte sintética controlada e mocks unitários (sem alteração de respostas reais de trabalhadores).

---

## 1. Resumo Executivo

Todas as pendências de persistência, versionamento e proteção administrativa do instrumento **COPSOQ II-Br — versão curta brasileira (`copsoq-ii-br-v1`)** foram implementadas e validadas localmente, mantendo `interno-v1` e todo o histórico sem conversão.

**Validação técnica final pós-alterações:**
- `npm run typecheck` (`tsc --noEmit`): **aprovado** (código de saída `0`).
- `npm test` (`vitest run`): **18 arquivos de teste aprovados / 214 testes aprovados** (`copsoq-ii-br-auditoria.test.ts`, `copsoq-ii-br-homologacao.test.ts`, `copsoq-ii-br-persistencia-e-protecao.test.ts` e demais suítes de regressão).
- `npm run build` (`vite build`): **aprovado** (client em `39.53s` e server SSR em `12.71s`, sem erros).

---

## 2. Estrutura de Versionamento

### 2.1 Banco de dados (`src/integrations/supabase/types.ts` + migration proposta)
- **`public.questionario_versoes`:**
  - Colunas: `id (uuid PK)`, `codigo (text UNIQUE)`, `nome (text)`, `descricao (text)`, `vigente (boolean)`, `created_at (timestamptz)`.
  - Índice parcial único `uq_questionario_versoes_unica_vigente ON public.questionario_versoes (vigente) WHERE vigente = true`: garante no máximo **uma** versão vigente simultaneamente.
  - Versões registradas (seed idempotente sem ativação remota):
    - `interno-v1` (*Instrumento Interno PSICOSAFETY (v1)* — mantém `vigente = true` caso nenhuma outra esteja vigente).
    - `copsoq-ii-br-v1` (*COPSOQ II-Br (versão curta brasileira)* — inserida com `vigente = false`).
- **Vínculos por chave estrangeira (`versao_id`):**
  - `public.questionario_dimensoes.versao_id -> public.questionario_versoes(id)` (com índice `idx_questionario_dimensoes_versao`).
  - `public.respostas.versao_id -> public.questionario_versoes(id)` (com índice `idx_respostas_versao`).
- **Preservação histórica (trigger `trg_respostas_preservar_historico`):**
  - Bloqueia `UPDATE` que tente modificar `versao_id` ou `answers` de respostas já gravadas em `public.respostas`. Registros antigos com `interno-v1` ou `versao_id IS NULL` nunca sofrem conversão retroativa nem alteração de pontuação.

### 2.2 Resolução no cliente e no servidor
- `src/lib/copsoq.ts`: `loadDimensions()`, `listarVersoes()`, `ehVersaoCopsoqIIBr()` e `dimensoesDaVersao(versaoId)` reconhecem tanto o código `"copsoq-ii-br-v1"` quanto o **UUID** de `questionario_versoes`, aplicando `COPSOQ_II_BR_DIMENSOES_POR_DOMINIO` (escalas `0..4`/`0..3`, `1B` invertido e `20–23` sem semáforo) sem sobrescrever por `LIKERT_FREQ`/`LIKERT_GRAU` (`1..5`).
- `src/lib/respostas-dimensoes.server.ts`: `carregarDimensoesServidor(versaoId)` consulta `questionario_versoes.codigo` por `id` no servidor antes de ler tabelas relacionais legadas.
- `src/lib/versoes-respostas.ts`: `separarPorVersao()`, `exigirVersaoUnica()` e `recorteDaVersao()` isolam `copsoq-ii-br-v1`, `interno-v1` e registros históricos `versao_id IS NULL`.

---

## 3. Regras de Gravação Explícita das Respostas

Implementadas em `src/lib/respostas.ts`, `src/routes/q.$codigo.index.tsx`, `src/routes/admin.import-respostas.tsx`, `src/integrations/supabase/types.ts` e na função SQL `public._resolver_versao_submissao`:

1. **Envio explícito de `p_versao_id` em todos os fluxos:**
   - **Coleta pública (`/q/$codigo` via `saveResposta`):** envia `versaoId: versaoInfo?.id` explicitamente como `p_versao_id` para as três RPCs públicas: `submeter_resposta_campanha`, `submeter_resposta_assinada` e `submeter_resposta_publica`. Não depende de `DEFAULT` cego no banco caso o catálogo mude enquanto o trabalhador responde.
   - **Importação autenticada (`/admin/import-respostas` via `bulkImportRespostas`):** permite selecionar explicitamente a versão alvo (`Sem versão histórica`, `interno-v1`, `copsoq-ii-br-v1` ou informar `versaoId` por linha no JSON) e envia `p_versao_id` para `inserir_resposta_admin`.
2. **Validação de identificador de versão (`ehUuidVersaoValido` + `_resolver_versao_submissao`):**
   - No cliente: rejeita qualquer string não-UUID em `versaoId` com `Identificador de versão inválido (versao_invalida)` antes de chamar a RPC.
   - No servidor Postgres: quando `p_versao_id` não existe em `public.questionario_versoes`, lança `versao_invalida`.
3. **Bloqueio de mistura entre versões (`validarCoerenciaRespostasVersao` + checagem SQL):**
   - Impede gravar respostas de códigos legados (`d1..of6`) rotuladas como `copsoq-ii-br-v1` (`respostas_incompativeis_com_versao`).
   - Impede gravar respostas de códigos oficiais (`1A..23`) rotuladas como `interno-v1` (`respostas_incompativeis_com_versao`).
4. **Preservação histórica na importação:**
   - Em `inserir_resposta_admin`, `p_versao_id = NULL` mantém `respostas.versao_id = NULL` e `created_at` original para registros anteriores ao versionamento.

---

## 4. Proteções Administrativas (`/admin/questionario`)

Implementadas em `src/lib/questionario-admin.ts` e `src/routes/admin.questionario.tsx`:

- **Filtro e separação explícita por versão:** seletor obrigatório separando `interno-v1`, `copsoq-ii-br-v1` (presente no catálogo mesmo antes da migration remota) e eventuais dimensões sem `versao_id`. Dimensões e perguntas (`filtrarDimensoesPorVersao`, `filtrarPerguntasPorVersao`) nunca aparecem misturadas.
- **Modo somente leitura para `copsoq-ii-br-v1` (CC BY-NC-ND 4.0):**
  - Exibe os 7 domínios e 40 itens oficiais imutáveis com grupo do Quadro 3, valores exatos (`0..4`, `0..3`), marcação explícita de inversão em `1B` e ausência de semáforo nos itens `20–23`.
  - Oculta botões `+ Nova dimensão`, `+ Adicionar pergunta`, `Salvar` e `Remover` (`Trash2`), e não exibe `<Select>` nem opções editáveis de escala `1 a 5`.
- **Bloqueio programático nas mutações (`assertMutacaoPermitidaVersao`):**
  - Antes de qualquer `INSERT`, `UPDATE` ou `DELETE` no Supabase, impede alterar enunciados/dimensões/opções, excluir itens ou aplicar escalas `freq`/`grau`/`1..5` sobre `copsoq-ii-br-v1`.
- **Administração do `interno-v1` preservada:** dimensões, perguntas e escalas `1 a 5` da versão interna continuam editáveis separadamente (incluindo vínculo automático de `versao_id` ao criar nova dimensão).
- **Exportação CSV/PDF da versão selecionada:** quando `copsoq-ii-br-v1` está selecionada, `montarExportacaoOficialCopsoqIIBr` exporta os 40 itens com valores reais `0..4`/`0..3` do Quadro 3.

---

## 5. Migration SQL Proposta

- **Arquivo criado e revisado (NÃO aplicado remotamente):** [20261215183000_copsoq_ii_br_versionamento_e_protecao.sql](file:///c:/Users/ivanj/psicosafety/supabase/migrations/20261215183000_copsoq_ii_br_versionamento_e_protecao.sql)
- **Principais garantias implementadas na migration:**
  1. Idempotência sobre `questionario_versoes`, índices únicos (`codigo` e única linha `vigente = true`), `versao_id` e RLS (`SELECT` público; mutações restritas a `admin`).
  2. Cadastro seguro de `interno-v1` e `copsoq-ii-br-v1` com **`copsoq-ii-br-v1.vigente = false`** (sem ativação automática).
  3. Triggers no Postgres (`trg_questionario_versoes_protecao`, `trg_dimensoes_proteger_copsoq_oficial`, `trg_perguntas_proteger_copsoq_oficial`, `trg_opcoes_proteger_copsoq_oficial`) impedindo exclusão das versões e qualquer `INSERT`/`UPDATE`/`DELETE` em dimensões, perguntas e opções do `copsoq-ii-br-v1` (cobrindo também tentativas de mover itens entre versões em `UPDATE`).
  4. Trigger `trg_respostas_preservar_historico` impedindo alteração retroativa de `versao_id` e `answers` em `public.respostas`.
  5. Redefinição das 4 RPCs (`submeter_resposta_campanha`, `submeter_resposta_assinada`, `submeter_resposta_publica`, `inserir_resposta_admin`) com `p_versao_id uuid DEFAULT NULL`, validação por `_resolver_versao_submissao`, `SECURITY DEFINER`, `SET search_path = public` e `REVOKE ALL FROM PUBLIC`.

---

## 6. Evidências das Verificações e Testes Executados

### 6.1 Homologação funcional (itens 1–10 da etapa anterior)
- **Coleta (`/q/$codigo`):** 7 domínios / 40 itens (`1A`..`23`), 4 instruções do Apêndice VIII (`14A`, `15A`, `17`, definição antes do `23`), `1B` invertido (`Sempre=0 .. Nunca=4`), itens `20–23` com 4 fontes em `${codigo}_fontes` e limpeza ao marcar `"Não"`.
- **Pontuação e Tabela 1:** soma exata por dimensão sem imputação de zero e sem corte de 50%; `13. Satisfação no trabalho` apenas `Seguro`/`Risco` (sem `Atenção`); `20–23` sem semáforo.
- **AEP PDF e `/admin/relatorio`:** eliminação de `NaN%`, correção de `escorePerguntasOuNulo` em `0..4`/`0..3`, exclusão de `1B` dos fatores protetivos, rótulos legíveis das fontes ofensivas, tabela coletiva COPSOQ II-Br por GES e inspeção visual das 15 páginas do PDF sintético.

### 6.2 Testes automatizados de persistência, proteção e regressão (`npm test`)
Arquivo [copsoq-ii-br-persistencia-e-protecao.test.ts](file:///c:/Users/ivanj/psicosafety/src/lib/__tests__/copsoq-ii-br-persistencia-e-protecao.test.ts) cobrindo:
1. Salvar resposta com versão oficial (`copsoq-ii-br-v1`) nos 3 fluxos públicos (`campanha`, `assinada`, `publica`) e no fluxo autenticado (`inserir_resposta_admin`) com envio explícito de `p_versao_id`.
2. Recuperar resposta com versão oficial (`listRespostas`, `exigirVersaoUnica`, `dimensoesDaVersao`).
3. Salvar resposta com versão `interno-v1` e recuperar com estrutura `1..5` preservada.
4. Recuperar e importar registros históricos sem versão (`versao_id: null`) preservando data e respostas originais sem conversão.
5. Rejeitar identificador de versão inválido (não-UUID no cliente e UUID inexistente no servidor retornando `versao_invalida`).
6. Impedir mistura entre versões (`d1..i2` com `copsoq-ii-br-v1` e `1A..23` com `interno-v1`, além de erro por linha em importação em lote).
7. Garantir integridade da apuração coletiva por GES ao coexistirem respostas `copsoq-ii-br-v1`, `interno-v1` e histórico sem versão no mesmo setor.
8. Validar filtro por versão, separação de escalas e bloqueio completo de mutação/exclusão/escala `1..5` em `/admin/questionario` via `questionario-admin.ts`.

**Resultado da execução após a última edição de código:**
- `npm run typecheck`: **0 erros**.
- `npm test`: **18 arquivos / 214 testes aprovados** (0 falhas, 0 ignorados).
- `npm run build`: **client (`39.53s`) e server (`12.71s`) compilados com sucesso**.

---

## 7. Pendências de Infraestrutura e Procedimento Seguro de Ativação

### Pendências antes da ativação
1. Aplicar (somente após autorização) a migration [20261215183000_copsoq_ii_br_versionamento_e_protecao.sql](file:///c:/Users/ivanj/psicosafety/supabase/migrations/20261215183000_copsoq_ii_br_versionamento_e_protecao.sql) no Supabase, depois de conferir as migrations e políticas RLS vigentes no ambiente remoto.
2. Verificar no banco remoto se já existem respostas de testes ou dimensões vinculadas a outro UUID de `copsoq-ii-br-v1` ou `interno-v1` antes de executar a virada.
3. Publicar o código atualizado na Vercel **antes ou junto** da ativação de `copsoq-ii-br-v1`, pois o frontend atualizado envia explicitamente `p_versao_id` para as RPCs atualizadas pela migration.

### Procedimento seguro para ativação (quando autorizado)
1. **Aplicar a migration** `20261215183000_copsoq_ii_br_versionamento_e_protecao.sql` no Supabase e confirmar que `copsoq-ii-br-v1` foi cadastrada com `vigente = false` e `interno-v1` segue intacta.
2. **Realizar o deploy da aplicação** com o código validado (incluindo envio explícito de `p_versao_id`, `/admin/questionario` protegido e apuração COPSOQ II-Br por GES).
3. **Executar a virada transacional de vigência** em janela controlada (somente se não houver coleta `interno-v1` em curso que deva continuar usando o instrumento antigo — ou encerrar/concluir campanhas anteriores antes):
   ```sql
   BEGIN;
   UPDATE public.questionario_versoes SET vigente = false WHERE vigente = true;
   UPDATE public.questionario_versoes SET vigente = true WHERE codigo = 'copsoq-ii-br-v1';
   COMMIT;
   ```
4. **Teste de fumaça pós-ativação (com registro sintético e posterior limpeza se aplicável, ou empresa de homologação):**
   - Abrir `/q/<codigo_homologacao>`, verificar os 7 domínios / 40 itens (incluindo `1B` invertido e `20–23` sem semáforo) e enviar uma resposta;
   - Conferir em `public.respostas` que `versao_id` gravou o UUID de `copsoq-ii-br-v1`;
   - Abrir `/admin/relatorio` (separação de versões preservando `interno-v1` e exibindo Tabela 1 em `copsoq-ii-br-v1`) e `/admin/questionario` (confirmando bloqueio somente leitura no COPSOQ II-Br).
