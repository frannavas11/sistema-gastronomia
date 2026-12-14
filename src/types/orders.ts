import type { Json } from "./supabase";

/** Ítem de un pedido tal como lo muestra el panel (/admin/orders). */
export interface AdminOrderItem {
  id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
  /** JSON { options: [{ id, name, price, group_id, group_name }], notes }. */
  selected_options: Json;
}

/** Pedido tal como lo lista el panel y lo devuelve `createManualOrder`. */
export interface AdminOrder {
  id: number;
  created_at: string | null;
  status: string | null;
  origin: string;
  customer_name: string;
  customer_phone: string;
  delivery_type: string;
  delivery_address: string | null;
  /** Nombre de la zona de envío al momento del pedido (null = costo único o sin envío). */
  delivery_zone: string | null;
  delivery_fee: number | null;
  payment_method: string;
  cash_amount: number | null;
  notes: string | null;
  subtotal: number;
  total: number;
  /** Número de mesa (sólo delivery_type = 'dine_in'). */
  table_number: string | null;
  /** Momento del cobro. null = todavía no se cobró (mesa abierta). */
  paid_at: string | null;
  order_items: AdminOrderItem[];
}

/** Columnas del select de pedidos del panel (mismo shape que AdminOrder). */
export const ADMIN_ORDER_SELECT = `id, created_at, status, origin, customer_name, customer_phone,
  delivery_type, delivery_address, delivery_zone, delivery_fee, payment_method, cash_amount, notes, subtotal, total,
  table_number, paid_at,
  order_items (id, product_name, quantity, unit_price, subtotal, selected_options)`;
