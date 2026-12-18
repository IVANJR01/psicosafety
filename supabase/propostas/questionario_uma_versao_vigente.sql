-- PROPOSTA — NÃO EXECUTADA. Rodar só depois de baixar o CSV das respostas.
-- Não apaga nem altera nenhuma resposta nem pergunta.

-- 1) Conferência (só leitura): quantas respostas cada versão tem.
select v.codigo, v.vigente, count(r.id) as respostas
from questionario_versoes v
left join respostas r on r.versao_id = v.id
group by v.codigo, v.vigente
order by v.vigente desc;

-- 2) Garante que só uma versão fique marcada como vigente (o link usa essa).
create unique index if not exists questionario_versoes_uma_vigente
  on questionario_versoes ((true)) where vigente;
