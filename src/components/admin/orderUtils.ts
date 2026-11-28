import type { Json } from "@/types/supabase";
import type { OrderStatus } from "@/types/store";
import type { AdminOrder } from "@/types/orders";

export interface ParsedItemDetails {
  options: Array<{ name: string; price: number; group_name?: string }>;
  notes: string;
}

/**
 * `selected_options` se guarda como JSON { options: [{ id, name, price, group_id, group_name }], notes }.
 * Tolera filas viejas o vacías.
 */
export function parseItemDetails(raw: Json): ParsedItemDetails {
  const value = (raw ?? {}) as {
    options?: Array<{ name?: string; price?: number; group_name?: string }>;
    notes?: string;
  };
  const options = Array.isArray(value.options)
    ? value.options
        .filter((o): o is { name: string; price?: number; group_name?: string } => Boolean(o?.name))
        .map((o) => ({ name: o.name, price: Number(o.price ?? 0), group_name: o.group_name }))
    : [];
  return {
    options,
    notes: typeof value.notes === "string" ? value.notes.trim() : "",
  };
}

/** Estado "visible" en el panel. */
export type PanelStatus = OrderStatus | "cancelled";

/**
 * Normaliza el estado guardado: `null` y `confirmed` (pedidos históricos) se tratan como
 * pendientes; `cancelled` queda aparte (sólo en "Todos", sin acciones de avance).
 */
export function panelStatus(status: string | null): PanelStatus {
  switch (status) {
    case "preparing":
    case "ready":
    case "delivered":
    case "cancelled":
      return status;
    default:
      return "pending";
  }
}

/** Siguiente estado del flujo de cocina, o null si no hay avance posible. */
export function nextStatus(status: PanelStatus): OrderStatus | null {
  switch (status) {
    case "pending":
      return "preparing";
    case "preparing":
      return "ready";
    case "ready":
      return "delivered";
    default:
      return null;
  }
}

export const ADVANCE_LABELS: Partial<Record<PanelStatus, string>> = {
  pending: "Pasar a cocina",
  preparing: "Marcar listo",
  ready: "Entregar",
};

/** Dígitos del teléfono (para decidir si se muestra el link de WhatsApp). */
export function phoneDigits(phone: string | null | undefined): number {
  return (phone ?? "").replace(/\D/g, "").length;
}

// ─── Mesas ────────────────────────────────────────────────────────────────────

/**
 * Mesa abierta = pedido de mesa sin cobrar y no cancelado.
 * "Servido" no es "cobrado": el estado de cocina (`delivered`) no cierra la mesa, sólo `paid_at`.
 */
export function isOpenTableOrder(order: AdminOrder): boolean {
  return (
    order.delivery_type === "dine_in" &&
    !order.paid_at &&
    order.status !== "cancelled" &&
    Boolean(order.table_number)
  );
}

export interface OpenTable {
  tableNumber: string;
  /** Comandas de la mesa, más viejas primero. */
  orders: AdminOrder[];
  /** `created_at` de la primera comanda. */
  openedAt: string | null;
  /** Suma de los `total` de las comandas (referencia: el servidor es la fuente de verdad). */
  total: number;
}

function createdAtMs(order: AdminOrder): number {
  return order.created_at ? new Date(order.created_at).getTime() : 0;
}

/** Agrupa las mesas abiertas por `table_number`, ordenadas por hora de apertura. */
export function groupOpenTables(orders: AdminOrder[]): OpenTable[] {
  const map = new Map<string, AdminOrder[]>();
  for (const order of orders) {
    if (!isOpenTableOrder(order)) continue;
    const key = order.table_number as string;
    const list = map.get(key);
    if (list) list.push(order);
    else map.set(key, [order]);
  }

  return Array.from(map, ([tableNumber, list]) => {
    const sorted = [...list].sort((a, b) => createdAtMs(a) - createdAtMs(b));
    return {
      tableNumber,
      orders: sorted,
      openedAt: sorted[0]?.created_at ?? null,
      total: sorted.reduce((sum, o) => sum + Number(o.total ?? 0), 0),
    };
  }).sort((a, b) => createdAtMs(a.orders[0]) - createdAtMs(b.orders[0]));
}

export interface MergedTableItem {
  key: string;
  product_name: string;
  quantity: number;
  subtotal: number;
  /** Nombres de las opciones, ordenados. */
  options: string[];
  notes: string;
}

/**
 * Unifica los ítems de varias comandas: líneas idénticas (mismo producto, mismas opciones
 * y misma aclaración) se suman en cantidad y subtotal. Respeta el orden de aparición.
 */
export function mergeTableItems(orders: AdminOrder[]): MergedTableItem[] {
  const map = new Map<string, MergedTableItem>();
  for (const order of orders) {
    for (const item of order.order_items) {
      const { options, notes } = parseItemDetails(item.selected_options);
      const optionNames = options.map((o) => o.name).sort((a, b) => a.localeCompare(b, "es"));
      // La clave incluye el grupo: "Grande" en Tamaño ≠ "Grande" en Bebida
      const optionKeys = options
        .map((o) => `${o.group_name ?? ""}:${o.name}`)
        .sort((a, b) => a.localeCompare(b, "es"));
      const key = `${item.product_name}|${optionKeys.join("·")}|${notes}`;
      const existing = map.get(key);
      if (existing) {
        existing.quantity += item.quantity;
        existing.subtotal += Number(item.subtotal ?? 0);
      } else {
        map.set(key, {
          key,
          product_name: item.product_name,
          quantity: item.quantity,
          subtotal: Number(item.subtotal ?? 0),
          options: optionNames,
          notes,
        });
      }
    }
  }
  return Array.from(map.values());
}
