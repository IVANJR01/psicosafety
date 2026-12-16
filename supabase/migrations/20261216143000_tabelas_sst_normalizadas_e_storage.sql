-- =====================================================================
-- DB-03 & INF-02: Tabelas SST dedicadas, bucket privado evidencias-sst
-- =====================================================================

-- 0) Coluna opcional em empresa_setores para efetivo real por setor/GES
ALTER TABLE public.empresa_setores
  ADD COLUMN IF NOT EXISTS num_trabalhadores integer NULL;

-- 1) Efetivo real por GES / Setor
CREATE TABLE IF NOT EXISTS public.ges_efetivos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  setor_id uuid NULL REFERENCES public.empresa_setores(id) ON DELETE SET NULL,
  ges text NOT NULL,
  setor_nome text NOT NULL,
  num_trabalhadores integer NOT NULL CHECK (num_trabalhadores > 0),
  observacao text NULL,
  updated_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, ges, setor_nome)
);

CREATE INDEX IF NOT EXISTS idx_ges_efetivos_empresa ON public.ges_efetivos(empresa_id);
ALTER TABLE public.ges_efetivos ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ges_efetivos TO authenticated;
GRANT ALL ON public.ges_efetivos TO service_role;

DROP POLICY IF EXISTS "ges_efetivos_select" ON public.ges_efetivos;
CREATE POLICY "ges_efetivos_select" ON public.ges_efetivos
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'tecnico'::app_role)
    OR (public.has_role(auth.uid(), 'consultor'::app_role) AND EXISTS (
      SELECT 1 FROM public.empresas e WHERE e.id = empresa_id AND e.owner_user_id = auth.uid()
    ))
    OR (public.has_role(auth.uid(), 'empresa'::app_role) AND empresa_id = public.current_user_empresa_id())
  );

DROP POLICY IF EXISTS "ges_efetivos_write" ON public.ges_efetivos;
CREATE POLICY "ges_efetivos_write" ON public.ges_efetivos
  FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'tecnico'::app_role)
    OR (public.has_role(auth.uid(), 'consultor'::app_role) AND EXISTS (
      SELECT 1 FROM public.empresas e WHERE e.id = empresa_id AND e.owner_user_id = auth.uid()
    ))
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'tecnico'::app_role)
    OR (public.has_role(auth.uid(), 'consultor'::app_role) AND EXISTS (
      SELECT 1 FROM public.empresas e WHERE e.id = empresa_id AND e.owner_user_id = auth.uid()
    ))
  );

DROP TRIGGER IF EXISTS update_ges_efetivos_updated_at ON public.ges_efetivos;
CREATE TRIGGER update_ges_efetivos_updated_at
  BEFORE UPDATE ON public.ges_efetivos
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2) Avaliações ocupacionais em campo (P x S e evidências)
CREATE TABLE IF NOT EXISTS public.avaliacoes_ocupacionais (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  campanha_id uuid NULL REFERENCES public.campanhas(id) ON DELETE SET NULL,
  ges text NOT NULL,
  setor_nome text NULL,
  local_trabalho text NULL,
  atividade text NULL,
  origem_perigo text NOT NULL DEFAULT 'catalogo_mte' CHECK (origem_perigo IN ('catalogo_mte', 'campo_exclusivo')),
  fonte_identificacao text NULL,
  fonte_circunstancia text NULL,
  trabalhadores_expostos integer NULL,
  dim_id text NULL,
  perigo text NOT NULL,
  agente text NOT NULL,
  consequencia text NOT NULL,
  prob integer NOT NULL CHECK (prob BETWEEN 1 AND 5),
  sev integer NOT NULL CHECK (sev BETWEEN 1 AND 5),
  prob_sem_controles integer NULL CHECK (prob_sem_controles IS NULL OR prob_sem_controles BETWEEN 1 AND 5),
  prob_residual integer NULL CHECK (prob_residual IS NULL OR prob_residual BETWEEN 1 AND 5),
  sev_residual integer NULL CHECK (sev_residual IS NULL OR sev_residual BETWEEN 1 AND 5),
  evidencias jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidencia_detalhe text NULL,
  observacoes text NULL,
  condicoes_reais text NULL,
  frequencia_exposicao text NULL,
  duracao_exposicao text NULL,
  eficacia_controles text NULL,
  controles_existentes text NOT NULL DEFAULT '',
  controles_avaliados jsonb NOT NULL DEFAULT '[]'::jsonb,
  decisao_tecnica text NULL,
  status_avaliacao text NOT NULL DEFAULT 'concluida',
  anexos jsonb NOT NULL DEFAULT '[]'::jsonb,
  historico jsonb NOT NULL DEFAULT '[]'::jsonb,
  justificativa text NOT NULL DEFAULT '',
  medidas_recomendadas jsonb NOT NULL DEFAULT '[]'::jsonb,
  acoes_plano jsonb NOT NULL DEFAULT '[]'::jsonb,
  responsavel_nome text NOT NULL,
  data_avaliacao date NOT NULL,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NULL,
  updated_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_avaliacoes_ocupacionais_empresa ON public.avaliacoes_ocupacionais(empresa_id, data_avaliacao DESC);
ALTER TABLE public.avaliacoes_ocupacionais ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.avaliacoes_ocupacionais TO authenticated;
GRANT ALL ON public.avaliacoes_ocupacionais TO service_role;

DROP POLICY IF EXISTS "avaliacoes_ocupacionais_select" ON public.avaliacoes_ocupacionais;
CREATE POLICY "avaliacoes_ocupacionais_select" ON public.avaliacoes_ocupacionais
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'tecnico'::app_role)
    OR (public.has_role(auth.uid(), 'consultor'::app_role) AND EXISTS (
      SELECT 1 FROM public.empresas e WHERE e.id = empresa_id AND e.owner_user_id = auth.uid()
    ))
    OR (public.has_role(auth.uid(), 'empresa'::app_role) AND empresa_id = public.current_user_empresa_id())
  );

