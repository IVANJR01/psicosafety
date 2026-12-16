# RELATÓRIO DE REESTRUTURAÇÃO METODOLÓGICA COMPLETA — PSICOSAFETY

**Data:** 15/12/2026  
**Escopo:** Questionário (COPSOQ II-Br × Interno), Fatores Protetivos, Identificação de Perigos, Controles Existentes, Eficácia, Probabilidade (P), Severidade (S), Matriz P×S, Plano de Ação, AEP e PGR.

---

## 1. Diagnóstico do questionário anterior — **APROVADO COM RESSALVAS** (auditoria concluída; substituição literal pendente da fonte oficial)

A auditoria integral do banco exportado (`PSICOSAFETY — BANCO DE PERGUNTAS DO QUESTIONÁRIO`, 38 perguntas em 8 dimensões) em comparação com o código local (`src/lib/copsoq.ts`) revelou cinco não conformidades estruturais:
1. **Hibridismo de versionamento:** 10 perguntas estavam com `Sem versão` (`d1–d4`, `v1–v4`, `pe1–pe2`) convivendo com 28 perguntas marcadas como `interno-v1 (vigente)`.
2. **Divergência entre código de fallback e banco real:** o fallback em `src/lib/copsoq.ts` possuía 23 itens e divergia dos textos e códigos reais (`o1` no fallback tratava de influência e `r4` de clareza; no banco exportado `o1` já trata de clareza).
3. **Mistura de construtos heterogêneos:**
   - `1. Exigências laborais` unia demandas quantitativas (`d1`), ritmo (`d2`), ocultação de sentimentos (`d3`) e desgaste emocional (`d4`).
   - `4. Interface trabalho-indivíduo` misturava satisfação geral (`i1`) com conflito trabalho-vida (`i2`, `i3`), enquanto `s7` em Saúde duplicava interferência trabalho-vida.
   - `3. Relações sociais` (`r5`) duplicava literalmente `5. Valores` (`v2`) sobre justiça na resolução de conflitos.
   - `6. Personalidade` (`pe1`, `pe2` — autoeficácia) aparecia ao lado de domínios ocupacionais sem integrar a versão curta validada do COPSOQ II-Br.
   - `8. Comportamentos ofensivos` incluía `of6` (*"A empresa possui canal seguro para relatar problemas?"*), que é controle organizacional, e misturava testemunho (`of2`) com exposição direta sem escala temporal de 12 meses.

## 2. Comparação com a versão oficial escolhida — **APROVADO COM RESSALVAS** (limitação documental registrada)

- **Instrumento oficial adotado como referência:** **COPSOQ II-Br (versão curta brasileira)** — GONÇALVES, J. S.; MORIGUCHI, C. S.; CHAVES, T. C.; SATO, T. O. *Cross-cultural adaptation and psychometric properties of the short version of COPSOQ II-Brazil*. Revista de Saúde Pública, v. 55, n. 69, 2021 (DOI: `10.11606/s1518-8787.2021055003123`), derivada do COPSOQ II Short Version (40 itens, Pejtersen et al., 2010).
- **Licenciamento comercial (COPSOQ International Network):** CC BY-NC-ND 4.0 — vedada a cobrança pela licença do questionário em si ou a distribuição de itens modificados/não validados sob a marca "COPSOQ"; permitida a cobrança de honorários técnicos por aplicação, análise e consultoria SST; recomendada comunicação com a equipe nacional brasileira da rede COPSOQ.
- **Limitação documental explícita:** o texto integral literal dos **40 enunciados exatos validados em português do Brasil** e seu anexo completo de alternativas/cortes brasileiros (Gonçalves et al., 2021) não pôde ser recuperado integralmente nas fontes abertas consultadas nesta sessão (fontes secundárias mesclam itens de Portugal PT-PT ou resumos incompletos). Em cumprimento estrito à diretriz de não inventar nem misturar itens, o sistema **não gravou nem rotulou os itens internos atuais como COPSOQ II-Br oficial**, mantendo `interno-v1` identificado explicitamente ao respondente (`src/routes/q.$codigo.index.tsx`) e registrando o mapeamento completo em `src/lib/questionario-auditoria.ts`.

