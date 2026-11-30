-- Migración: endurecer permisos y aislamiento por local
-- La app escribe sólo con service_role: anon y authenticated quedan con SELECT (filtrado por RLS).
-- Ejecutar el archivo completo. Todo o nada: si algo falla, no se aplica ningún cambio.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Permisos mínimos (TRUNCATE ignora RLS; la escritura directa salteaba las validaciones)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

GRANT SELECT ON
  public.stores, public.categories, public.products,
  public.product_option_groups, public.product_option_items
  TO anon, authenticated;
-- Pedidos: sólo el dueño (RLS). Lo usan el panel y Realtime.
GRANT SELECT ON public.orders, public.order_items TO authenticated;

-- 2. stores: el dueño sólo lee. Antes era ALL y sólo el REVOKE le impedía reactivar su suscripción.
DROP POLICY IF EXISTS stores_owner_select ON public.stores;
CREATE POLICY stores_owner_select ON public.stores
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "Dueño administra su local" ON public.stores;

-- 3. orders: los cambios pasan por el servidor (estado, cobro, cancelación)
DROP POLICY IF EXISTS "Dueño actualiza estado de pedidos" ON public.orders;

-- 4. Policies duplicadas. Queda una lectura pública y una de dueño por tabla.
DROP POLICY IF EXISTS "Permitir lectura publica de tiendas" ON public.stores;
DROP POLICY IF EXISTS "Permitir lectura publica de categorias activas" ON public.categories;
DROP POLICY IF EXISTS "Permitir lectura publica de productos activos" ON public.products;

DROP POLICY IF EXISTS "Permitir lectura publica de grupos de opciones" ON public.product_option_groups;
DROP POLICY IF EXISTS "Lectura pública de grupos de opciones" ON public.product_option_groups;
DROP POLICY IF EXISTS "Dueño administra sus grupos de opciones" ON public.product_option_groups;

DROP POLICY IF EXISTS "Permitir lectura publica de items de opciones" ON public.product_option_items;
DROP POLICY IF EXISTS "Lectura pública de opciones individuales" ON public.product_option_items;
DROP POLICY IF EXISTS "Dueño administra opciones individuales" ON public.product_option_items;

-- 5. Claves foráneas por local: un grupo o producto no puede apuntar a otro local,
--    ni siquiera con service_role. Reemplazan a las simples con el mismo ON DELETE.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conname = 'products_id_store_key' AND conrelid = 'public.products'::regclass) THEN
    ALTER TABLE public.products ADD CONSTRAINT products_id_store_key UNIQUE (id, store_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conname = 'categories_id_store_key' AND conrelid = 'public.categories'::regclass) THEN
    ALTER TABLE public.categories ADD CONSTRAINT categories_id_store_key UNIQUE (id, store_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conname = 'product_option_groups_product_store_fkey'
      AND conrelid = 'public.product_option_groups'::regclass) THEN
    ALTER TABLE public.product_option_groups
      ADD CONSTRAINT product_option_groups_product_store_fkey
      FOREIGN KEY (product_id, store_id) REFERENCES public.products (id, store_id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conname = 'products_category_store_fkey' AND conrelid = 'public.products'::regclass) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_category_store_fkey
      FOREIGN KEY (category_id, store_id) REFERENCES public.categories (id, store_id) ON DELETE RESTRICT;
  END IF;
END
$$;

-- Dos FK entre las mismas tablas harían ambiguos los selects embebidos de la API
ALTER TABLE public.product_option_groups DROP CONSTRAINT IF EXISTS product_option_groups_product_id_fkey;
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_category_id_fkey;

-- 6. Índices: FKs sin cubrir y duplicados exactos
CREATE INDEX IF NOT EXISTS order_items_product_idx ON public.order_items (product_id);
CREATE INDEX IF NOT EXISTS product_option_groups_store_idx ON public.product_option_groups (store_id);
DROP INDEX IF EXISTS public.idx_orders_store_date; -- igual a orders_store_created_idx
DROP INDEX IF EXISTS public.idx_stores_slug;       -- igual a stores_slug_key

-- 7. La función del event trigger ensure_rls no necesita ser ejecutable por la API
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'rls_auto_enable: sin permiso para revocar EXECUTE (no es crítico)';
END
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Verificación: deben quedar 12 policies. Pegar el resultado para revisarlo.
SELECT tablename, policyname, cmd, roles
FROM pg_policies WHERE schemaname = 'public' ORDER BY 1, 3, 2;
