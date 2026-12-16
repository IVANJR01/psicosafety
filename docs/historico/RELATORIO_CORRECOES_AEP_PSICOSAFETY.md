# RELATÓRIO DE AUDITORIA E CORREÇÕES DO AEP — PSICOSAFETY

**Base analisada:** branch `main` a partir do commit `5d73385` (alterações mantidas localmente, sem commit, push, merge, deploy ou migration).  
**Referências normativas consideradas:** NR-01 (GRO/PGR), NR-17 (AEP/Ergonomia), Guia de Fatores de Riscos Psicossociais Relacionados ao Trabalho (MTE) e Pergunta 11 do documento *Perguntas e Respostas sobre o Capítulo 1.5 da NR-1* (MTE, maio/2026).

---

## 1. Problemas encontrados

1. **Dependência residual de `P×S` derivado do questionário (`probFromScorePct` + `classifyRisco`):**
   - `recomendacoes.ts` (`medidasDoDominio`) selecionava medidas convertendo diretamente o percentual do questionário em `P×S`.
   - `aep-data.ts` (`buildAepDataset`, `calcularIMP`, `LinhaFator`) populava `prob`, `risco`, `contagemNiveis` e `imp` a partir de percentuais do questionário sem avaliação ocupacional em campo.
   - `aep-pdf.ts` ordenava o plano de ação por `fp.risco.nivel`, imprimia tabela de conversão percentual (`0–20%` a `81–100%`) na Escala de Probabilidade da seção 08 e exibia `"P{prob} prelim."` na coluna Avaliação do inventário e nas telas (`risco-matriz.ts`, `empresa-stats.ts`, `pgr-pdf.ts`, `admin.relatorio.tsx`, `empresa.classificacao.tsx`).
   - `caracterizarExposicao()` (`aep-data.ts`) inferia duração, frequência e intensidade da exposição a partir de `f.prob` e `f.sev` mesmo sem avaliação em campo.
2. **Omissão de múltiplos fatores por GES no Inventário e risco de duplicidade:**
   - `fatoresDoInventario()` em `aep-pdf.ts` emitia apenas `[fatorPrincipal, ...pendentes]`, deixando de listar os demais fatores mapeados e avaliados de um GES representativo (`>= 3` respostas).
   - Não havia deduplicação por `perigo` do Guia MTE dentro do mesmo GES caso dimensões distintas mapeassem para o mesmo perigo.
3. **Confusão entre trabalhadores cadastrados e respondentes:**
   - Na seção 01 (`trabAbr = tt.abrangidos ?? data.totalRespostas`) e na seção 05 (`String(s.n)` em `"Nº Trab."` e `"Resp. válidas"`), o total de respondentes era usado como substituto do total de trabalhadores cadastrados.
4. **Bloqueio de classificação ocupacional quando `n < 3` e ausência de sinalização da Pergunta 11 (NR-1 MTE, maio/2026):**
   - GES com menos de 3 respostas ficavam impedidos de ter perigos confirmados e classificados no Inventário/Plano mesmo quando houvesse evidências técnicas diretas (observação, análise da atividade, entrevistas ou diálogo com trabalhadores).
   - Faltavam diferenciação explícita entre `Trab. cadast.`, `Resp. válidas` e `Particip.%`, sinalização específica para GES com 1–2 trabalhadores e advertência automática para baixa participação (`< 50%`).
5. **Paginação, vínculos órfãos, limites de plano e blindagem Stripe (itens complementares da auditoria do sistema):**
   - `getResumoGerencialEmpresa` (`empresa-resumo.functions.ts`) e `listRespostas` / `listRespostasEmpresa` (`respostas.ts`) não paginavam em lotes de 1.000 linhas com critério determinístico `.order("id", { ascending: false })`.
   - `getResumoGerencialEmpresa` e o filtro não-admin de `getDadosPainelAdmin` não contemplavam registros com `empresa_id IS NULL` vinculados via `codigo_empresa`.
   - Limites `max_empresas` e `max_avaliacoes` eram verificados apenas na interface; `createCheckoutSession()` não validava compatibilidade `plan.tipo === profile.account_type` nem assinatura `active`/`trialing` existente; e `stripe-webhook.ts` podia criar empresas duplicadas sob eventos simultâneos em contas `empresa_direta`.

