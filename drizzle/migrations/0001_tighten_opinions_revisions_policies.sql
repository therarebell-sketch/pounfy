DROP POLICY IF EXISTS "opinions insertable" ON public.opinions;
CREATE POLICY "opinions insertable" ON public.opinions FOR INSERT TO anon, authenticated
WITH CHECK (
  char_length(btrim(body)) BETWEEN 1 AND 5000
  AND (author_name IS NULL OR char_length(author_name) <= 40)
  AND EXISTS (SELECT 1 FROM public.topics t WHERE t.id = topic_id)
);
DROP POLICY IF EXISTS "revisions readable" ON public.topic_revisions;
CREATE POLICY "revisions readable" ON public.topic_revisions FOR SELECT TO anon, authenticated
USING (EXISTS (SELECT 1 FROM public.topics t WHERE t.id = topic_id));