-- Migración: cierre de caja (opcional por local)
-- El local abre la caja con un monto inicial, anota ingresos/retiros y al cerrar cuenta el
-- efectivo. El monto esperado lo calcula la base y queda congelado en el cierre: cancelar o
-- borrar un pedido después no cambia los cierres anteriores.
-- Criterio de venta: el mismo de src/lib/finances.ts (no cancelado; mesas por paid_at, el resto
-- por created_at), sólo en efectivo.
-- Mismas reglas que el resto: escritura sólo service_role; el dueño sólo lee lo suyo.

BEGIN;

-- 1. Tablas ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.cash_sessions (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  opened_at timestamptz NOT NULL DEFAULT now(),
  opening_amount numeric(10,2) NOT NULL,
  closed_at timestamptz,
  -- Se completan todos juntos al cerrar
  cash_sales numeric(14,2),
  cash_orders integer,
  movements_in numeric(14,2),
  movements_out numeric(14,2),
  expected_amount numeric(14,2),
  counted_amount numeric(10,2),
  difference numeric(14,2) GENERATED ALWAYS AS (counted_amount - expected_amount) STORED,
  note text,
  CONSTRAINT cash_sessions_id_store_key UNIQUE (id, store_id),
  CONSTRAINT cash_sessions_opening_check CHECK (opening_amount >= 0),
  CONSTRAINT cash_sessions_counted_check CHECK (counted_amount >= 0),
  CONSTRAINT cash_sessions_note_check CHECK (char_length(note) <= 300),
  CONSTRAINT cash_sessions_closed_check CHECK (
    num_nonnulls(closed_at, cash_sales, cash_orders, movements_in, movements_out,
                 expected_amount, counted_amount) IN (0, 7)
    AND (closed_at IS NULL OR closed_at >= opened_at)
  )
);

-- Una sola caja abierta por local
CREATE UNIQUE INDEX IF NOT EXISTS cash_sessions_one_open_idx
  ON public.cash_sessions (store_id) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS cash_sessions_store_opened_idx
  ON public.cash_sessions (store_id, opened_at DESC);

CREATE TABLE IF NOT EXISTS public.cash_movements (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  session_id uuid NOT NULL,
  store_id uuid NOT NULL,
  kind text NOT NULL,
  amount numeric(10,2) NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cash_movements_session_store_fkey FOREIGN KEY (session_id, store_id)
    REFERENCES public.cash_sessions (id, store_id) ON DELETE CASCADE,
  CONSTRAINT cash_movements_kind_check CHECK (kind IN ('in', 'out')),
  CONSTRAINT cash_movements_amount_check CHECK (amount > 0),
  CONSTRAINT cash_movements_reason_check CHECK (char_length(btrim(reason)) BETWEEN 1 AND 100)
);

CREATE INDEX IF NOT EXISTS cash_movements_session_idx
  ON public.cash_movements (session_id, created_at DESC);

ALTER TABLE public.cash_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_movements ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.cash_sessions, public.cash_movements FROM anon, authenticated;
GRANT SELECT ON public.cash_sessions, public.cash_movements TO authenticated;
GRANT ALL ON public.cash_sessions, public.cash_movements TO service_role;

DROP POLICY IF EXISTS cash_sessions_owner_select ON public.cash_sessions;
CREATE POLICY cash_sessions_owner_select ON public.cash_sessions
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.stores s
    WHERE s.id = cash_sessions.store_id AND s.owner_id = (SELECT auth.uid())
  ));

DROP POLICY IF EXISTS cash_movements_owner_select ON public.cash_movements;
CREATE POLICY cash_movements_owner_select ON public.cash_movements
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.stores s
    WHERE s.id = cash_movements.store_id AND s.owner_id = (SELECT auth.uid())
  ));

-- 2. Totales de una caja (los usan el panel y el cierre, para que nunca difieran) -----------
-- SECURITY INVOKER: con la sesión del dueño se aplica RLS y no devuelve cajas ajenas.

