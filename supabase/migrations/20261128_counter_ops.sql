-- Migración: Operación de mostrador (Fase 2)
-- Pedidos manuales (mostrador / teléfono), monto de efectivo, alias de pago,
-- tiempo estimado, índice de listado y Realtime de pedidos con RLS del dueño.
--
-- Diagnóstico previo (opcional): revisar los CHECK existentes de orders, por ejemplo
-- que payment_method acepte 'card' y que status acepte los estados del flujo.
--   SELECT conname, pg_get_constraintdef(oid) AS definition
--   FROM pg_constraint
--   WHERE conrelid = 'public.orders'::regclass AND contype = 'c';

-- 1. Columnas nuevas en stores
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS payment_alias text;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS estimated_time text DEFAULT '30-45 min';

-- 2. Columnas nuevas en orders
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'web';
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS cash_amount numeric;

-- 3. CHECK de origen del pedido
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'orders_origin_check'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_origin_check CHECK (origin IN ('web', 'counter', 'phone'));
  END IF;
END
$$;

-- 3b. Ampliar CHECKs existentes: pago con tarjeta y estados del flujo de cocina.
--     Se conservan 'confirmed' y 'cancelled' para no invalidar pedidos históricos.
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method IN ('cash', 'transfer', 'mercadopago', 'card'));

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('pending', 'confirmed', 'preparing', 'ready', 'delivered', 'cancelled'));

-- 4. Índice para el listado del panel (pedidos por local, más nuevos primero)
CREATE INDEX IF NOT EXISTS orders_store_created_idx
  ON public.orders (store_id, created_at DESC);

-- 5. Realtime: publicar cambios de orders
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'orders'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
  END IF;
END
$$;

-- 6. RLS: el dueño puede leer los pedidos de su local (requerido por Realtime y el panel)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'orders'
      AND cmd IN ('SELECT', 'ALL')
  ) THEN
    CREATE POLICY orders_owner_select
      ON public.orders
      FOR SELECT
      TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.stores s
          WHERE s.id = orders.store_id
            AND s.owner_id = auth.uid()
        )
      );
  END IF;
END
$$;

-- 7. RLS: el dueño puede leer los ítems de los pedidos de su local
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'order_items'
      AND cmd IN ('SELECT', 'ALL')
  ) THEN
    CREATE POLICY order_items_owner_select
      ON public.order_items
      FOR SELECT
      TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.orders o
          JOIN public.stores s ON s.id = o.store_id
          WHERE o.id = order_items.order_id
            AND s.owner_id = auth.uid()
        )
      );
  END IF;
END
$$;