DROP POLICY IF EXISTS "avaliacoes_ocupacionais_write" ON public.avaliacoes_ocupacionais;
CREATE POLICY "avaliacoes_ocupacionais_write" ON public.avaliacoes_ocupacionais
  FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'tecnico'::app_role)
    OR (public.has_role(auth.uid(), 'consultor'::app_role) AND EXISTS (
      SELECT 1 FROM public.empresas e WHERE e.id = empresa_id AND e.owner_user_id = auth.uid()
    ))
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'tecnico'::app_role)
    OR (public.has_role(auth.uid(), 'consultor'::app_role) AND EXISTS (
      SELECT 1 FROM public.empresas e WHERE e.id = empresa_id AND e.owner_user_id = auth.uid()
    ))
  );

DROP TRIGGER IF EXISTS update_avaliacoes_ocupacionais_updated_at ON public.avaliacoes_ocupacionais;
CREATE TRIGGER update_avaliacoes_ocupacionais_updated_at
  BEFORE UPDATE ON public.avaliacoes_ocupacionais
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 3) Plano de Ação SST dedicado com controle de versão otimista (substitui JSON em control_measures)
CREATE TABLE IF NOT EXISTS public.plano_acao_medidas (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresas(id) ON DELETE CASCADE,
  state jsonb NOT NULL DEFAULT '{"acoes":[],"controles":[],"rejeitadas":[],"catalogoCustom":[]}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  updated_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.plano_acao_medidas ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.plano_acao_medidas TO authenticated;
GRANT ALL ON public.plano_acao_medidas TO service_role;

DROP POLICY IF EXISTS "plano_acao_medidas_select" ON public.plano_acao_medidas;
CREATE POLICY "plano_acao_medidas_select" ON public.plano_acao_medidas
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'tecnico'::app_role)
    OR (public.has_role(auth.uid(), 'consultor'::app_role) AND EXISTS (
      SELECT 1 FROM public.empresas e WHERE e.id = empresa_id AND e.owner_user_id = auth.uid()
    ))
    OR (public.has_role(auth.uid(), 'empresa'::app_role) AND empresa_id = public.current_user_empresa_id())
  );

DROP POLICY IF EXISTS "plano_acao_medidas_write" ON public.plano_acao_medidas;
CREATE POLICY "plano_acao_medidas_write" ON public.plano_acao_medidas
  FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'tecnico'::app_role)
    OR (public.has_role(auth.uid(), 'consultor'::app_role) AND EXISTS (
      SELECT 1 FROM public.empresas e WHERE e.id = empresa_id AND e.owner_user_id = auth.uid()
    ))
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'tecnico'::app_role)
    OR (public.has_role(auth.uid(), 'consultor'::app_role) AND EXISTS (
      SELECT 1 FROM public.empresas e WHERE e.id = empresa_id AND e.owner_user_id = auth.uid()
    ))
  );

DROP TRIGGER IF EXISTS update_plano_acao_medidas_updated_at ON public.plano_acao_medidas;
CREATE TRIGGER update_plano_acao_medidas_updated_at
  BEFORE UPDATE ON public.plano_acao_medidas
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 4) INF-02: Bucket privado para evidências fotográficas e documentos SST (substitui base64 no banco)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'evidencias-sst',
  'evidencias-sst',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "evidencias_sst_read" ON storage.objects;
CREATE POLICY "evidencias_sst_read"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'evidencias-sst'
  AND (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'tecnico'::app_role)
    OR (public.has_role(auth.uid(), 'consultor'::app_role) AND EXISTS (
      SELECT 1 FROM public.empresas e
      WHERE e.id::text = (storage.foldername(name))[1]
        AND e.owner_user_id = auth.uid()
    ))
    OR (public.has_role(auth.uid(), 'empresa'::app_role) AND (storage.foldername(name))[1] = public.current_user_empresa_id()::text)
  )
);

DROP POLICY IF EXISTS "evidencias_sst_insert" ON storage.objects;
CREATE POLICY "evidencias_sst_insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'evidencias-sst'
  AND (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'tecnico'::app_role)
    OR (public.has_role(auth.uid(), 'consultor'::app_role) AND EXISTS (
      SELECT 1 FROM public.empresas e
      WHERE e.id::text = (storage.foldername(name))[1]
        AND e.owner_user_id = auth.uid()
    ))
  )
);

DROP POLICY IF EXISTS "evidencias_sst_delete" ON storage.objects;
CREATE POLICY "evidencias_sst_delete"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'evidencias-sst'
  AND (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'tecnico'::app_role)
    OR (public.has_role(auth.uid(), 'consultor'::app_role) AND EXISTS (
      SELECT 1 FROM public.empresas e
      WHERE e.id::text = (storage.foldername(name))[1]
        AND e.owner_user_id = auth.uid()
    ))
  )
);

-- 5) Backfill idempotente dos registros legados gravados em control_measures
INSERT INTO public.plano_acao_medidas (empresa_id, state, updated_by, created_at, updated_at)
SELECT DISTINCT ON (cm.empresa_id)
  cm.empresa_id,
  cm.description::jsonb,
  cm.validated_by,
  cm.created_at,
  cm.updated_at
FROM public.control_measures cm
WHERE cm.status = '__plano_acao_medidas_v1'
  AND cm.description ~ '^\s*\{'
ORDER BY cm.empresa_id, cm.updated_at DESC
ON CONFLICT (empresa_id) DO NOTHING;