## 3. Perguntas mantidas (referência de equivalência temática após validação literal) — **APROVADO COM RESSALVAS**

Nenhuma pergunta atual deve ser rotulada literalmente como COPSOQ II-Br sem conferência com o anexo oficial. Tematicamente, **21 itens** têm correspondência estrutural prevista para permanência/alinhamento literal no núcleo principal após confirmação da fonte oficial (`d1`, `d2`, `d3`, `d4`, `o1`, `o2`, `o3`, `o4`, `o5`, `o6`, `r1`, `r2`, `r3`, `r5`, `r6`, `i1`, `i2`, `i3`, `v1`, `v3`, `v4`, `s1`, `s3`, `s4`, `of1`, `of4`, `of5` distribuídos entre substituição literal e reclassificação).

## 4. Perguntas substituídas — **NÃO IMPLEMENTADO** (aguardando anexo oficial do COPSOQ II-Br)

- **15 itens** classificados para substituição literal pelo enunciado/escala oficial correspondente assim que o arquivo integral de Gonçalves et al. (2021) for fornecido: `d1`, `d2`, `d4`, `o3`, `o4`, `r1`, `r2`, `r3`, `i2`, `i3`, `v1`, `v3`, `s1`, `s3`, `s4`, `of1`, `of4`, `of5`.
- **7 itens** classificados para reclassificação dimensional: `d3`, `o1`, `o2`, `o5`, `o6`, `r5`, `r6`, `i1`, `v4`.

## 5. Perguntas removidas do instrumento principal — **APROVADO** (estrutural e em proteção de inventário)

- `v2` (*"Os conflitos são resolvidos de maneira justa no seu trabalho?"*): duplicata de `r5`.
- `s7` (*"O trabalho interfere negativamente na sua vida pessoal?"*): duplicata temática de `i2`/`i3` fora de lugar.
- `pe1` e `pe2` (*Personalidade / autoeficácia*): retiradas do núcleo de fatores de risco ocupacionais via `ehDimensaoPersonalidadeComplementar()` (`src/lib/copsoq.ts`) e inclusão de `personalidade` em `DOMINIOS_DESCRITIVOS` (`src/lib/risco-matriz.ts`).

## 6. Perguntas transferidas para módulos complementares — **APROVADO**

- **Para Questionário Complementar Interno (`questionario_complementar_interno`):** `r4`, `pe1`, `pe2`, `s2`, `s5`, `s6`.
- **Para Avaliação dos Controles Existentes (`avaliacao_controles_existentes`):** `of6` (*"A empresa possui canal seguro para relatar problemas?"*), isolada via `ehItemCanalProtecao()` para nunca diluir ocorrências nem reduzir severidade/probabilidade de assédio.
- **Para Investigação de Ocorrências (`investigacao_ocorrencias`):** `of2` (testemunho de assédio moral) e `of3` (comentários ofensivos/discriminatórios).

## 7. Regras de pontuação implementadas — **APROVADO**

- Implementada `pontuarDimensaoCopsoqOficial()` em `src/lib/copsoq.ts`:
  - Conversão linear para `0–100` (`((raw - min) / (max - min)) * 100`) e escala equivalente `1–5`.
  - Inversão aplicada exclusivamente em itens com `reverse: true` (`100 - escore`).
  - Tratamento oficial de ausentes: exige `respondidas * 2 >= totalItens` e `respondidas >= 1`; abaixo disso invalida a dimensão (`valido: false`, `score0a100: null`).
  - Preservada compatibilidade histórica das versões `interno-v1` sem reinterpretar respostas antigas (`separarPorVersao` e `dimensoesDaVersao`).

## 8. Dimensões e critérios de interpretação — **APROVADO COM RESSALVAS**

