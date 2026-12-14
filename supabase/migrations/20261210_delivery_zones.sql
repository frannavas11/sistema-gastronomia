-- Migración: zonas de envío por barrio (opcional por local)
-- Sin zonas cargadas, el local sigue usando stores.delivery_cost (costo único) como hasta ahora.
-- Con zonas, el envío lo elige el cliente de la lista y el servidor toma el costo de la zona.
-- orders.delivery_zone guarda una copia del nombre: borrar o renombrar una zona no cambia
-- los pedidos ya registrados.
-- Mismas reglas que el resto: escritura sólo service_role; el dueño sólo lee lo suyo.

BEGIN;

-- 1. Tabla de zonas ----------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.delivery_zones (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  name text NOT NULL,
  fee numeric(10,2) NOT NULL DEFAULT 0,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_zones_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  CONSTRAINT delivery_zones_fee_check CHECK (fee >= 0 AND fee <= 99999999.99),
  CONSTRAINT delivery_zones_store_name_key UNIQUE (store_id, name)
);

CREATE INDEX IF NOT EXISTS delivery_zones_store_idx
  ON public.delivery_zones (store_id, display_order);

ALTER TABLE public.delivery_zones ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.delivery_zones FROM anon, authenticated;
GRANT SELECT ON public.delivery_zones TO authenticated;
GRANT ALL ON public.delivery_zones TO service_role;

DROP POLICY IF EXISTS delivery_zones_owner_select ON public.delivery_zones;
CREATE POLICY delivery_zones_owner_select ON public.delivery_zones
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.stores s
    WHERE s.id = delivery_zones.store_id AND s.owner_id = (SELECT auth.uid())
  ));

-- 2. Zona en el pedido (copia del nombre) -------------------------------------------------

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS delivery_zone text;
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_delivery_zone_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_delivery_zone_check
  CHECK (delivery_zone IS NULL OR char_length(delivery_zone) <= 60);

-- 3. create_order guarda la zona (resto igual a 20261208_rls_hardening) -------------------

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
    delivery_address, delivery_zone, delivery_fee, payment_method, cash_amount, table_number,
    notes, status, subtotal, total
  ) VALUES (
    v_store_id,
    v_request_id,
    COALESCE(p_order ->> 'origin', 'web'),
    p_order ->> 'customer_name',
    p_order ->> 'customer_phone',
    p_order ->> 'delivery_type',
    p_order ->> 'delivery_address',
    p_order ->> 'delivery_zone',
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

COMMIT;

-- Verificación posterior:
-- SELECT policyname, cmd, roles FROM pg_policies WHERE tablename = 'delivery_zones';
-- SELECT column_name FROM information_schema.columns
--   WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'delivery_zone';
