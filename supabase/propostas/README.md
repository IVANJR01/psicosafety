# Propostas de migration (não executadas)

Os arquivos desta pasta **não** rodam sozinhos: ficam fora de `supabase/migrations`
de propósito. Antes de executar qualquer um no SQL Editor do Supabase:

1. exporte em CSV `respostas`, `questionario_versoes`, `questionario_dimensoes`,
   `questionario_perguntas` e `questionario_opcoes`;
2. anote o total de `select count(*) from public.respostas;`;
3. execute e confira se o total continua igual.
