-- Migración: alta de pedidos atómica e idempotente + límites básicos de montos
-- ⚠️ EJECUTAR ANTES del deploy: el código nuevo da de alta los pedidos con create_order().
--    Es compatible con el código anterior, que la ignora.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Clave del cliente: reintentar el mismo pedido no lo duplica
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS client_request_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS orders_store_request_key
  ON public.orders (store_id, client_request_id)
  WHERE client_request_id IS NOT NULL;

-- 2. Cabecera e ítems en una sola transacción. Los importes ya vienen recalculados del servidor.
CREATE OR REPLACE FUNCTION public.create_order(p_order jsonb, p_items jsonb)
RETURNS bigint
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_id bigint;
  v_store_id uuid := (p_order ->> 'store_id')::uuid;
  v_request_id uuid := (p_order ->> 'client_request_id')::uuid;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR p_items = '[]'::jsonb THEN
    RAISE EXCEPTION 'El pedido no tiene ítems';
  END IF;

  INSERT INTO public.orders (
    store_id, client_request_id, origin, customer_name, customer_phone, delivery_type,
    delivery_address, delivery_fee, payment_method, cash_amount, table_number, notes,
    status, subtotal, total
  ) VALUES (
    v_store_id,
    v_request_id,
    COALESCE(p_order ->> 'origin', 'web'),
    p_order ->> 'customer_name',
    p_order ->> 'customer_phone',
    p_order ->> 'delivery_type',
    p_order ->> 'delivery_address',
    COALESCE((p_order ->> 'delivery_fee')::numeric, 0),
    p_order ->> 'payment_method',
    (p_order ->> 'cash_amount')::numeric,
    p_order ->> 'table_number',
    p_order ->> 'notes',
    COALESCE(p_order ->> 'status', 'pending'),
    (p_order ->> 'subtotal')::numeric,
    (p_order ->> 'total')::numeric
  )
  ON CONFLICT (store_id, client_request_id) WHERE client_request_id IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;

  -- Reintento de un pedido que ya se registró: se devuelve el original
  IF v_id IS NULL THEN
    SELECT o.id INTO STRICT v_id
    FROM public.orders o
    WHERE o.store_id = v_store_id AND o.client_request_id = v_request_id;
    RETURN v_id;
  END IF;

  INSERT INTO public.order_items (
    order_id, product_id, product_name, quantity, unit_price, subtotal, selected_options
  )
  SELECT v_id, i.product_id, i.product_name, i.quantity, i.unit_price, i.subtotal, i.selected_options
  FROM jsonb_to_recordset(p_items) AS i(
    product_id uuid, product_name text, quantity integer,
    unit_price numeric, subtotal numeric, selected_options jsonb
  );

  RETURN v_id;
END
$$;

REVOKE ALL ON FUNCTION public.create_order(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order(jsonb, jsonb) TO service_role;

-- 3. Montos válidos. NOT VALID: rige para lo nuevo sin fallar por datos históricos.
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT * FROM (VALUES
      ('products', 'products_price_check', 'base_price >= 0'),
      ('product_option_items', 'product_option_items_price_check', 'price >= 0'),
      ('product_option_groups', 'product_option_groups_max_check', 'max_selectable >= 1'),
      ('stores', 'stores_amounts_check', 'delivery_cost >= 0 AND min_order_amount >= 0'),
      ('orders', 'orders_amounts_check',
        'subtotal >= 0 AND total >= 0 AND delivery_fee >= 0 AND (cash_amount IS NULL OR cash_amount >= 0)')
    ) AS t(tbl, name, expr)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
      WHERE conname = c.name AND conrelid = format('public.%I', c.tbl)::regclass) THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (%s) NOT VALID', c.tbl, c.name, c.expr);
    END IF;
  END LOOP;
END
$$;

-- 4. Las tablas, secuencias y funciones futuras no nacen abiertas a la API
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Verificación: service_ok = true, api_ok = false, columna = 1, checks = 5
SELECT
  has_function_privilege('service_role', 'public.create_order(jsonb, jsonb)', 'EXECUTE') AS service_ok,
  has_function_privilege('anon', 'public.create_order(jsonb, jsonb)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.create_order(jsonb, jsonb)', 'EXECUTE') AS api_ok,
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'client_request_id') AS columna,
  (SELECT count(*) FROM pg_constraint
    WHERE conname IN ('products_price_check', 'product_option_items_price_check',
      'product_option_groups_max_check', 'stores_amounts_check', 'orders_amounts_check')) AS checks;
