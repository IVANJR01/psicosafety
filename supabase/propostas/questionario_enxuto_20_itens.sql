-- PROPOSTA — NÃO EXECUTADA. Leia o README desta pasta antes.
--
-- Cria a versão "Enxuto 20 itens" do questionário (fatores de risco da
-- organização do trabalho). NÃO mexe nas versões existentes nem nas respostas:
-- respostas antigas continuam pontuadas pela estrutura da versão delas.
--
-- Sai da versão nova: Saúde e bem-estar (s1–s7), satisfação geral e "canal
-- seguro" — medem sintoma, satisfação ou proteção, não perigo.
--
-- A versão é criada como NÃO vigente. Confira em Admin → Questionário e só
-- depois rode o passo 3 (torna vigente: o link passa a usar a versão nova).
begin;

-- 0) Pré-requisito: o banco precisa aceitar o mesmo slug/código em versões
--    diferentes. Se ainda houver unicidade global, PARA aqui sem gravar nada.
do $$
begin
  if exists (
    select 1 from pg_indexes
     where schemaname = 'public'
       and tablename in ('questionario_dimensoes', 'questionario_perguntas')
       and indexdef ilike '%unique%'
       and (indexdef ilike '%(slug)%' or indexdef ilike '%(codigo)%')
  ) then
    raise exception 'Unicidade global de slug/codigo ainda existe: a versão nova não pode reutilizar d1, o1... Nada foi gravado.';
  end if;
  if exists (select 1 from public.questionario_versoes where codigo = 'enxuto-20') then
    raise exception 'A versão enxuto-20 já existe. Nada foi gravado.';
  end if;
end $$;

-- 1) Versão
insert into public.questionario_versoes (codigo, nome, descricao, vigente)
values ('enxuto-20', 'Enxuto 20 itens',
        '20 perguntas sobre fatores de risco da organização do trabalho (Guia MTE 2025).', false);

-- 2) Dimensões e perguntas (escala de frequência 1–5)
with v as (select id from public.questionario_versoes where codigo = 'enxuto-20'),
dims as (
  insert into public.questionario_dimensoes (versao_id, slug, titulo, descricao, ordem, ativo)
  select v.id, d.slug, d.titulo, d.descricao, d.ordem, true
    from v, (values
      ('demandas', 'Demandas no trabalho', 'Carga, ritmo e exigências emocionais.', 1),
      ('organizacao', 'Organização e conteúdo', 'Clareza, informação, autonomia e mudanças.', 2),
      ('relacoes', 'Relações e liderança', 'Apoio, comunicação, justiça, respeito e reconhecimento.', 3),
      ('interface', 'Interface trabalho-vida', 'Conflito entre trabalho e vida pessoal.', 4),
      ('ofensivos', 'Comportamentos ofensivos', 'Assédio, discriminação e violência no trabalho.', 5)
    ) as d(slug, titulo, descricao, ordem)
  returning id, slug
)
insert into public.questionario_perguntas (dimensao_id, codigo, texto, escala, reverse, ordem, ativo)
select dims.id, p.codigo, p.texto, 'freq', p.reverse, p.ordem, true
  from dims
  join (values
    ('demandas', 'd1', 'A sua carga de trabalho se acumula porque você não consegue dar conta?', false, 1),
    ('demandas', 'd2', 'Você tem que trabalhar muito rapidamente?', false, 2),
    ('demandas', 'd3', 'Seu trabalho exige que você esconda os seus sentimentos?', false, 3),
    ('demandas', 'd4', 'Seu trabalho é emocionalmente desgastante?', false, 4),
    ('organizacao', 'o1', 'Você sabe exatamente o que é esperado de você no trabalho?', true, 1),
    ('organizacao', 'o2', 'Você recebe com antecedência as informações necessárias para fazer bem o seu trabalho?', true, 2),
    ('organizacao', 'o3', 'Você tem influência/autonomia sobre como realizar suas atividades?', true, 3),
    ('organizacao', 'o4', 'Você pode decidir quando fazer uma pausa?', true, 4),
    ('organizacao', 'o5', 'Quando há mudanças no trabalho, você é informado e ouvido com antecedência?', true, 5),
    ('relacoes', 'r1', 'Você recebe ajuda e apoio dos seus colegas quando precisa?', true, 1),
    ('relacoes', 'r2', 'Você recebe apoio da sua chefia imediata?', true, 2),
    ('relacoes', 'r3', 'Existe boa comunicação entre liderança e trabalhadores?', true, 3),
    ('relacoes', 'r4', 'Os conflitos são tratados de forma justa?', true, 4),
    ('relacoes', 'r5', 'Você se sente respeitado no ambiente de trabalho?', true, 5),
    ('relacoes', 'r6', 'Você sente que seu trabalho é reconhecido e valorizado?', true, 6),
    ('interface', 'i1', 'Você sente que o trabalho consome energia que faria falta para a vida pessoal?', false, 1),
    ('interface', 'i2', 'Você sente que o trabalho exige tempo que faria falta para a vida pessoal?', false, 2),
    ('ofensivos', 'of1', 'Você sofreu humilhação, constrangimento ou assédio moral no trabalho?', false, 1),
    ('ofensivos', 'of2', 'Você sofreu comentários ofensivos, discriminação ou assédio sexual no trabalho?', false, 2),
    ('ofensivos', 'of3', 'Você sofreu ameaça, intimidação ou violência física no trabalho?', false, 3)
  ) as p(slug, codigo, texto, reverse, ordem) on p.slug = dims.slug;

-- Conferência: 5 dimensões e 20 perguntas na versão nova.
do $$
declare n_d int; n_p int;
begin
  select count(*) into n_d from public.questionario_dimensoes d
    join public.questionario_versoes v on v.id = d.versao_id where v.codigo = 'enxuto-20';
  select count(*) into n_p from public.questionario_perguntas p
    join public.questionario_dimensoes d on d.id = p.dimensao_id
    join public.questionario_versoes v on v.id = d.versao_id where v.codigo = 'enxuto-20';
  if n_d <> 5 or n_p <> 20 then
    raise exception 'Esperado 5 dimensões e 20 perguntas; veio % e %. Nada foi gravado.', n_d, n_p;
  end if;
end $$;

commit;

-- 3) DEPOIS de conferir em Admin → Questionário, tornar vigente (o link
--    público passa a usar a versão nova; respostas antigas não mudam):
-- begin;
-- update public.questionario_versoes set vigente = false where vigente;
-- update public.questionario_versoes set vigente = true where codigo = 'enxuto-20';
-- commit;
