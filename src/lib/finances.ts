import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/supabase";
import {
  DELIVERY_LABELS,
  ORIGIN_LABELS,
  PAYMENT_LABELS,
  STATUS_LABELS,
  STORE_TIME_ZONE,
  dayKeyAR,
  type PeriodRange,
} from "@/lib/format";

/**
 * Finanzas del local. Criterio de venta: pedido no cancelado y, si es de mesa, ya cobrado.
 * Fecha de venta: `paid_at` en mesas, `created_at` en el resto.
 */
export interface SaleItem {
  product_id: string | null;
  product_name: string;
  quantity: number;
  subtotal: number;
}

export interface Sale {
  id: number;
  /** Fecha de venta (ISO): cobro en mesas, alta en el resto. */
  soldAt: string;
  status: string | null;
  origin: string;
  customer_name: string;
  delivery_type: string;
  /** Copia del nombre de la zona; null si el pedido no tiene. */
  delivery_zone: string | null;
  table_number: string | null;
  payment_method: string;
  subtotal: number;
  delivery_fee: number;
  total: number;
  items: SaleItem[];
}

export interface SalesSummary {
  total: number;
  count: number;
  averageTicket: number;
  /** Suma de `subtotal` (sin envíos). */
  netProducts: number;
  deliveryFees: number;
  /** Un elemento por día del período, incluidos los días en 0. */
  byDay: { day: string; total: number; count: number }[];
  /** `percent` sobre el monto total. */
  byPayment: { method: string; label: string; total: number; count: number; percent: number }[];
  /** `percent` sobre la cantidad de ventas. */
  byDelivery: { type: string; label: string; total: number; count: number; percent: number }[];
  topProducts: { name: string; units: number; total: number }[];
}

type Client = SupabaseClient<Database>;

const PAGE_SIZE = 1000;
const TOP_PRODUCTS = 5;

/** `status` es nullable: un `.neq` solo descartaría los NULL. Para usar con `.or()`. */
export const NOT_CANCELLED_FILTER = "status.is.null,status.neq.cancelled";

const SALE_SELECT = `id, created_at, paid_at, status, origin, customer_name, delivery_type, delivery_zone, table_number,
  payment_method, subtotal, delivery_fee, total,
  order_items (product_id, product_name, quantity, subtotal)`;

/**
 * Recorre todas las páginas con cursor por id. Sólo corta con una página vacía: PostgREST
 * puede topear (max_rows) por debajo del límite pedido y una página "corta" no es la última.
 */
