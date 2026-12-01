-- GENERADO por "npm run db:dump". No editar a mano.
-- Esquema public, sin datos. Restaurar en un proyecto NUEVO y vacío; después ejecutar
-- supabase/post-restore.sql. Para bases existentes usar supabase/migrations/.

BEGIN;

-- Anula los permisos automáticos durante la restauración; los reales se aplican más abajo.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role;

--
-- PostgreSQL database dump
--

-- Dumped from database version 17.11
-- Dumped by pg_dump version 17.12

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

--
-- Name: create_order(jsonb, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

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

--
-- Name: rls_auto_enable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE OR REPLACE FUNCTION public.rls_auto_enable() RETURNS event_trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$$;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.categories (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    store_id uuid NOT NULL,
    name text NOT NULL,
    display_order integer DEFAULT 0,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now()
);

--
-- Name: order_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_items (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    order_id bigint NOT NULL,
    product_id uuid,
    product_name text NOT NULL,
    unit_price numeric(10,2) NOT NULL,
    quantity integer NOT NULL,
    selected_options jsonb DEFAULT '[]'::jsonb,
    subtotal numeric(10,2) NOT NULL,
    CONSTRAINT order_items_quantity_check CHECK ((quantity > 0))
);

--
-- Name: orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orders (
    id bigint NOT NULL,
    store_id uuid NOT NULL,
    customer_name text NOT NULL,
    customer_phone text NOT NULL,
    delivery_type text NOT NULL,
    delivery_address text,
    payment_method text NOT NULL,
    notes text,
    subtotal numeric(10,2) NOT NULL,
    delivery_fee numeric(10,2) DEFAULT 0.00,
    total numeric(10,2) NOT NULL,
    status text DEFAULT 'pending'::text,
    created_at timestamp with time zone DEFAULT now(),
    origin text DEFAULT 'web'::text NOT NULL,
    cash_amount numeric,
    table_number text,
    paid_at timestamp with time zone,
    client_request_id uuid,
    CONSTRAINT orders_delivery_type_check CHECK ((delivery_type = ANY (ARRAY['delivery'::text, 'take_away'::text, 'dine_in'::text]))),
    CONSTRAINT orders_dine_in_table_check CHECK (((delivery_type <> 'dine_in'::text) OR ((table_number IS NOT NULL) AND ((char_length(table_number) >= 1) AND (char_length(table_number) <= 20))))),
    CONSTRAINT orders_origin_check CHECK ((origin = ANY (ARRAY['web'::text, 'counter'::text, 'phone'::text]))),
    CONSTRAINT orders_payment_method_check CHECK ((payment_method = ANY (ARRAY['cash'::text, 'transfer'::text, 'mercadopago'::text, 'card'::text]))),
    CONSTRAINT orders_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'preparing'::text, 'ready'::text, 'delivered'::text, 'cancelled'::text])))
);

--
-- Name: orders_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.orders ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.orders_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

--
-- Name: product_option_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_option_groups (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    store_id uuid NOT NULL,
    product_id uuid NOT NULL,
    name text NOT NULL,
    is_required boolean DEFAULT false,
    max_selectable integer DEFAULT 1,
    created_at timestamp with time zone DEFAULT now()
);

--
-- Name: product_option_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_option_items (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    group_id uuid NOT NULL,
    name text NOT NULL,
    price numeric(10,2) DEFAULT 0.00,
    is_available boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now()
);

--
-- Name: products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.products (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    store_id uuid NOT NULL,
    category_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    base_price numeric(10,2) NOT NULL,
    image_url text,
    is_available boolean DEFAULT true,
    is_active boolean DEFAULT true,
    display_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now()
);

--
-- Name: stores; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stores (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    owner_id uuid NOT NULL,
    slug text NOT NULL,
    name text NOT NULL,
    phone_whatsapp text NOT NULL,
    is_open boolean DEFAULT true,
    delivery_cost numeric(10,2) DEFAULT 0.00,
    min_order_amount numeric(10,2) DEFAULT 0.00,
    theme_colors jsonb DEFAULT '{"accent": "#FB7185", "primary": "#E11D48"}'::jsonb,
    logo_url text,
    banner_url text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    payment_alias text,
    estimated_time text DEFAULT '30-45 min'::text,
    is_active boolean DEFAULT true NOT NULL,
    paid_until timestamp with time zone,
    plan text DEFAULT 'standard'::text NOT NULL,
    CONSTRAINT stores_plan_check CHECK ((plan = ANY (ARRAY['trial'::text, 'standard'::text, 'pro'::text])))
);

