-- Migración: Mesas (consumo en el local)
-- Agrega el tipo de entrega 'dine_in', el número de mesa y la marca de cobro.
-- "Servido" (status) y "cobrado" (paid_at) son cosas distintas: una mesa abierta es
--   delivery_type = 'dine_in' AND paid_at IS NULL AND status <> 'cancelled'.

-- 1. Columnas nuevas en orders
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS table_number text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS paid_at timestamptz;

-- 2. Ampliar el CHECK de tipo de entrega con 'dine_in'
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_delivery_type_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_delivery_type_check
  CHECK (delivery_type IN ('delivery', 'take_away', 'dine_in'));

-- 3. Un pedido de mesa siempre lleva número de mesa (1 a 20 caracteres)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'orders_dine_in_table_check'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_dine_in_table_check CHECK (
        delivery_type <> 'dine_in'
        OR (table_number IS NOT NULL AND char_length(table_number) BETWEEN 1 AND 20)
      );
  END IF;
END
$$;

-- 4. Índice parcial para buscar mesas abiertas (sin cobrar) por local
CREATE INDEX IF NOT EXISTS orders_store_table_open_idx
  ON public.orders (store_id, table_number)
  WHERE table_number IS NOT NULL AND paid_at IS NULL;