async function fetchAllById<T extends { id: number }>(
  fetchPage: (
    afterId: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  let afterId = 0;
  for (;;) {
    const { data, error } = await fetchPage(afterId);
    if (error) throw new Error(`Error al consultar las ventas: ${error.message}`);
    if (!data || data.length === 0) return rows;
    for (const row of data) rows.push(row);
    afterId = data[data.length - 1].id;
  }
}

/** Ventas del período (más viejas primero). Lanza si falla una consulta. */
export async function fetchSales(
  supabase: Client,
  storeId: string,
  range: Pick<PeriodRange, "startIso" | "endIso">,
): Promise<Sale[]> {
  const page = (afterId: number) =>
    supabase
      .from("orders")
      .select(SALE_SELECT)
      .eq("store_id", storeId)
      .or(NOT_CANCELLED_FILTER)
      .gt("id", afterId);

  const [tables, others] = await Promise.all([
    fetchAllById((afterId) =>
      page(afterId)
        .eq("delivery_type", "dine_in")
        .gte("paid_at", range.startIso)
        .lt("paid_at", range.endIso)
        .order("id", { ascending: true })
        .limit(PAGE_SIZE),
    ),
    fetchAllById((afterId) =>
      page(afterId)
        .neq("delivery_type", "dine_in")
        .gte("created_at", range.startIso)
        .lt("created_at", range.endIso)
        .order("id", { ascending: true })
        .limit(PAGE_SIZE),
    ),
  ]);

  return [...tables, ...others]
    .map((row) => ({
      id: row.id,
      soldAt: (row.delivery_type === "dine_in" ? row.paid_at : row.created_at) ?? "",
      status: row.status,
      origin: row.origin,
      customer_name: row.customer_name,
      delivery_type: row.delivery_type,
      delivery_zone: row.delivery_zone,
      table_number: row.table_number,
      payment_method: row.payment_method,
      subtotal: Number(row.subtotal),
      delivery_fee: Number(row.delivery_fee ?? 0),
      total: Number(row.total),
      items: row.order_items.map((item) => ({
        product_id: item.product_id,
        product_name: item.product_name,
        quantity: Number(item.quantity),
        subtotal: Number(item.subtotal),
      })),
    }))
    .sort((a, b) => Date.parse(a.soldAt) - Date.parse(b.soldAt) || a.id - b.id);
}

/** Comandas de mesa sin cobrar (de cualquier fecha): van fuera de los totales. */
export async function fetchOpenTables(
  supabase: Client,
  storeId: string,
): Promise<{ count: number; total: number }> {
  const rows = await fetchAllById((afterId) =>
    supabase
      .from("orders")
      .select("id, total")
      .eq("store_id", storeId)
      .eq("delivery_type", "dine_in")
      .is("paid_at", null)
      .or(NOT_CANCELLED_FILTER)
      .gt("id", afterId)
      .order("id", { ascending: true })
      .limit(PAGE_SIZE),
  );
  return {
    count: rows.length,
    total: round(
      rows.reduce((sum, row) => sum + Number(row.total), 0),
      2,
    ),
  };
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function percentOf(part: number, whole: number): number {
  return whole > 0 ? round((part / whole) * 100, 1) : 0;
}

function sumOf(sales: Sale[], field: "total" | "subtotal" | "delivery_fee"): number {
  return round(
    sales.reduce((sum, sale) => sum + sale[field], 0),
    2,
  );
}

/** Agrupa las ventas por una clave, sumando montos y cantidad. */
function groupSales(sales: Sale[], keyOf: (sale: Sale) => string) {
  const groups = new Map<string, { total: number; count: number }>();
  for (const sale of sales) {
    const key = keyOf(sale);
    const group = groups.get(key) ?? { total: 0, count: 0 };
    group.total += sale.total;
    group.count += 1;
    groups.set(key, group);
  }
  return Array.from(groups, ([key, group]) => ({
    key,
    total: round(group.total, 2),
    count: group.count,
  }));
}

export interface RankedProduct {
  /** null: el producto ya no está en la carta. */
  productId: string | null;
  name: string;
  units: number;
  total: number;
}

/** Productos vendidos, del que salió más al que salió menos. */
export function rankProducts(sales: Sale[]): RankedProduct[] {
  // Al borrar un producto, order_items.product_id queda en NULL: ahí se agrupa por nombre
  const products = new Map<string, RankedProduct>();
  for (const sale of sales) {
    for (const item of sale.items) {
      const key = item.product_id ?? `name:${item.product_name.trim().toLowerCase()}`;
      const product = products.get(key) ?? { productId: item.product_id, name: "", units: 0, total: 0 };
      product.name = item.product_name; // ventas en orden cronológico: queda el último nombre
      product.units += item.quantity;
      product.total += item.subtotal;
      products.set(key, product);
    }
  }
  return Array.from(products.values())
    .sort((a, b) => b.units - a.units || b.total - a.total || a.name.localeCompare(b.name, "es"))
    .map((product) => ({ ...product, total: round(product.total, 2) }));
}

/** Resumen puro de las ventas ya filtradas por `fetchSales`. */
export function summarizeSales(sales: Sale[], range: Pick<PeriodRange, "dayKeys">): SalesSummary {
  const total = sumOf(sales, "total");
  const count = sales.length;

  const days = new Map(groupSales(sales, (sale) => dayKeyAR(sale.soldAt)).map((d) => [d.key, d]));

  return {
    total,
    count,
    averageTicket: count > 0 ? round(total / count, 2) : 0,
    netProducts: sumOf(sales, "subtotal"),
    deliveryFees: sumOf(sales, "delivery_fee"),
    byDay: range.dayKeys.map((day) => ({
      day,
      total: days.get(day)?.total ?? 0,
      count: days.get(day)?.count ?? 0,
    })),
    byPayment: groupSales(sales, (sale) => sale.payment_method)
      .map(({ key, ...group }) => ({
        method: key,
        label: PAYMENT_LABELS[key] ?? key,
        ...group,
        percent: percentOf(group.total, total),
      }))
      .sort((a, b) => b.total - a.total),
    byDelivery: groupSales(sales, (sale) => sale.delivery_type)
      .map(({ key, ...group }) => ({
        type: key,
        label: DELIVERY_LABELS[key] ?? key,
        ...group,
        percent: percentOf(group.count, count),
      }))
      .sort((a, b) => b.count - a.count),
    topProducts: rankProducts(sales).slice(0, TOP_PRODUCTS),
  };
}

// ─── CSV ──────────────────────────────────────────────────────────────────────

const CSV_HEADER = [
  "Fecha",
  "Hora",
  "N.º",
  "Cliente",
  "Modalidad",
  "Mesa",
  "Origen",
  "Pago",
  "Estado",
  "Productos",
  "Subtotal",
  "Envío",
  "Total",
];

const csvTimeFormatter = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: STORE_TIME_ZONE,
});

/**
 * Celda de texto: siempre entre comillas (dobladas si aparecen adentro). El nombre del cliente
 * lo escribe un anónimo: si la celda podría interpretarse como fórmula se antepone `'`.
 */
function csvText(value: string): string {
  const dangerous = /^\s*[=+\-@＝＋－＠]/.test(value) || /^[\t\r\n]/.test(value);
  return `"${(dangerous ? `'${value}` : value).replace(/"/g, '""')}"`;
}

/** Monto con coma decimal y sin separador de miles (Excel es-AR lo lee como número). */
function csvAmount(value: number): string {
  return value.toFixed(2).replace(".", ",");
}

/** CSV para Excel es-AR: BOM, separador `;`, coma decimal. Sin teléfono ni dirección. */
export function buildSalesCsv(sales: Sale[]): string {
  const rows = sales.map((sale) => {
    const date = new Date(sale.soldAt);
    const [year, month, day] = dayKeyAR(date).split("-");
    return [
      `${day}/${month}/${year}`,
      csvTimeFormatter.format(date),
      String(sale.id),
      csvText(sale.customer_name),
      csvText(DELIVERY_LABELS[sale.delivery_type] ?? sale.delivery_type),
      csvText(sale.table_number ?? ""),
      csvText(ORIGIN_LABELS[sale.origin] ?? sale.origin),
      csvText(PAYMENT_LABELS[sale.payment_method] ?? sale.payment_method),
      csvText(STATUS_LABELS[sale.status ?? "pending"] ?? sale.status ?? ""),
      csvText(sale.items.map((item) => `${item.quantity}x ${item.product_name}`).join(" | ")),
      csvAmount(sale.subtotal),
      csvAmount(sale.delivery_fee),
      csvAmount(sale.total),
    ].join(";");
  });
  return `﻿${[CSV_HEADER.map(csvText).join(";"), ...rows].join("\r\n")}\r\n`;
}