--
-- Name: categories categories_id_store_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_id_store_key UNIQUE (id, store_id);

--
-- Name: categories categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (id);

--
-- Name: order_items order_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (id);

--
-- Name: orders orders_amounts_check; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.orders
    ADD CONSTRAINT orders_amounts_check CHECK (((subtotal >= (0)::numeric) AND (total >= (0)::numeric) AND (delivery_fee >= (0)::numeric) AND ((cash_amount IS NULL) OR (cash_amount >= (0)::numeric)))) NOT VALID;

--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);

--
-- Name: product_option_groups product_option_groups_max_check; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.product_option_groups
    ADD CONSTRAINT product_option_groups_max_check CHECK ((max_selectable >= 1)) NOT VALID;

--
-- Name: product_option_groups product_option_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_option_groups
    ADD CONSTRAINT product_option_groups_pkey PRIMARY KEY (id);

--
-- Name: product_option_items product_option_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_option_items
    ADD CONSTRAINT product_option_items_pkey PRIMARY KEY (id);

--
-- Name: product_option_items product_option_items_price_check; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.product_option_items
    ADD CONSTRAINT product_option_items_price_check CHECK ((price >= (0)::numeric)) NOT VALID;

--
-- Name: products products_id_store_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_id_store_key UNIQUE (id, store_id);

--
-- Name: products products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (id);

--
-- Name: products products_price_check; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.products
    ADD CONSTRAINT products_price_check CHECK ((base_price >= (0)::numeric)) NOT VALID;

--
-- Name: stores stores_amounts_check; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.stores
    ADD CONSTRAINT stores_amounts_check CHECK (((delivery_cost >= (0)::numeric) AND (min_order_amount >= (0)::numeric))) NOT VALID;

--
-- Name: stores stores_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stores
    ADD CONSTRAINT stores_pkey PRIMARY KEY (id);

--
-- Name: stores stores_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stores
    ADD CONSTRAINT stores_slug_key UNIQUE (slug);

--
-- Name: idx_categories_store; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_categories_store ON public.categories USING btree (store_id);

--
-- Name: idx_option_groups_product; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_option_groups_product ON public.product_option_groups USING btree (product_id);

--
-- Name: idx_option_items_group; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_option_items_group ON public.product_option_items USING btree (group_id);

--
-- Name: idx_order_items_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_order_items_order ON public.order_items USING btree (order_id);

--
-- Name: idx_products_store_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_store_category ON public.products USING btree (store_id, category_id);

--
-- Name: idx_stores_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_stores_owner ON public.stores USING btree (owner_id);

--
-- Name: order_items_product_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_items_product_idx ON public.order_items USING btree (product_id);

--
-- Name: orders_store_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orders_store_created_idx ON public.orders USING btree (store_id, created_at DESC);

--
-- Name: orders_store_paid_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orders_store_paid_idx ON public.orders USING btree (store_id, paid_at) WHERE (paid_at IS NOT NULL);

--
-- Name: orders_store_request_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX orders_store_request_key ON public.orders USING btree (store_id, client_request_id) WHERE (client_request_id IS NOT NULL);

--
-- Name: orders_store_table_open_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orders_store_table_open_idx ON public.orders USING btree (store_id, table_number) WHERE ((table_number IS NOT NULL) AND (paid_at IS NULL));

--
-- Name: product_option_groups_store_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX product_option_groups_store_idx ON public.product_option_groups USING btree (store_id);

--
-- Name: categories categories_store_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_store_id_fkey FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE CASCADE;

--
-- Name: order_items order_items_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;

--
-- Name: order_items order_items_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE SET NULL;

--
-- Name: orders orders_store_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_store_id_fkey FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE CASCADE;

--
-- Name: product_option_groups product_option_groups_product_store_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_option_groups
    ADD CONSTRAINT product_option_groups_product_store_fkey FOREIGN KEY (product_id, store_id) REFERENCES public.products(id, store_id) ON DELETE CASCADE;

--
-- Name: product_option_groups product_option_groups_store_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_option_groups
    ADD CONSTRAINT product_option_groups_store_id_fkey FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE CASCADE;

--
-- Name: product_option_items product_option_items_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_option_items
    ADD CONSTRAINT product_option_items_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.product_option_groups(id) ON DELETE CASCADE;