---

## 2. Correções implementadas

1. **Separação definitiva entre Etapa 1 (Questionário), Etapa 2 (Identificação de Perigos/Evidências) e Etapa 3 (Avaliação Ocupacional `P×S`):**
   - `recomendacoes.ts`: criada `getRecomendacoesPorCriticidade()` e atualizado `medidasDoDominio()` para selecionar sugestões preliminares exclusivamente pela criticidade do questionário (`BAIXO` / `MÉDIO` / `ALTO`) quando a avaliação em campo estiver pendente, usando `getRecomendacoesPorFaixa()` apenas quando houver avaliação ocupacional explicitamente confirmada.
   - `aep-data.ts`: `LinhaFator.prob` passou a `number | null` (`null` enquanto não houver avaliação em campo); `riscoConfirmado` e `risco` permanecem `null`, `contagemNiveis` permanece zerado e `calcularIMP()` retorna `{ score: null, nivel: "Avaliação pendente" }` até confirmação ocupacional em campo; `caracterizarExposicao()` retorna `"Pendente de verificação em campo"` quando `avaliacaoOcupacionalConfirmada` é `false`.
   - `risco-matriz.ts`, `empresa-stats.ts`, `empresa-resumo-server.ts`, `pgr-pdf.ts`, `admin.relatorio.tsx` e `empresa.classificacao.tsx`: removida a derivação e exibição automática de `P1..P5` e faixas `P×S` a partir do percentual do questionário (`probPreliminar = null` sem avaliação de campo; `celulasApuracao` retorna `p: "—"`) mantendo a leitura clínica neutra para `Saúde e bem-estar`.
2. **Inventário completo com deduplicação por perigo:**
   - `fatoresDoInventario()` passou a emitir todos os fatores mapeados e respondidos do GES (mantendo o de maior criticidade/risco primeiro), deduplicando perigos idênticos do Guia MTE no mesmo GES, e mantendo `Saúde e bem-estar` e itens não correspondentes de `Interface` fora do Inventário/Plano.
3. **Conformidade com a Pergunta 11 da NR-1 (MTE, maio/2026):**
   - Adicionados helpers `gesMicroEfetivo()`, `calcularParticipacaoPct()` e `baixaParticipacaoQuestionario()` em `aep-data.ts` e suporte estruturado a `trabalhadoresPorGes`, `avaliacoesOcupacionais` e `evidenciasCampoPorGes`.
   - `aep-pdf.ts`: tabela da seção 05 separada em `Trab. cadast.`, `Resp. válidas` e `Particip.`; sinalização de GES com 1–2 trabalhadores (priorizar observação das condições de trabalho, análise da atividade e diálogo com trabalhadores); separação da seção `4.7 Indicador metodológico interno de participação (< 50%)` (explicitando não se tratar de exigência do MTE); suporte a GES com `0` respostas e evidências em `evidenciasCampoPorGes`; implementação de `dimIdParaPerigoMte()` para alinhar medidas ao perigo específico confirmado; e registro de `"Avaliação complementar necessária — Sem classificação artificial de P, S ou P×S"` quando faltarem evidências.
   - Seção 08: removida a coluna que convertia percentuais do questionário em `P1..P5`, substituída pelos critérios ocupacionais de campo; Sumário e títulos das seções 06–09 ajustados para distinguir Etapa 1, Etapa 2 e Etapa 3; Conclusão Técnica reforçada contra inferência de ausência de risco por percentuais baixos.
4. **Paginação, vínculos órfãos, limites de plano e idempotência Stripe:**
   - Criados `supabase-paginacao.ts` (`fetchAllPaginado`, `filtroRespostasEmpresasPostgrest`), `plan-limits-server.ts`, `plan-limits.functions.ts` e `stripe-webhook-server.ts`, integrados em `empresa-resumo.functions.ts`, `admin-respostas.functions.ts`, `respostas.ts`, `empresas.ts`, `campanhas.ts`, `billing.functions.ts` e `stripe-webhook.ts`.

---

## 3. Arquivos alterados e criados

