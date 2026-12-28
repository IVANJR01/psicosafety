# Estado do banco de produção

Inventário do Supabase de produção do PsicoSafety (`zfprrisalnagbyylvztk`,
organização CONTA_02), levantado **somente por leitura** em 28/12/2026 e
comparado com a branch `main` (commit `9a90aca`, a mesma versão publicada em
produção na Vercel).

Este documento descreve o banco como ele está. Nada aqui foi alterado no banco.
Contagens de linhas são da data do levantamento.

## 1. Resumo

- O código em produção e o banco estão **coerentes**: todas as tabelas, colunas
  e funções que o código da `main` usa existem no banco.
- O que estava fora de sincronia era o **registro** no repositório:
  - 11 migrations aplicadas no banco não tinham arquivo no repositório
    (10 agora estão em `supabase/historico-producao/`; 1 ficou pendente, ver §8);
  - 6 arquivos de `supabase/migrations/` foram aplicados à mão e não estão
    registrados no histórico do banco (ver §8);
  - `src/integrations/supabase/types.ts` estava desatualizado (regenerado neste PR).
- O banco também guarda objetos de um sistema anterior (privacys.online) que
  não são usados pelo PsicoSafety (ver §3).

## 2. Objetos do PsicoSafety

### Tabelas em uso pelo código

| Tabela | Linhas | Observação |
|---|---:|---|
| empresas | 11 | `archived_at` marca empresa arquivada (sem exclusão para usuários) |
| campanhas | 18 | |
| campaign_sectors | 0 | |
| respostas | 196 | Todas com `campanha_id`. Exclusão bloqueada por gatilho; FK com `ON DELETE RESTRICT` |
| respostas_ocultas | 0 | Ocultação no lugar de exclusão |
| respostas_ocultacao_audit | 0 | Auditoria da ocultação |
| empresa_setores | 66 | Inclui `num_trabalhadores` |
| empresa_funcoes | 167 | |
| setor_merge_history | 0 | |
| questionario_versoes | 4 | |
| questionario_dimensoes | 17 | |
| questionario_perguntas | 75 | |
| questionario_opcoes | 20 | |
| aep_avaliacao_campo | 3 | |
| aep_plano_acao | 0 | |
| control_measures | 0 | |
| denuncias | 0 | |
| denuncia_acessos | 0 | |
| profiles | 265 | Compartilhada com o sistema anterior (ver §3); tem colunas `name` e `whatsapp` herdadas |
| user_roles | 2 | Só admin grava |
| plans | 6 | Planos antigos (R$ 197 a R$ 1.997) |
| app_secrets | 1 | Uma chave (`link_signing_secret`), sem acesso pela API |

### Tabelas da Fase 2 do Stripe (aplicadas, código ainda não integrado)

A migration `stripe_fase2_assinaturas` está aplicada (versão no banco
`20261228022617`). O código correspondente está no PR #88, ainda não
integrado à `main`.

| Tabela | Linhas |
|---|---:|
| assinaturas | 0 |
| stripe_clientes | 0 |
| stripe_events | 0 |
| plan_stripe_prices | 0 |

### Tabelas sem uso no código

| Tabela | Linhas | Observação |
|---|---:|---|
| avaliacoes_ocupacionais | 0 | Nenhuma referência no código |
| ges_efetivos | 0 | Nenhuma referência no código |
| plano_acao_medidas | 0 | Nenhuma referência no código |
| empresa_recovery_observations | 8 | Criada pela recuperação das 8 empresas (§8) |

## 3. Objetos do sistema anterior (privacys.online)

O banco já tinha contas e tabelas de outro sistema antes da instalação do
PsicoSafety (migrations de 16/12/2026). Nenhum código do PsicoSafety usa estes
objetos. **Não foram alterados.**

| Objeto | Linhas | Conteúdo |
|---|---:|---|
| subscriptions | 43 | Acessos de teste/assinatura, com usuário e senha guardados sem criptografia |
| xpremium_access | 11 | Liberações de acesso |
| payments | 71 | Pagamentos via PIX e credenciais de acesso; último em 19/05/2026 |
| test_leads | 34 | Cadastros de teste com nome, e-mail, WhatsApp e senha; último em 30/08/2026 |
| Função `has_active_xpremium_access` | — | |
| Tarefa agendada `expire-iptv-trials` | — | `pg_cron`, a cada 5 minutos; chama um endereço externo em `lovable.app`, que respondia 200 em 28/12/2026 |
| Extensão `pg_net` no schema `public` | — | Usada pela tarefa acima |

Contas: das 265 contas de login, **262** vieram do sistema anterior (criadas
entre abril e agosto de 2026, antes da instalação do PsicoSafety). Nenhuma
tem empresa, resposta, papel, plano ou dado do Stripe. 51 delas têm registro em
`subscriptions` ou `xpremium_access`.

## 4. Backups

| Tabela | Linhas | Observação |
|---|---:|---|
| _psicosafety_backup_profiles_20261215 | 263 | Cópia de `profiles` antes da instalação. Contém e-mail, nome e WhatsApp. RLS ligada, sem políticas e sem permissão para `anon`/`authenticated` |
| _psicosafety_backup_user_roles_20261215 | 1 | Cópia de `user_roles` antes da instalação |

O comentário das tabelas diz: "Não apagar sem validação explícita."

## 5. Funções (schema `public`)

