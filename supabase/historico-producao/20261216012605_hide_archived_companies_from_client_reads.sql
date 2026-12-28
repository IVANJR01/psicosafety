
DROP POLICY IF EXISTS "Only active empresas visible" ON public.empresas;
CREATE POLICY "Only active empresas visible"
ON public.empresas AS RESTRICTIVE
FOR SELECT TO public
USING (archived_at IS NULL);
