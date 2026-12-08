-- Migración: endurecer RLS y create_order (defensa en profundidad multi-tenant)
-- 1. Policies de lectura del dueño: sólo SELECT, sólo `authenticated` y auth.uid() evaluado una
--    vez por consulta ((select auth.uid())) en vez de una vez por fila.
--    Las escrituras siguen siendo exclusivas de service_role (sin grants a anon/authenticated).
-- 2. create_order rechaza productos de otro local aunque el servidor ya lo valide.
-- 3. Valida los CHECK creados como NOT VALID.
--    Antes de aplicar, confirmar que no hay filas inválidas (consultas al final del archivo).

BEGIN;

-- 1. Policies -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "Dueño administra sus categorías" ON public.categories;
DROP POLICY IF EXISTS categories_owner_select ON public.categories;
CREATE POLICY categories_owner_select ON public.categories
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.stores s
    WHERE s.id = categories.store_id AND s.owner_id = (SELECT auth.uid())
  ));

DROP POLICY IF EXISTS "Dueño administra sus productos" ON public.products;
DROP POLICY IF EXISTS products_owner_select ON public.products;
CREATE POLICY products_owner_select ON public.products
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.stores s
    WHERE s.id = products.store_id AND s.owner_id = (SELECT auth.uid())
  ));

DROP POLICY IF EXISTS "Dueño consulta sus pedidos" ON public.orders;
DROP POLICY IF EXISTS orders_owner_select ON public.orders;
CREATE POLICY orders_owner_select ON public.orders
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.stores s
    WHERE s.id = orders.store_id AND s.owner_id = (SELECT auth.uid())
  ));

DROP POLICY IF EXISTS "Dueño consulta items de sus pedidos" ON public.order_items;
DROP POLICY IF EXISTS order_items_owner_select ON public.order_items;
CREATE POLICY order_items_owner_select ON public.order_items
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1
    FROM public.orders o
    JOIN public.stores s ON s.id = o.store_id
    WHERE o.id = order_items.order_id AND s.owner_id = (SELECT auth.uid())
  ));

DROP POLICY IF EXISTS pog_owner_all ON public.product_option_groups;
DROP POLICY IF EXISTS pog_owner_select ON public.product_option_groups;
CREATE POLICY pog_owner_select ON public.product_option_groups
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.stores s
    WHERE s.id = product_option_groups.store_id AND s.owner_id = (SELECT auth.uid())
  ));

DROP POLICY IF EXISTS poi_owner_all ON public.product_option_items;
DROP POLICY IF EXISTS poi_owner_select ON public.product_option_items;
CREATE POLICY poi_owner_select ON public.product_option_items
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1
    FROM public.product_option_groups g
    JOIN public.stores s ON s.id = g.store_id
    WHERE g.id = product_option_items.group_id AND s.owner_id = (SELECT auth.uid())
  ));

-- 2. create_order: todos los productos deben ser del local del pedido ------------------------

CREATE OR REPLACE FUNCTION public.create_order(p_order jsonb, p_items jsonb) RETURNS bigint
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_id bigint;
  v_store_id uuid := (p_order ->> 'store_id')::uuid;
  v_request_id uuid := (p_order ->> 'client_request_id')::uuid;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR p_items = '[]'::jsonb THEN
    RAISE EXCEPTION 'El pedido no tiene ítems';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items) AS i(product_id uuid)
    LEFT JOIN public.products p ON p.id = i.product_id AND p.store_id = v_store_id
    WHERE i.product_id IS NULL OR p.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Uno o más productos no pertenecen a este comercio';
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

-- 3. Validar CHECKs NOT VALID (falla y revierte todo si hay filas inválidas) ----------------

ALTER TABLE public.orders VALIDATE CONSTRAINT orders_amounts_check;
ALTER TABLE public.products VALIDATE CONSTRAINT products_price_check;
ALTER TABLE public.product_option_groups VALIDATE CONSTRAINT product_option_groups_max_check;
ALTER TABLE public.product_option_items VALIDATE CONSTRAINT product_option_items_price_check;
ALTER TABLE public.stores VALIDATE CONSTRAINT stores_amounts_check;

COMMIT;

-- Chequeo previo (correr antes; todas deben devolver 0):
-- SELECT count(*) FROM public.orders WHERE subtotal < 0 OR total < 0 OR delivery_fee < 0 OR cash_amount < 0;
-- SELECT count(*) FROM public.products WHERE base_price < 0;
-- SELECT count(*) FROM public.product_option_groups WHERE max_selectable < 1;
-- SELECT count(*) FROM public.product_option_items WHERE price < 0;
-- SELECT count(*) FROM public.stores WHERE delivery_cost < 0 OR min_order_amount < 0;

-- Verificación posterior:
-- SELECT tablename, policyname, cmd, roles FROM pg_policies WHERE schemaname = 'public' ORDER BY 1, 2;