- **Públicas (anônimo pode chamar, rodam com privilégio):**
  `get_empresa_publica`, `submeter_resposta_campanha`, `submeter_resposta_assinada`,
  `submeter_resposta_publica`, `submeter_denuncia_publica`, `consultar_denuncia_publica`.
  `submeter_resposta_assinada` e `submeter_resposta_publica` gravam respostas
  sem campanha (nenhuma das 196 respostas veio por elas).
- **Para usuários logados, com checagem de admin por dentro:**
  `admin_set_user_plan`, `admin_set_user_status`, `arquivar_empresa`,
  `gerar_link_assinado`, `inserir_resposta_admin`, `ocultar_resposta_auditada`,
  `reexibir_resposta_auditada`, entre outras.
- **Auxiliares de acesso:** `has_role`, `current_user_plan`, `current_account_type`,
  `current_profile_status`, `current_user_empresa_id`, `assinatura_paga_vigente`.
- **Gatilhos:** `handle_new_user` (cadastro, único gatilho em `auth.users`),
  `proteger_campos_do_perfil` e `trg_profiles_proteger_colunas_sensiveis`
  (bloqueiam mudança de plano, status, tipo de conta e Stripe pelo usuário),
  `respostas_nunca_apagar`, `respostas_validar_funcao`, `update_updated_at_column`.
- Edge Functions: nenhuma.

## 6. Storage

| Bucket | Público | Arquivos |
|---|---|---:|
| empresa-logos | sim | 0 |
| evidencias-sst | não | 0 |

## 7. Alertas de segurança do Supabase (advisors)

| Alerta | Situação |
|---|---|
| Proteção contra senhas vazadas desativada | Configuração do Auth, ainda não alterada |
| `respostas_nunca_apagar` sem `search_path` fixo | Ainda não alterado |
| `pg_net` no schema `public` | Ligado ao sistema anterior |
| Funções privilegiadas públicas (§5) | Intencional, exceto os dois caminhos sem campanha |
| Tabelas com RLS e sem políticas (backups, `app_secrets`, `stripe_clientes`, `plan_stripe_prices`, `empresa_recovery_observations`) | Bloqueio total pela API, como esperado |

## 8. Migrations fora de sincronia

### Aplicadas no banco, sem arquivo no repositório

Copiadas para `supabase/historico-producao/` (conteúdo exato, MD5 conferido;
**não executar**):

- 20261216011332 backup_existing_profiles_and_roles_before_psicosafety
- 20261216011339 extend_existing_role_enum_for_psicosafety
- 20261216011356 bootstrap_psicosafety_schema_compatible_with_existing_accounts
- 20261216011720 add_questionnaire_versioning_and_stamp_new_responses
- 20261216011805 protect_companies_campaigns_and_assessment_responses
- 20261216012226 add_soft_archive_and_restore_user_provisioning
- 20261216012605 hide_archived_companies_from_client_reads
- 20261216012817 tighten_response_update_rpc_and_remove_duplicate_role_index
- 20261216013237 restrict_xpremium_access_check_to_self_or_admin
- 20261216184552 seguranca_profiles_denuncia_stripe

**Pendente:** `20261216011820 recover_eight_companies_from_admin_screenshot`
não foi copiada, porque contém dados reais de identificação de empresas clientes.

### No repositório, aplicadas à mão, sem registro no histórico do banco

Os objetos de cada uma foram conferidos e existem no banco:

- 20261218120000_protege_campos_do_perfil
- 20261219130000_respostas_impedir_exclusao_em_cascata
- 20261219130100_respostas_ocultar_em_vez_de_apagar
- 20261219160000_aep_avaliacao_campo
- 20261219170000_aep_ajustes_p
- 20261219190000_aep_plano_acao

Cuidado: uma ferramenta que compare o histórico (por exemplo `supabase db push`)
veria essas 6 como "não aplicadas" e tentaria rodá-las de novo. Registrá-las no
histórico é uma alteração no banco de produção e depende de autorização.

### Mesma migration com versões diferentes

- `stripe_fase2_assinaturas`: arquivo `20261228120000` na branch do PR #88;
  registrada no banco como `20261228022617`.

### Ainda não aplicada (correto)

- `20261228150000_central_planos` (PR #89), aguardando autorização.
- `20261229100000_entitlement_limites` (entitlement e limites do plano), aguardando
  autorização. Ao aplicar, nada muda: os limites nascem desligados
  (`config_cobranca.limites_ativos = false`) e só valem para contas com assinatura.

### Histórico antigo

As 40 migrations de maio a julho de 2026 constam no histórico do banco com a
versão original. 37 delas foram registradas de novo em 16/12/2026 (versões
`20261216011416` a `20261216011554`), com o nome original. As outras 3 foram
marcadas no próprio nome: `20260511164310` substituída pelo bootstrap,
`20260515214738` pulada de propósito e `20260715122803` substituída por
`20260715125123`.

## 9. Inconsistências conhecidas

- `types.ts` (corrigido neste PR) não tinha 16 tabelas, 6 funções e as colunas
  `empresas.archived_at` e `empresa_setores.num_trabalhadores`; tinha
  `questionario_dimensoes.dominio`, que não existe no banco (o código não usa).
- A página inicial (`src/routes/index.tsx`) mostra preços fixos diferentes dos
  planos do banco.
- O portal da empresa mostra um link por código de empresa, que grava pelo
  caminho sem campanha.
- O segredo dos links assinados fica em `app_secrets`, e não no Vault.
- `profiles` mantém as colunas `name` e `whatsapp` do sistema anterior.