- Mantida separação estrita entre **Etapa 1 — Resultados do Questionário** (`CRITICIDADE (%)` + `Triagem BAIXO/MÉDIO/ALTO (questionário)` sem `P1–P5` ou `prelim.`), **Etapa 2 — Fatores Protetivos**, e **Etapa 3–7 — Avaliação Ocupacional**.
- Removido o bloqueio quantitativo por `< 3` respostas na seção **Apuração por GES / Setores** (`src/routes/admin.relatorio.tsx` e `src/lib/apuracao-ges.ts`), exibindo separadamente trabalhadores cadastrados, respostas válidas, participação `%` e os alertas obrigatórios para número reduzido de respostas e trabalhador único, mantendo sigilo gerencial para perfis não técnicos (`!podeVerQualitativoSst`).
- **Ressalva:** os tercis/pontos de corte brasileiros específicos por dimensão do COPSOQ II-Br dependem da tabela normativa da fonte oficial (Etapa 1.1).

## 9. Fatores protetivos — **APROVADO**

- Criado `src/lib/fatores-protetivos.ts` (`extrairFatoresProtetivos`), calculando favorabilidade (`0–100%`) e média (`1–5`) para apoio social de colegas, apoio da liderança, qualidade/comunicação da liderança, reconhecimento/justiça, autonomia, desenvolvimento/significado, clareza das atribuições, cooperação e percepção de canal seguro.
- Integrado na aba **Apuração** (`admin.relatorio.tsx`) e na **Etapa 2 do PDF AEP** (`aep-pdf.ts`), com ressalva explícita de que percepção favorável não comprova programa preventivo nem eficácia de controles.

## 10. Controles existentes — **APROVADO**

- Criado `src/lib/controles-avaliacao.ts` e integrado em `AvaliacaoOcupacionalPanel.tsx`, `avaliacao-ocupacional-server.ts` e `avaliacao-ocupacional.functions.ts` com os 13 campos obrigatórios (nome, descrição, tipo de medida, data de implantação, responsável, GES, trabalhadores abrangidos, frequência, evidências/anexos, abrangência, resultado da verificação, eficácia e justificativa técnica) e os cinco estados exatos: `Implementado`, `Parcialmente implementado`, `Não implementado`, `Implementação não comprovada`, `Ineficaz ou com falhas identificadas`.

## 11. Avaliação de eficácia — **APROVADO**

- Implementadas `validarControleExistente()` e `avaliarEficaciaConjuntoControles()` (`src/lib/controles-avaliacao.ts`): documento isolado ou estado `Planejada` / `Não implementado` / `Implementação não comprovada` / `Ineficaz` bloqueia redução de probabilidade no servidor e na UI.

## 12. Critérios de probabilidade — **APROVADO**

- Documentada em `src/lib/risco-matriz.ts` a constante `CRITERIOS_PROBABILIDADE_INTERNA` (`P1 — Muito baixa` a `P5 — Muito alta`), declarada como metodologia interna compatível com a NR-01 (não imposta pelo MTE e nunca derivada automaticamente do `%` do COPSOQ).

## 13. Critérios de severidade — **APROVADO**

- Adicionada `ESCALA_SEVERIDADE_DETALHADA` (`S1 — Leve` a `S5 — Muito grave`) em `src/lib/risco-matriz.ts`, desvinculada de `n`, de `%` do questionário, de diagnósticos clínicos e da existência de controles (bloqueando redução de `S` residual por controles administrativos).

## 14. Matriz P×S — **APROVADO**

- Implementada `classificarRiscoCompleto()` (`src/lib/risco-matriz.ts`) diferenciando **Risco sem controles**, **Risco atual (com controles verificados)** e **Risco residual (após novas medidas)**, validada no servidor (`validarInputAvaliacaoOcupacional`) e exibida no painel **Campo & P×S** e na Seção 09 do PDF AEP. Ausência de evidências mantém `"Avaliação ocupacional pendente"`.

## 15. Alterações no plano de ação — **APROVADO**