CREATE OR REPLACE FUNCTION public.cash_session_summary(
  p_store_id uuid, p_session_id uuid, p_until timestamptz DEFAULT NULL
) RETURNS TABLE (
  cash_sales numeric, cash_orders integer, movements_in numeric, movements_out numeric
)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT sales.total, sales.orders, moves.total_in, moves.total_out
  FROM (
    SELECT s.id, s.store_id, s.opened_at,
           COALESCE(p_until, s.closed_at, 'infinity'::timestamptz) AS until_at
    FROM public.cash_sessions s
    WHERE s.id = p_session_id AND s.store_id = p_store_id
  ) box
  CROSS JOIN LATERAL (
    SELECT COALESCE(SUM(sold.total), 0) AS total, COUNT(*)::integer AS orders
    FROM (
      SELECT o.total
      FROM public.orders o
      WHERE o.store_id = box.store_id
        AND o.delivery_type = 'dine_in'
        AND o.paid_at >= box.opened_at AND o.paid_at < box.until_at
        AND o.payment_method = 'cash'
        AND o.status IS DISTINCT FROM 'cancelled'
      UNION ALL
      SELECT o.total
      FROM public.orders o
      WHERE o.store_id = box.store_id
        AND o.delivery_type <> 'dine_in'
        AND o.created_at >= box.opened_at AND o.created_at < box.until_at
        AND o.payment_method = 'cash'
        AND o.status IS DISTINCT FROM 'cancelled'
    ) sold
  ) sales
  CROSS JOIN LATERAL (
    SELECT COALESCE(SUM(m.amount) FILTER (WHERE m.kind = 'in'), 0) AS total_in,
           COALESCE(SUM(m.amount) FILTER (WHERE m.kind = 'out'), 0) AS total_out
    FROM public.cash_movements m
    WHERE m.session_id = box.id AND m.store_id = box.store_id
  ) moves
$$;

-- 3. Ingreso o retiro de efectivo -----------------------------------------------------------
-- Bloquea la caja: un movimiento no puede colarse mientras se está cerrando.

CREATE OR REPLACE FUNCTION public.add_cash_movement(
  p_store_id uuid, p_session_id uuid, p_kind text, p_amount numeric, p_reason text
) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_id uuid;
BEGIN
  PERFORM 1 FROM public.cash_sessions s
  WHERE s.id = p_session_id AND s.store_id = p_store_id AND s.closed_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La caja ya está cerrada. Recargá la página.';
  END IF;

  INSERT INTO public.cash_movements (session_id, store_id, kind, amount, reason)
  VALUES (p_session_id, p_store_id, p_kind, p_amount, btrim(p_reason))
  RETURNING id INTO v_id;
  RETURN v_id;
END
$$;

-- 4. Cierre: calcula lo esperado y lo congela junto con lo contado --------------------------

CREATE OR REPLACE FUNCTION public.close_cash_session(
  p_store_id uuid, p_session_id uuid, p_counted numeric, p_note text
) RETURNS public.cash_sessions
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_row public.cash_sessions;
  v_sum record;
  v_now timestamptz;
BEGIN
  SELECT * INTO v_row FROM public.cash_sessions s
  WHERE s.id = p_session_id AND s.store_id = p_store_id AND s.closed_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La caja ya está cerrada. Recargá la página.';
  END IF;

  v_now := clock_timestamp();
  SELECT * INTO STRICT v_sum
  FROM public.cash_session_summary(p_store_id, p_session_id, v_now);

  UPDATE public.cash_sessions s SET
    closed_at = v_now,
    cash_sales = v_sum.cash_sales,
    cash_orders = v_sum.cash_orders,
    movements_in = v_sum.movements_in,
    movements_out = v_sum.movements_out,
    expected_amount = v_row.opening_amount + v_sum.cash_sales
                      + v_sum.movements_in - v_sum.movements_out,
    counted_amount = p_counted,
    note = NULLIF(btrim(p_note), '')
  WHERE s.id = p_session_id AND s.store_id = p_store_id
  RETURNING * INTO v_row;
  RETURN v_row;
END
$$;

REVOKE ALL ON FUNCTION public.cash_session_summary(uuid, uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cash_session_summary(uuid, uuid, timestamptz)
  TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.add_cash_movement(uuid, uuid, text, numeric, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_cash_movement(uuid, uuid, text, numeric, text) TO service_role;

REVOKE ALL ON FUNCTION public.close_cash_session(uuid, uuid, numeric, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_cash_session(uuid, uuid, numeric, text) TO service_role;

COMMIT;

-- Verificación posterior (2 policies SELECT/authenticated y 3 funciones):
-- SELECT 'policy' AS tipo, policyname AS nombre, cmd || ' ' || roles::text AS detalle
--   FROM pg_policies WHERE tablename IN ('cash_sessions', 'cash_movements')
-- UNION ALL
-- SELECT 'función', proname, 'authenticated ejecuta: ' ||
--        has_function_privilege('authenticated', oid, 'EXECUTE')::text
--   FROM pg_proc WHERE pronamespace = 'public'::regnamespace
--    AND proname IN ('cash_session_summary', 'add_cash_movement', 'close_cash_session');
