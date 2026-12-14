-- Migración: suscripción de los locales con Mercado Pago (débito automático mensual)
-- store_subscriptions: cada autorización de débito que inició un dueño (se guarda ANTES de
--   llamar a Mercado Pago; su id viaja como external_reference).
-- subscription_payments: cada cobro aprobado. La clave primaria es el id del cobro en Mercado
--   Pago: un aviso repetido no puede sumar dos meses.
-- La renovación manual de /superadmin sigue igual. Escritura sólo service_role.

BEGIN;

-- 1. Tablas ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.store_subscriptions (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  -- RESTRICT: borrar un local con historial de cobros tiene que ser una decisión consciente
  -- (y antes hay que cancelar el débito en Mercado Pago)
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  mp_preapproval_id text UNIQUE,
  plan text NOT NULL,
  amount numeric(10,2) NOT NULL,
  payer_email text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  init_point text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT store_subscriptions_plan_check CHECK (plan IN ('standard', 'pro')),
  CONSTRAINT store_subscriptions_amount_check CHECK (amount > 0),
  CONSTRAINT store_subscriptions_status_check
    CHECK (status IN ('pending', 'authorized', 'paused', 'cancelled')),
  CONSTRAINT store_subscriptions_email_check CHECK (char_length(payer_email) BETWEEN 5 AND 254)
);

-- Una sola autorización en curso por local (dos clics seguidos no crean dos débitos)
CREATE UNIQUE INDEX IF NOT EXISTS store_subscriptions_one_pending_idx
  ON public.store_subscriptions (store_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS store_subscriptions_store_idx
  ON public.store_subscriptions (store_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.subscription_payments (
  mp_invoice_id text PRIMARY KEY,
  subscription_id uuid NOT NULL REFERENCES public.store_subscriptions(id) ON DELETE RESTRICT,
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  mp_payment_id text,
  amount numeric(10,2) NOT NULL,
  paid_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subscription_payments_amount_check CHECK (amount > 0)
);

CREATE INDEX IF NOT EXISTS subscription_payments_store_idx
  ON public.subscription_payments (store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS subscription_payments_subscription_idx
  ON public.subscription_payments (subscription_id);

ALTER TABLE public.store_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.store_subscriptions, public.subscription_payments FROM anon, authenticated;
GRANT SELECT ON public.store_subscriptions, public.subscription_payments TO authenticated;
GRANT ALL ON public.store_subscriptions, public.subscription_payments TO service_role;

DROP POLICY IF EXISTS store_subscriptions_owner_select ON public.store_subscriptions;
CREATE POLICY store_subscriptions_owner_select ON public.store_subscriptions
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.stores s
    WHERE s.id = store_subscriptions.store_id AND s.owner_id = (SELECT auth.uid())
  ));

DROP POLICY IF EXISTS subscription_payments_owner_select ON public.subscription_payments;
CREATE POLICY subscription_payments_owner_select ON public.subscription_payments
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.stores s
    WHERE s.id = subscription_payments.store_id AND s.owner_id = (SELECT auth.uid())
  ));

-- 2. Acreditar un cobro aprobado ------------------------------------------------------------
-- Registro del cobro y extensión del vencimiento en una sola transacción. Devuelve false si el
-- cobro ya estaba acreditado. No reactiva un local suspendido a mano ni le pone fecha a uno
-- sin vencimiento.

CREATE OR REPLACE FUNCTION public.apply_subscription_payment(
  p_subscription_id uuid, p_invoice_id text, p_payment_id text, p_amount numeric
) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_sub public.store_subscriptions;
  v_paid_until timestamptz;
BEGIN
  SELECT * INTO v_sub FROM public.store_subscriptions s WHERE s.id = p_subscription_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La suscripción no existe';
  END IF;

  -- Serializa los cobros del mismo local: dos avisos simultáneos no pisan la fecha
  SELECT s.paid_until INTO v_paid_until FROM public.stores s
  WHERE s.id = v_sub.store_id FOR UPDATE;

  IF v_paid_until IS NOT NULL THEN
    v_paid_until := GREATEST(now(), v_paid_until) + interval '1 month';
  END IF;

  INSERT INTO public.subscription_payments (
    mp_invoice_id, subscription_id, store_id, mp_payment_id, amount, paid_until
  ) VALUES (
    p_invoice_id, v_sub.id, v_sub.store_id, p_payment_id, p_amount, v_paid_until
  ) ON CONFLICT (mp_invoice_id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.stores s SET paid_until = v_paid_until, plan = v_sub.plan
  WHERE s.id = v_sub.store_id;
  RETURN true;
END
$$;

REVOKE ALL ON FUNCTION public.apply_subscription_payment(uuid, text, text, numeric)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_subscription_payment(uuid, text, text, numeric)
  TO service_role;

COMMIT;

-- Verificación posterior (3 filas: 2 policies y 1 función que authenticated NO ejecuta):
-- SELECT 'policy' AS tipo, policyname AS nombre, cmd || ' ' || roles::text AS detalle
--   FROM pg_policies WHERE tablename IN ('store_subscriptions', 'subscription_payments')
-- UNION ALL
-- SELECT 'función', proname, 'authenticated ejecuta: ' ||
--        has_function_privilege('authenticated', oid, 'EXECUTE')::text
--   FROM pg_proc WHERE pronamespace = 'public'::regnamespace
--    AND proname = 'apply_subscription_payment';