- Implementada `filtrarMedidasJaCobertasPorControleEficaz()` (`src/lib/controles-avaliacao.ts` + `converterRegistrosCampoParaDataset`), impedindo duplicação de medidas já cobertas por controles `Implementado` e `eficaz`.
- Suporte a `acoesPlano` estruturadas (medida preventiva, justificativa, responsável, prazo, prioridade, indicador, situação, evidência e verificação posterior) na Seção 10 (Etapa 8) da AEP sem gerar prazos automáticos quando pendentes.

## 16. Alterações na AEP e no PGR — **APROVADO**

- `src/lib/exports/aep-data.ts` e `src/lib/exports/aep-pdf.ts` atualizados com **Etapa 2 — Fatores Protetivos Percebidos**, explicitação das **9 Etapas metodológicas** até **Etapa 9 — Conclusão Técnica**, distinção entre risco sem controles/atual/residual, rastreabilidade de responsável/data e proteção contra entrada de Personalidade e Saúde no Inventário.
- `src/lib/pgr-pdf.ts` mantido com separação entre criticidade do questionário e P×S pendente até validação em campo.

## 17. Arquivos modificados e criados

- **Criados:** `src/lib/questionario-auditoria.ts`, `src/lib/fatores-protetivos.ts`, `src/lib/controles-avaliacao.ts`, `src/lib/apuracao-ges.ts`, `src/lib/avaliacao-ocupacional-server.ts`, `src/lib/avaliacao-ocupacional.functions.ts`, `src/components/admin/AvaliacaoOcupacionalPanel.tsx`, `src/lib/__tests__/avaliacao-ocupacional.test.ts`, `src/lib/__tests__/apuracao-ges.test.ts`, `src/lib/__tests__/reestruturacao-metodologica.test.ts`.
- **Modificados:** `src/lib/copsoq.ts`, `src/lib/risco-matriz.ts`, `src/lib/control-measures.ts`, `src/lib/exports/aep-data.ts`, `src/lib/exports/aep-pdf.ts`, `src/routes/q.$codigo.index.tsx`, `src/routes/admin.relatorio.tsx`.

## 18. Testes executados — **APROVADO**

- Verificação de tipos: `npm run typecheck` (`tsc --noEmit`).
- Suíte automatizada completa: `npm test` (`vitest run`), incluindo os 24 cenários metodológicos obrigatórios em `src/lib/__tests__/reestruturacao-metodologica.test.ts`.
- Build de produção: `npm run build` (`vite build`).
- Inspeção textual programática dos PDFs AEP e PGR via mock `SpyJsPDF` nos testes (`aep-transparencia.test.ts`, `avaliacao-ocupacional.test.ts`, `reestruturacao-metodologica.test.ts`).

## 19. Resultados — **APROVADO**

- `npm run typecheck`: **exit code 0** (0 erros).
- `npm test`: **15 arquivos aprovados / 198 testes aprovados / 0 falhas / 0 ignorados**.
- `npm run build`: **exit code 0** (`built in 6.70s`).

## 20. Pendências para homologação

1. **Fonte oficial do COPSOQ II-Br (Bloqueio documental de Etapa 1):** fornecer o anexo/PDF completo validado de Gonçalves et al. (2021) para criar a nova versão oficial imutável (`copsoq-ii-br-v1`) com os 40 enunciados, alternativas e pontos de corte literais no banco de dados sem alterar respostas históricas (`interno-v1`).
2. **Migration SQL e RLS no Supabase remoto:** revisar e autorizar a aplicação de `proposta-avaliacao-ocupacional.sql` (tabelas dedicadas `ges_efetivos`, `avaliacoes_ocupacionais` e coluna `empresa_setores.num_trabalhadores`) e `proposta-rls-respostas.sql`. Atualmente o servidor opera de modo íntegro em modo compatível sobre `control_measures` (`__*`).
3. **Testes de integração contra PostgreSQL/Supabase real e conferência visual manual em navegador/PDF:** os testes automatizados usam mocks em memória para o cliente Supabase e `jsPDF`.
4. **Publicação:** alterações mantidas estritamente locais; `commit`, `push`, `merge` e `deploy` aguardam autorização expressa.
