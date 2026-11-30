-- Complemento de supabase/schema.sql: lo que vive FUERA del schema public y pg_dump no exporta.
-- Ejecutar una vez restaurado schema.sql en un proyecto nuevo. Idempotente.
-- Mantener sincronizado si una migración toca Storage o Realtime.

-- 1. Bucket de imágenes (origen: migrations/20261103_storage_and_options.sql)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'store-assets',
  'store-assets',
  true,
  5242880, -- 5 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Storage: sólo lectura pública. La escritura va por el servidor con service_role
--    (ver migrations/20261130_storage_write_policies.sql).
DROP POLICY IF EXISTS store_assets_public_read ON storage.objects;
CREATE POLICY store_assets_public_read
  ON storage.objects FOR SELECT
  USING (bucket_id = 'store-assets');

DROP POLICY IF EXISTS store_assets_owner_insert ON storage.objects;
DROP POLICY IF EXISTS store_assets_owner_update ON storage.objects;
DROP POLICY IF EXISTS store_assets_owner_delete ON storage.objects;

-- 3. Realtime de pedidos
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'orders') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
  END IF;
END
$$;

-- 4. Event trigger que activa RLS en tablas nuevas (pg_dump por schema no lo exporta)
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM pg_event_trigger WHERE evtname = 'ensure_rls') THEN
    CREATE EVENT TRIGGER ensure_rls ON ddl_command_end
      WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      EXECUTE FUNCTION public.rls_auto_enable();
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'ensure_rls: sin permiso; activar RLS automática desde el panel de Supabase';
END
$$;

-- 5. Refuerzo: stores se escribe sólo con service_role
REVOKE INSERT, UPDATE, DELETE ON public.stores FROM anon, authenticated;

-- 6. Verificación: stores_write debe ser false y rls_off debe ser 0
SELECT
  has_table_privilege('authenticated', 'public.stores', 'INSERT, UPDATE, DELETE')
    OR has_table_privilege('anon', 'public.stores', 'INSERT, UPDATE, DELETE') AS stores_write,
  (SELECT count(*) FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND NOT c.relrowsecurity) AS rls_off,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public') AS public_policies;