### Alterados
- `src/lib/exports/aep-data.ts`
- `src/lib/exports/aep-pdf.ts`
- `src/lib/recomendacoes.ts`
- `src/lib/risco-matriz.ts`
- `src/lib/empresa-stats.ts`
- `src/lib/empresa-resumo-server.ts`
- `src/lib/pgr-pdf.ts`
- `src/routes/admin.relatorio.tsx`
- `src/routes/empresa.classificacao.tsx`
- `src/lib/empresas.ts`
- `src/lib/campanhas.ts`
- `src/lib/respostas.ts`
- `src/lib/empresa-resumo.functions.ts`
- `src/lib/admin-respostas.functions.ts`
- `src/lib/billing.functions.ts`
- `src/routes/api/public/stripe-webhook.ts`
- `src/lib/__tests__/calculo-risco.test.ts`
- `src/lib/__tests__/regra-unica.test.ts`
- `src/lib/__tests__/interface-telas-pgr.test.ts`
- `src/lib/__tests__/aep-transparencia.test.ts`

### Criados
- `src/lib/supabase-paginacao.ts`
- `src/lib/plan-limits-server.ts`
- `src/lib/plan-limits.functions.ts`
- `src/lib/stripe-webhook-server.ts`
- `src/lib/__tests__/paginacao.test.ts`
- `src/lib/__tests__/planos-e-stripe.test.ts`
- `RELATORIO_CORRECOES_AEP_PSICOSAFETY.md`

---

## 4. Regras metodológicas corrigidas

- Percentual do questionário expressa exclusivamente criticidade coletiva (Etapa 1: `0–49% BAIXO`, `50–79% MÉDIO`, `80–100% ALTO`), sem gerar `P`, `S`, `P×S`, `contagemNiveis` ou `IMP`.
- `P×S` e prazos/prioridades formais só existem quando há avaliação ocupacional fundamentada (`avaliacaoOcupacionalConfirmada`, `avaliacoesOcupacionais` ou `evidenciasCampoPorGes`).
- Trabalhadores cadastrados (`Trab. cadast.`), respondentes (`Resp. válidas`) e participação (`Particip.%`) permanecem separados e não se substituem.
- Não existe número mínimo de 3 respostas para classificar riscos ocupacionais; `< 3` respostas protege apenas o sigilo dos escores e cargos no questionário, permitindo classificação fundamentada por observação, entrevistas e análise das atividades (Pergunta 11 da NR-1 / MTE, maio/2026).
- GES com 1–2 trabalhadores recebem sinalização específica para priorização de observação, análise da atividade e diálogo; baixa participação (`< 50%`) recebe advertência de complementação.
- `Interface trabalho-indivíduo` continua exigindo correspondência real dos itens aplicados; `Saúde e bem-estar` permanece indicador descritivo; DORT não é diagnosticado pelo questionário e mantém nota explícita de encaminhamento à análise ergonômica (NR-17).

---

## 5. Testes executados e resultados

Execução executada após as alterações finais de código (`npm run typecheck`, suítes separadas Grupo A e Grupo B, `npm test` e `npm run build`):

- **`npm run typecheck` (`tsc --noEmit`):** aprovado (código de saída `0`, sem erros de tipo).
- **Grupo A — AEP / PGR / Metodologia NR-01 & MTE (9 arquivos):** **160 testes aprovados (`160 passed`)**:
  - `calculo-risco.test.ts`: 22 aprovados
  - `regra-unica.test.ts`: 26 aprovados
  - `nomenclatura-mte.test.ts`: 13 aprovados
  - `versoes-questionario.test.ts`: 24 aprovados
  - `questionario-export.test.ts`: 3 aprovados
  - `interface-telas-pgr.test.ts`: 10 aprovados
  - `medidas-coletivas.test.ts`: 8 aprovados
  - `rastreabilidade.test.ts`: 14 aprovados
  - `aep-transparencia.test.ts`: 40 aprovados
- **Grupo B — Stripe / Faturamento / Paginação / Segurança & RLS (3 arquivos):** **18 testes aprovados (`18 passed`)**:
  - `planos-e-stripe.test.ts`: 6 aprovados
  - `paginacao.test.ts`: 3 aprovados
  - `seguranca-exclusao-rls.test.ts`: 9 aprovados
