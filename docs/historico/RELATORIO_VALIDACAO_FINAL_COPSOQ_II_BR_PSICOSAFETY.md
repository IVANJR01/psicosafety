# Relatório de Validação Final — COPSOQ II-Br Oficial | PsicoSafety

**Estado da especificação oficial e validação em código:** `CONCLUÍDA E VALIDADA EM TESTES DE FRONTEIRA` (`COPSOQ_II_BR_IMPLEMENTACAO_CONCLUIDA = true` em [src/lib/copsoq.ts](file:///c:/Users/ivanj/psicosafety/src/lib/copsoq.ts) e `implementacaoOficialConcluida: true` em [src/lib/questionario-auditoria.ts](file:///c:/Users/ivanj/psicosafety/src/lib/questionario-auditoria.ts)).  
**Estado da ativação remota:** `VERSAO_COPSOQ_II_BR_V1.vigente = false` — o código mantém `copsoq-ii-br-v1` como versão imutável e independente do legado `interno-v1`, sem aplicação de migration remota, sem conversão automática de respostas antigas e sem `commit`, `push`, `merge` ou `deploy`.

---

## 1. Fontes Primárias Consultadas e Estrutura Científica

1. **Sato TO, Triches MI, Miranda FM, Lemes LC, Claudio ACJ, Moriguchi CS, Mininel VA.** *Copenhagen Psychosocial Questionnaire – versão curta brasileira (COPSOQ II-Br): aplicação e potencialidades para avaliação dos fatores psicossociais do trabalho no contexto da NR-1*. Revista Brasileira de Saúde Ocupacional (RBSO), 2026;51:e21. DOI: `10.1590/2317-6369/30925pt2026v51e21` (Quadro 3, p. 9–10; Tabela 1, p. 10–12; Figura 1 e orientações, p. 12–13).
2. **Gonçalves, J. S.** *Os aspectos psicossociais no trabalho*. Tese de Doutorado — Programa de Pós-Graduação em Fisioterapia, UFSCar, 2019 (Apêndice I, p. 33; Apêndice VIII — versão final do questionário COPSOQ II-Br, p. 78–81).
3. **Gonçalves JS, Moriguchi CS, Chaves TC, Sato TO.** *Cross-cultural adaptation and psychometric properties of the short version of COPSOQ II-Brazil*. Revista de Saúde Pública, 2021;55:69. DOI: `10.11606/s1518-8787.2021055003123`.

### Separação entre organização operacional e estrutura fatorial
- **Organização operacional do instrumento (`COPSOQ_II_BR_DOMINIOS` / `COPSOQ_II_BR_DIMENSOES` / `COPSOQ_II_BR_ITENS` em [src/lib/copsoq-ii-br.ts](file:///c:/Users/ivanj/psicosafety/src/lib/copsoq-ii-br.ts)):** **40 itens**, **23 dimensões operacionais** (19 com classificação por soma e 4 de comportamentos ofensivos sem semáforo) e **7 domínios**.
- **Estrutura fatorial da validação de 2021 (Gonçalves et al., 2021):** **7 domínios e 11 dimensões** na análise psicométrica exploratória — mantida explicitamente documentada sem misturar a solução fatorial com as 23 escalas de aplicação.

---

## 2. Os 7 Domínios, 23 Dimensões e 40 Itens Conferidos

Transcrição integral conforme o **Apêndice VIII** de Gonçalves (2019, p. 78–81) e conferência literal com a **Tabela 1** de Sato et al. (2026, p. 10–12), implementada em [src/lib/copsoq-ii-br.ts](file:///c:/Users/ivanj/psicosafety/src/lib/copsoq-ii-br.ts):

| Domínio | Dimensão (1–23) | Código | Enunciado oficial conferido (Apêndice VIII / Tabela 1) | Grupo Quadro 3 | Tabela 1 (Seguro / Atenção / Risco) |
| --- | --- | --- | --- | --- | --- |
| 1. Demandas no trabalho | 1. Demandas quantitativas | `1A` | Você atrasa a entrega do seu trabalho? | Grupo A (`4..0`) | `0–3` / `4` / `5–8` |
| 1. Demandas no trabalho | 1. Demandas quantitativas | `1B` | O tempo para realizar as suas tarefas no trabalho é suficiente? | `1B` invertido (`0..4`) | `0–3` / `4` / `5–8` |
| 1. Demandas no trabalho | 2. Ritmo de trabalho | `2A` | É necessário manter um ritmo acelerado no trabalho? | Grupo A (`4..0`) | `0–3` / `4–5` / `6–8` |
| 1. Demandas no trabalho | 2. Ritmo de trabalho | `2B` | Você trabalha em ritmo acelerado ao longo de toda jornada? | Grupo A (`4..0`) | `0–3` / `4–5` / `6–8` |
| 1. Demandas no trabalho | 3. Demandas emocionais | `3A` | Seu trabalho coloca você em situações emocionalmente desgastantes? | Grupo A (`4..0`) | `0–3` / `4` / `5–8` |
| 1. Demandas no trabalho | 3. Demandas emocionais | `3B` | Você tem que lidar com os problemas pessoais de outras pessoas como parte do seu trabalho? | Grupo A (`4..0`) | `0–3` / `4` / `5–8` |
| 2. Organização e conteúdo do trabalho | 4. Influência no trabalho | `4A` | Você tem um alto grau de influência nas decisões sobre o seu trabalho? | Grupo B freq. (`4..0`) | `5–8` / `4` / `0–3` |
| 2. Organização e conteúdo do trabalho | 4. Influência no trabalho | `4B` | Você pode interferir na quantidade de trabalho atribuída a você? | Grupo B freq. (`4..0`) | `5–8` / `4` / `0–3` |
| 2. Organização e conteúdo do trabalho | 5. Possibilidade de desenvolvimento | `5A` | Você tem a possibilidade de aprender coisas novas através do seu trabalho? | Grupo B grau (`4..0`) | `5–8` / `4` / `0–3` |
| 2. Organização e conteúdo do trabalho | 5. Possibilidade de desenvolvimento | `5B` | O seu trabalho exige que você tome iniciativas? | Grupo B grau (`4..0`) | `5–8` / `4` / `0–3` |
| 2. Organização e conteúdo do trabalho | 6. Significado do trabalho | `6A` | O seu trabalho é significativo? | Grupo B grau (`4..0`) | `6–8` / `5` / `0–4` |
| 2. Organização e conteúdo do trabalho | 6. Significado do trabalho | `6B` | Você sente que o trabalho que você faz é importante? | Grupo B grau (`4..0`) | `6–8` / `5` / `0–4` |
| 2. Organização e conteúdo do trabalho | 7. Comprometimento com o trabalho | `7A` | Você sente que o seu local de trabalho é muito importante para você? | Grupo B grau (`4..0`) | `5–8` / `4` / `0–3` |
| 2. Organização e conteúdo do trabalho | 7. Comprometimento com o trabalho | `7B` | Você recomendaria a um amigo que se candidatasse a uma vaga no seu local de trabalho? | Grupo B grau (`4..0`) | `5–8` / `4` / `0–3` |
| 3. Relações interpessoais | 8. Previsibilidade | `8A` | No seu local de trabalho, você é informado antecipadamente sobre decisões importantes, mudanças ou planos para o futuro? | Grupo B grau (`4..0`) | `5–8` / `4` / `0–3` |
| 3. Relações interpessoais | 8. Previsibilidade | `8B` | Você recebe toda a informação necessária para fazer bem o seu trabalho? | Grupo B grau (`4..0`) | `5–8` / `4` / `0–3` |
| 3. Relações interpessoais | 9. Reconhecimento | `9A` | O seu trabalho é reconhecido e valorizado pelos seus superiores? | Grupo B grau (`4..0`) | `5–8` / `4` / `0–3` |
| 3. Relações interpessoais | 9. Reconhecimento | `9B` | Você é tratado de forma justa no seu local de trabalho? | Grupo B grau (`4..0`) | `5–8` / `4` / `0–3` |
| 3. Relações interpessoais | 10. Clareza do papel | `10A` | O seu trabalho tem objetivos/metas claros(as)? | Grupo B grau (`4..0`) | `6–8` / `4–5` / `0–3` |
| 3. Relações interpessoais | 10. Clareza do papel | `10B` | Você sabe exatamente o que se espera de você no trabalho? | Grupo B grau (`4..0`) | `6–8` / `4–5` / `0–3` |
| 3. Relações interpessoais | 11. Qualidade da liderança | `11A` | Você diria que o seu superior imediato dá alta prioridade para a satisfação com trabalho? | Grupo B grau (`4..0`) | `5–8` / `4` / `0–3` |
| 3. Relações interpessoais | 11. Qualidade da liderança | `11B` | Você diria que o seu superior imediato é bom no planejamento do trabalho? | Grupo B grau (`4..0`) | `5–8` / `4` / `0–3` |
| 3. Relações interpessoais | 12. Suporte social | `12A` | Com que frequência o seu superior imediato está disposto a ouvir os seus problemas no trabalho? | Grupo B freq. (`4..0`) | `6–8` / `4–5` / `0–3` |
| 3. Relações interpessoais | 12. Suporte social | `12B` | Com que frequência você recebe ajuda e suporte do seu superior imediato? | Grupo B freq. (`4..0`) | `6–8` / `4–5` / `0–3` |
| 4. Interface trabalho-indivíduo | 13. Satisfação no trabalho | `13` | Qual o seu nível de satisfação com o seu trabalho como um todo, considerando todos os aspectos? | Item 13 (`3..0`) | `2–3` / **Não possui** / `0–1` |
| 4. Interface trabalho-indivíduo | 14. Conflitos trabalho e família | `14A` | Você sente que o seu trabalho consome tanto sua energia que ele tem um efeito negativo na sua vida particular? | Itens 14 (`3..0`) | `0–2` / `3` / `4–6` |
| 4. Interface trabalho-indivíduo | 14. Conflitos trabalho e família | `14B` | Você sente que o seu trabalho ocupa tanto tempo que ele tem um efeito negativo na sua vida particular? | Itens 14 (`3..0`) | `0–2` / `3` / `4–6` |
| 5. Valores do local de trabalho | 15. Confiança na gestão | `15A` | Você pode confiar nas informações que vêm dos seus superiores? | Grupo B grau (`4..0`) | `5–8` / `4` / `0–3` |
| 5. Valores do local de trabalho | 15. Confiança na gestão | `15B` | Os seus superiores confiam que os funcionários farão bem seu trabalho? | Grupo B grau (`4..0`) | `5–8` / `4` / `0–3` |
| 5. Valores do local de trabalho | 16. Justiça | `16A` | Os conflitos são resolvidos de forma justa? | Grupo B grau (`4..0`) | `5–8` / `4` / `0–3` |
| 5. Valores do local de trabalho | 16. Justiça | `16B` | O trabalho é distribuído de forma justa? | Grupo B grau (`4..0`) | `5–8` / `4` / `0–3` |
| 6. Saúde e bem-estar | 17. Saúde geral | `17` | Em geral, você diria que a sua saúde é: | Item 17 (`4..0`) | `3–4` / `2` / `0–1` |
| 6. Saúde e bem-estar | 18. Sintomas de burnout | `18A` | Com que frequência você tem se sentido fisicamente esgotado? | Grupo A (`4..0`) | `0–2` / `3` / `4–8` |
| 6. Saúde e bem-estar | 18. Sintomas de burnout | `18B` | Com que frequência você tem se sentido emocionalmente esgotado? | Grupo A (`4..0`) | `0–2` / `3` / `4–8` |
| 6. Saúde e bem-estar | 19. Sintomas de estresse | `19A` | Com que frequência você tem se sentido estressado? | Grupo A (`4..0`) | `0–2` / `3` / `4–8` |
| 6. Saúde e bem-estar | 19. Sintomas de estresse | `19B` | Com que frequência você tem se sentido irritado? | Grupo A (`4..0`) | `0–2` / `3` / `4–8` |
| 7. Comportamentos ofensivos | 20. Atenção sexual indesejada | `20` | Você foi exposto a atenção sexual indesejada no seu local de trabalho durante os últimos 12 meses? | Quadro 3 (`Sim,...` / `Não`) | Sem semáforo + 4 fontes |
| 7. Comportamentos ofensivos | 21. Ameaças de violência | `21` | Você foi exposto a ameaças de violência no seu local de trabalho nos últimos 12 meses? | Quadro 3 (`Sim,...` / `Não`) | Sem semáforo + 4 fontes |
| 7. Comportamentos ofensivos | 22. Violência física | `22` | Você foi exposto a violência física em seu local de trabalho durante os últimos 12 meses? | Quadro 3 (`Sim,...` / `Não`) | Sem semáforo + 4 fontes |
| 7. Comportamentos ofensivos | 23. Bullying | `23` | Você foi exposto a “bullying” no seu local de trabalho nos últimos 12 meses? | Quadro 3 (`Sim,...` / `Não`) | Sem semáforo + 4 fontes |

---

## 3. Regras Completas do Quadro 3, Respostas Ausentes e Coletivo por GES

- **Codificações do Quadro 3 implementadas em `ESCALAS_QUADRO3` ([src/lib/copsoq-ii-br.ts](file:///c:/Users/ivanj/psicosafety/src/lib/copsoq-ii-br.ts)):**
  - **Grupo A (`1A`, `2A`, `2B`, `3A`, `3B`, `18A`, `18B`, `19A`, `19B`):** `4 = Sempre`, `3 = Frequentemente`, `2 = Às vezes`, `1 = Raramente`, `0 = Nunca` (maior ponto = maior risco).
  - **Item `1B` (escala invertida):** `0 = Sempre`, `1 = Frequentemente`, `2 = Às vezes`, `3 = Raramente`, `4 = Nunca` (maior ponto = maior risco).
  - **Grupo B — frequência (`4A`, `4B`, `12A`, `12B`):** `4 = Sempre` .. `0 = Nunca` (maior ponto = menor risco).
  - **Grupo B — grau (`5A`–`11B`, `15A`–`16B`):** `4 = Em grande parte`, `3 = Em boa parte`, `2 = De certa forma`, `1 = Pouco`, `0 = Muito pouco` (maior ponto = menor risco).
  - **Item `13` (Satisfação no trabalho):** `3 = Muito satisfeito`, `2 = Satisfeito`, `1 = Insatisfeito`, `0 = Muito insatisfeito` (maior ponto = menor risco).
  - **Itens `14A`–`14B` (Conflitos trabalho e família):** `3 = Sim, com certeza`, `2 = Sim, até certo ponto`, `1 = Sim, mas muito pouco`, `0 = Não, realmente não` (maior ponto = maior risco).
  - **Item `17` (Saúde geral):** `4 = Excelente`, `3 = Muito boa`, `2 = Boa`, `1 = Razoável`, `0 = Ruim` (maior ponto = menor risco).
  - **Itens `20`–`23` (Comportamentos ofensivos):** `"Sim, diariamente"`, `"Sim, semanalmente"`, `"Sim, mensalmente"`, `"Sim, poucas vezes"`, `"Não"`, com seleção múltipla das 4 fontes (`Colegas`, `Gerente ou supervisor`, `Subordinados`, `Clientes, fregueses ou pacientes`) em [q.$codigo.index.tsx](file:///c:/Users/ivanj/psicosafety/src/routes/q.$codigo.index.tsx), sem soma nem semáforo.
- **Respostas ausentes:** Na função `pontuarDimensaoIndividualCopsoqIIBr()`, itens ausentes nunca recebem zero e não se aplica corte universal de `50%`; dimensões incompletas retornam `status: "incompleta"`. O corte interno `>= 50%` permanece sinalizado (`regraInternaAusentes: true`) em `pontuarDimensaoCopsoqOficial()` exclusivamente para o instrumento histórico `interno-v1`.
- **Resultados coletivos por GES (Figura 1):** `apurarColetivoCopsoqIIBrPorGes()` calcula a categoria de cada trabalhador individualmente e consolida `% Seguro`, `% Atenção` (`null` em Satisfação) e `% Risco`, exibidos no painel [admin.relatorio.tsx](file:///c:/Users/ivanj/psicosafety/src/routes/admin.relatorio.tsx), em [aep-data.ts](file:///c:/Users/ivanj/psicosafety/src/lib/exports/aep-data.ts) e no PDF AEP em [aep-pdf.ts](file:///c:/Users/ivanj/psicosafety/src/lib/exports/aep-pdf.ts), com trabalhadores cadastrados, respostas válidas, participação %, advertência de amostra reduzida/trabalhador único e sem conversão automática para `P` ou `S`.

---

## 4. Licença e Atribuição

- **Artigo científico (Sato et al., 2026):** acesso aberto sob licença **CC BY 4.0** (RBSO).
- **Instrumento COPSOQ II-Br:** uso gratuito sob **CC BY-NC-ND 4.0** (COPSOQ International Network / autorização formal à equipe brasileira registrada no Apêndice I de Gonçalves, 2019, p. 33). Não é permitido cobrar pela licença do questionário em si nem alterar seus enunciados mantendo o nome COPSOQ II-Br; é permitida a cobrança por serviços técnicos de avaliação, análise ocupacional e consultoria em SST com atribuição bibliográfica adequada e sem sugerir endosso da rede internacional.

---

## 5. Testes Realizados e Verificação de Build

Resultados executados **após** a última edição em código e testes:

| Verificação | Comando | Resultado observado |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | Aprovado (`tsc --noEmit`, código de saída `0`) |
| Suíte automatizada (Vitest) | `npm test` | Aprovado — `16` arquivos / `206` testes aprovados em `6.21s`, incluindo `8` suítes de testes em [copsoq-ii-br-auditoria.test.ts](file:///c:/Users/ivanj/psicosafety/src/lib/__tests__/copsoq-ii-br-auditoria.test.ts) cobrindo os 40 itens, os 8 padrões do Quadro 3, fronteiras mínimas/máximas/cortes das 19 dimensões da Tabela 1, Satisfação sem faixa Atenção, Comportamentos ofensivos sem semáforo e com 4 fontes, respostas incompletas, distribuição coletiva por GES, sigilo, versionamento (`interno-v1` preservado) e geração de PDF AEP |
| Build de produção (Vite) | `npm run build` | Aprovado (`2980` módulos transformados, concluído em `12.29s`, código de saída `0`) |

---

## 6. Pendências Documentais e Operacionais

1. **Banco remoto / migration:** A versão `copsoq-ii-br-v1` está pronta e imutável no código (`VERSAO_COPSOQ_II_BR_V1.vigente = false`), preservando o legado `interno-v1` e todas as respostas existentes. O cadastro/ativação da nova versão no banco Supabase remoto aguarda autorização expressa de migration/deploy.
2. **Dados ausentes na literatura:** Sato et al. (2026) não publicam um corte numérico universal de itens ausentes por dimensão no artigo (referem solicitação de planilha modelo a `lafipe@ufscar.br`), razão pela qual dimensões incompletas do COPSOQ II-Br permanecem explicitamente não pontuadas no sistema.
