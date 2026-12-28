# Histórico de produção (somente registro — NÃO EXECUTAR)

Estes arquivos são cópias **exatas** de migrations que já foram aplicadas no
Supabase de produção (`zfprrisalnagbyylvztk`) e que não tinham arquivo no
repositório. O texto foi lido de `supabase_migrations.schema_migrations`
(coluna `statements`), e o MD5 de cada arquivo confere com o MD5 do texto
gravado no banco (tabela abaixo).

**Não rode estes arquivos.** Eles já estão aplicados e registrados no banco
com estas mesmas versões. Ficam fora de `supabase/migrations/` de propósito,
para que nenhuma ferramenta (CLI, CI, `db push`, `db reset`) tente executá-los.

| Versão no banco | Nome | MD5 |
|---|---|---|
| 20261216011332 | backup_existing_profiles_and_roles_before_psicosafety | fccf6b4d0e1e7cd47b2d1e23dfb08f18 |
| 20261216011339 | extend_existing_role_enum_for_psicosafety | 3730446b0617565d1577bd6094eea252 |
| 20261216011356 | bootstrap_psicosafety_schema_compatible_with_existing_accounts | e5f712ae1ef64f2a79015b8c55608fa1 |
| 20261216011720 | add_questionnaire_versioning_and_stamp_new_responses | eb7bc4dba990a5ec27fa4aa0a1bb3afd |
| 20261216011805 | protect_companies_campaigns_and_assessment_responses | f0f7cd14e37b81aa0ac68d092d153bf0 |
| 20261216012226 | add_soft_archive_and_restore_user_provisioning | 0574322fb5234ca5fb186d2f80732cc8 |
| 20261216012605 | hide_archived_companies_from_client_reads | b28996b4df22b5effb660e2e04387fd5 |
| 20261216012817 | tighten_response_update_rpc_and_remove_duplicate_role_index | ab26eab7c4dcc368691039afbf12a286 |
| 20261216013237 | restrict_xpremium_access_check_to_self_or_admin | 7fa3d83b079c4cddf6945d4b0a27ee7e |
| 20261216184552 | seguranca_profiles_denuncia_stripe | 1ddb90a41a42d2693eabf00bd48c89c4 |

## Pendente (não incluída)

| Versão no banco | Nome | Motivo |
|---|---|---|
| 20261216011820 | recover_eight_companies_from_admin_screenshot | Contém dados reais de identificação de empresas clientes (nomes, números no formato de CNPJ e telefone). O conteúdo existe no banco, mas não deve ir para o repositório. Fica registrado só no banco. |

Para conferir um arquivo contra o banco (somente leitura):

```sql
select version, md5(statements[1]) from supabase_migrations.schema_migrations
where version = '<versão>';
```

Veja o inventário completo em `docs/estado-do-banco.md`.
