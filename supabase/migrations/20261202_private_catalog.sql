-- Migración: cerrar la lectura anónima (locales, carta y listado de archivos)
-- ⚠️ EJECUTAR DESPUÉS del deploy que lee la carta en el servidor (getStoreCatalog con
--    service_role). Con el código anterior, la carta deja de funcionar.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. La API anónima ya no lee nada: la carta la arma el servidor, filtrando por local
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;

-- 2. Sin lectura pública, cada dueño ve sólo lo suyo (policies de dueño, que se conservan)
DROP POLICY IF EXISTS "Lectura pública de locales" ON public.stores;
DROP POLICY IF EXISTS "Lectura pública de categorías activas" ON public.categories;
DROP POLICY IF EXISTS "Lectura pública de productos activos" ON public.products;
DROP POLICY IF EXISTS pog_public_select ON public.product_option_groups;
DROP POLICY IF EXISTS poi_public_select ON public.product_option_items;

-- 3. El bucket es público: las imágenes se sirven por URL sin policy. Esta sólo permitía listarlas.
DROP POLICY IF EXISTS store_assets_public_read ON storage.objects;

COMMIT;

-- Verificación: deben quedar 7 policies y anon_lee = false en todas las filas
SELECT tablename, policyname, cmd,
  has_table_privilege('anon', format('public.%I', tablename), 'SELECT') AS anon_lee
FROM pg_policies WHERE schemaname = 'public' ORDER BY 1, 2;
