CREATE TABLE public.posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 20000),
  author_name text NOT NULL CHECK (char_length(author_name) BETWEEN 1 AND 60),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.posts TO anon, authenticated;
GRANT ALL ON public.posts TO service_role;
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read posts" ON public.posts FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Anyone can write posts" ON public.posts FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE INDEX posts_created_at_idx ON public.posts (created_at DESC);