--
-- Name: products products_category_store_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_category_store_fkey FOREIGN KEY (category_id, store_id) REFERENCES public.categories(id, store_id) ON DELETE RESTRICT;

--
-- Name: products products_store_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_store_id_fkey FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE CASCADE;

--
-- Name: stores stores_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stores
    ADD CONSTRAINT stores_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE RESTRICT;

--
-- Name: categories Dueño administra sus categorías; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Dueño administra sus categorías" ON public.categories USING ((EXISTS ( SELECT 1
   FROM public.stores
  WHERE ((stores.id = categories.store_id) AND (stores.owner_id = auth.uid())))));

--
-- Name: products Dueño administra sus productos; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Dueño administra sus productos" ON public.products USING ((EXISTS ( SELECT 1
   FROM public.stores
  WHERE ((stores.id = products.store_id) AND (stores.owner_id = auth.uid())))));

--
-- Name: order_items Dueño consulta items de sus pedidos; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Dueño consulta items de sus pedidos" ON public.order_items FOR SELECT USING ((EXISTS ( SELECT 1
   FROM (public.orders o
     JOIN public.stores s ON ((s.id = o.store_id)))
  WHERE ((o.id = order_items.order_id) AND (s.owner_id = auth.uid())))));

--
-- Name: orders Dueño consulta sus pedidos; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Dueño consulta sus pedidos" ON public.orders FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.stores
  WHERE ((stores.id = orders.store_id) AND (stores.owner_id = auth.uid())))));

--
-- Name: categories; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

--
-- Name: order_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

--
-- Name: orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

--
-- Name: product_option_groups pog_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pog_owner_all ON public.product_option_groups TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.stores
  WHERE ((stores.id = product_option_groups.store_id) AND (stores.owner_id = auth.uid()))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.stores
  WHERE ((stores.id = product_option_groups.store_id) AND (stores.owner_id = auth.uid())))));

--
-- Name: product_option_items poi_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY poi_owner_all ON public.product_option_items TO authenticated USING ((EXISTS ( SELECT 1
   FROM (public.product_option_groups pog
     JOIN public.stores s ON ((s.id = pog.store_id)))
  WHERE ((pog.id = product_option_items.group_id) AND (s.owner_id = auth.uid()))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM (public.product_option_groups pog
     JOIN public.stores s ON ((s.id = pog.store_id)))
  WHERE ((pog.id = product_option_items.group_id) AND (s.owner_id = auth.uid())))));

--
-- Name: product_option_groups; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.product_option_groups ENABLE ROW LEVEL SECURITY;

--
-- Name: product_option_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.product_option_items ENABLE ROW LEVEL SECURITY;

--
-- Name: products; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

--
-- Name: stores; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;

--
-- Name: stores stores_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY stores_owner_select ON public.stores FOR SELECT TO authenticated USING ((owner_id = ( SELECT auth.uid() AS uid)));

--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;

--
-- Name: FUNCTION create_order(p_order jsonb, p_items jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.create_order(p_order jsonb, p_items jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_order(p_order jsonb, p_items jsonb) TO service_role;

--
-- Name: FUNCTION rls_auto_enable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.rls_auto_enable() TO service_role;

--
-- Name: TABLE categories; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.categories TO service_role;
GRANT SELECT ON TABLE public.categories TO authenticated;

--
-- Name: TABLE order_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.order_items TO service_role;
GRANT SELECT ON TABLE public.order_items TO authenticated;

--
-- Name: TABLE orders; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.orders TO service_role;
GRANT SELECT ON TABLE public.orders TO authenticated;

--
-- Name: SEQUENCE orders_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.orders_id_seq TO service_role;

--
-- Name: TABLE product_option_groups; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.product_option_groups TO service_role;
GRANT SELECT ON TABLE public.product_option_groups TO authenticated;

--
-- Name: TABLE product_option_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.product_option_items TO service_role;
GRANT SELECT ON TABLE public.product_option_items TO authenticated;

--
-- Name: TABLE products; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.products TO service_role;
GRANT SELECT ON TABLE public.products TO authenticated;

--
-- Name: TABLE stores; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.stores TO service_role;
GRANT SELECT ON TABLE public.stores TO authenticated;

--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;

--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--

--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;

--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--

--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;

--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--

--
-- PostgreSQL database dump complete
--

COMMIT;