- **`npm test` completo (`vitest run`):** **12 arquivos aprovados (`12 passed`) · 178 testes aprovados (`178 passed`)**, sem testes ignorados ou falhos.
- **`npm run build` (`vite build`):** aprovado (bundle client e server compilado em `8.55s`).

---

## 6. Pendências que dependem de avaliação humana

1. **Verificação e registro de campo por profissional habilitado (NR-01 / NR-17):** levantamento presencial/entrevistas, confirmação real dos perigos, validação da eficácia dos controles existentes e definição técnica de `P`, `S`, prazos e responsáveis no GRO/PGR.
2. **Cadastro completo de efetivos (`num_trabalhadores` por setor/GES):** quando não informado no cadastro da empresa, o relatório exibe `"Não inform."` e `Particip. = "—"` até o preenchimento pela empresa/consultoria.
3. **Auditoria dos 28 itens reais da coleta M G HOLANDA no Supabase:** conferir em banco os textos reais aplicados antes de emitir versão definitiva da AEP dessa empresa.
4. **Infraestrutura e segurança em produção (aguardando autorização expressa):**
   - Confirmar variáveis `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` e `SUPABASE_SERVICE_ROLE_KEY` na Vercel antes de remover `carregarFallbackTecnico()` de `src/lib/use-painel-admin.ts`.
   - Homologar e aplicar a migration de RLS e auditoria transacional (`proposta-rls-respostas.sql`) e eventual tabela `stripe_events` em banco de testes antes de produção.
   - Auditar logs e schema de `/denuncias` (`denuncias` e `denuncia_acessos`).

---

## 7. Limitações técnicas não resolvidas neste ciclo

- **Inserção direta de evidências de campo pela interface UI:** `aep-data.ts` e `aep-pdf.ts` já processam `trabalhadoresPorGes`, `avaliacoesOcupacionais` e `evidenciasCampoPorGes`, porém as telas web (`admin.relatorio.tsx`, `admin.setores.tsx`) ainda não possuem formulário dedicado de persistência no Supabase para `avaliacoesOcupacionais` / `evidenciasCampoPorGes` nem campo `num_trabalhadores` por setor na tabela `empresa_setores` (dependem de schema/migration em banco).
- **Enforcement de `max_avaliacoes` no instante do envio público (`saveResposta`):** as RPCs públicas (`submeter_resposta_campanha`, `submeter_resposta_assinada`, `submeter_resposta_publica`) rodam no Postgres e exigem atualização por migration para bloquear novas respostas acima de `max_avaliacoes`; atualmente o limite foi aplicado no servidor na criação de empresas e campanhas.
- **Testes com dados sintéticos:** a suíte automatizada valida regras de negócio, paginação e geração de PDF com dados sintéticos em memória (`jsPDF` real capturado em teste), não tendo executado leitura/escrita contra o Supabase ou Stripe de produção.
- **Não há conformidade legal automática:** nenhuma aprovação de testes substitui o julgamento técnico do responsável de SST nem a análise real das condições de trabalho exigida pela NR-01 e NR-17.

---

## 8. Evidências de revisão visual do PDF gerado

Foi gerado um PDF sintético demonstrativo (`AEP-AUDITORIA-FINAL.pdf`, 14 páginas em modo rascunho) contemplando simultaneamente:
- GES com 1 trabalhador e evidência técnica direta de campo (`Observação direta da atividade` + `Diálogo com o trabalhador`, resultando em `P3 × S4 = 12 MODERADO` sem expor cargo ou escore do questionário).
- GES representativo com 45 trabalhadores cadastrados, 18 respondentes (`40%`) exibindo advertência de baixa participação (`< 50%`), múltiplos fatores do Guia MTE listados no Inventário (sem duplicidade) e `Etapa 3 (P×S): Pendente de evidência e avaliação em campo`.
- GES com 1–2 trabalhadores sem evidência suficiente exibindo `"Avaliação complementar necessária. Sem classificação artificial de P, S ou P×S."`
- Separação clara entre Etapa 1 (Seções 06–07), Etapa 2 e Etapa 3 (Seções 08–10), sem tabela de conversão percentual para `P1..P5` na seção 08 e sem substituição de `Trab. cadast.` por `Resp. válidas` na seção 05.
