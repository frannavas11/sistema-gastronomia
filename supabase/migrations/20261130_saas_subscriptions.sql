-- Migración: Suscripciones SaaS (estado, vencimiento y plan por local)
-- Ejecutar ANTES del deploy: sin estas columnas los selects de la app fallan y todas las
-- cartas responderían 404. Los locales existentes quedan activos y sin vencimiento.
--
-- Diagnóstico previo: slugs duplicados (debe dar 0 filas)
--   SELECT slug, count(*) FROM public.stores GROUP BY slug HAVING count(*) > 1;

-- 1. Columnas de suscripción. paid_until NULL = sin vencimiento.
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS paid_until timestamptz;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'standard';

-- 2. Planes válidos (espejo de STORE_PLANS en src/lib/subscription.ts)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conname = 'stores_plan_check' AND conrelid = 'public.stores'::regclass) THEN
    ALTER TABLE public.stores ADD CONSTRAINT stores_plan_check
      CHECK (plan IN ('trial', 'standard', 'pro'));
  END IF;
END $$;

-- 3. Slug único: respalda la validación del alta de locales ante altas simultáneas
CREATE UNIQUE INDEX IF NOT EXISTS stores_slug_key ON public.stores (slug);

-- 4. Mesas: finanzas las busca por fecha de cobro
CREATE INDEX IF NOT EXISTS orders_store_paid_idx
  ON public.orders (store_id, paid_at) WHERE paid_at IS NOT NULL;

-- 5. El dueño no puede reactivarse: stores se escribe sólo con service_role
REVOKE INSERT, UPDATE, DELETE ON public.stores FROM anon, authenticated;
