"use server";

import {
  MAX_MONETARY_AMOUNT,
  insertOrderWithItems,
  priceOrderItems,
  resolveDeliveryFee,
  roundMoney,
  validateOrderItemsInput,
  type OrderItemInput,
} from "@/lib/orders/pricing";
import type { OrderStatus } from "@/types/store";
import { ADMIN_ORDER_SELECT, type AdminOrder } from "@/types/orders";
import { normalizeTableNumber } from "@/lib/format";
import { NOT_CANCELLED_FILTER } from "@/lib/finances";
import { ownerAction } from "./_shared";

const MANUAL_ORIGINS = ["counter", "phone"] as const;
const DELIVERY_TYPES = ["delivery", "take_away", "dine_in"] as const;
const MANUAL_PAYMENT_METHODS = ["cash", "transfer", "card"] as const;
const ORDER_STATUSES: OrderStatus[] = ["pending", "preparing", "ready", "delivered"];
const MAX_TABLE_NUMBER_LENGTH = 20;

export async function deleteOrder(storeId: string, orderId: number) {
  return ownerAction(storeId, ["/admin/orders", "/admin"], async ({ db }) => {
    const { data: deleted, error } = await db
      .from("orders")
      .delete()
      .eq("id", orderId)
      .eq("store_id", storeId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(`Error al eliminar pedido: ${error.message}`);
    if (!deleted) throw new Error("El pedido no existe o no pertenece a este comercio.");
    return {};
  });
}

/**
 * Alta manual de un pedido desde el panel (mostrador o teléfono).
 * Precios recalculados en el servidor con `priceOrderItems`.
 */
export async function createManualOrder(payload: {
  storeId: string;
  origin: "counter" | "phone";
  deliveryType: "delivery" | "take_away" | "dine_in";
  tableNumber?: string;
  customerName?: string;
  customerPhone?: string;
  deliveryAddress?: string | null;
  /** Zona de envío (obligatoria si el local cargó zonas y es envío a domicilio). */
  deliveryZoneId?: string | null;
  paymentMethod: "cash" | "transfer" | "card";
  cashAmount?: number | null;
  notes?: string | null;
  items: OrderItemInput[];
}) {
  return ownerAction(payload.storeId, ["/admin/orders", "/admin"], async ({ db }) => {
    const storeId = payload.storeId;

    if (!DELIVERY_TYPES.includes(payload.deliveryType)) {
      throw new Error("El tipo de entrega debe ser envío, retiro o mesa.");
    }
    const isDelivery = payload.deliveryType === "delivery";
    const isDineIn = payload.deliveryType === "dine_in";

    let origin: "counter" | "phone";
    let customerName: string;
    let customerPhone = "";
    let deliveryAddress = "";
    let tableNumber: string | null = null;
    let paymentMethod: (typeof MANUAL_PAYMENT_METHODS)[number];

    if (isDineIn) {
      const table =
        typeof payload.tableNumber === "string" ? normalizeTableNumber(payload.tableNumber) : "";
      if (!table) throw new Error("Ingresá el número de mesa.");
      if (table.length > MAX_TABLE_NUMBER_LENGTH) {
        throw new Error(
          `El número de mesa no puede superar los ${MAX_TABLE_NUMBER_LENGTH} caracteres.`,
        );
      }
      tableNumber = table;
      origin = "counter";
      customerName = `Mesa ${table}`;
      paymentMethod = "cash";
    } else {
      if (!MANUAL_ORIGINS.includes(payload.origin)) {
        throw new Error("El origen del pedido no es válido.");
      }
      if (!MANUAL_PAYMENT_METHODS.includes(payload.paymentMethod)) {
        throw new Error("Método de pago no válido.");
      }
      origin = payload.origin;
      paymentMethod = payload.paymentMethod;

      customerName =
        (typeof payload.customerName === "string" ? payload.customerName.trim() : "") ||
        "Cliente Mostrador";
      if (customerName.length > 80) {
        throw new Error("El nombre del cliente no puede superar los 80 caracteres.");
      }

      if (isDelivery) {
        customerPhone =
          typeof payload.customerPhone === "string" ? payload.customerPhone.trim() : "";
        if (customerPhone.length > 30) {
          throw new Error("El teléfono no puede superar los 30 caracteres.");
        }
        if (customerPhone && customerPhone.replace(/\D/g, "").length < 8) {
          throw new Error("Ingresá un número de teléfono válido (mín. 8 dígitos).");
        }

        deliveryAddress =
          typeof payload.deliveryAddress === "string" ? payload.deliveryAddress.trim() : "";
        if (deliveryAddress.length < 3) {
          throw new Error("La dirección de entrega es obligatoria para envíos a domicilio.");
        }
        if (deliveryAddress.length > 200) {
          throw new Error("La dirección no puede superar los 200 caracteres.");
        }
      }
    }

    const notes = typeof payload.notes === "string" ? payload.notes.trim() : "";
    if (notes.length > 500) {
      throw new Error("Las aclaraciones no pueden superar los 500 caracteres.");
    }

    validateOrderItemsInput(payload.items);
    const { processedItems, subtotal } = await priceOrderItems(db, storeId, payload.items);

    let deliveryFee = 0;
    let deliveryZone: string | null = null;
    if (isDelivery) {
      const { data: storeRow, error: storeError } = await db
        .from("stores")
        .select("delivery_cost")
        .eq("id", storeId)
        .single();
      if (storeError || !storeRow) throw new Error("Comercio no encontrado.");
      ({ fee: deliveryFee, zone: deliveryZone } = await resolveDeliveryFee(
        db,
        storeId,
        storeRow.delivery_cost,
        payload.deliveryZoneId,
      ));
    }
    const total = roundMoney(subtotal + deliveryFee);
    if (total > MAX_MONETARY_AMOUNT) {
      throw new Error("El monto total del pedido supera el máximo permitido.");
    }

    let cashAmount: number | null = null;
    if (
      !isDineIn &&
      paymentMethod === "cash" &&
      payload.cashAmount !== null &&
      payload.cashAmount !== undefined
    ) {
      const parsed = roundMoney(Number(payload.cashAmount));
      if (!Number.isFinite(parsed) || parsed < total || parsed > MAX_MONETARY_AMOUNT) {
        throw new Error("El monto con el que abona debe ser mayor o igual al total.");
      }
      cashAmount = parsed;
    }

    const orderId = await insertOrderWithItems(
      db,
      {
        store_id: storeId,
        origin,
        customer_name: customerName,
        customer_phone: customerPhone,
        delivery_type: payload.deliveryType,
        delivery_address: isDelivery ? deliveryAddress : null,
        delivery_zone: deliveryZone,
        delivery_fee: deliveryFee,
        payment_method: paymentMethod,
        cash_amount: cashAmount,
        table_number: tableNumber,
        notes: notes || null,
        status: "pending",
        subtotal,
        total,
      },
      processedItems,
    );

    const { data: order, error: selectError } = await db
      .from("orders")
      .select(ADMIN_ORDER_SELECT)
      .eq("id", orderId)
      .eq("store_id", storeId)
      .single();
    if (selectError || !order) {
      throw new Error("El pedido se registró pero no se pudo recuperar. Recargá la página.");
    }

    return { order: order as AdminOrder };
  });
}

/** Cobra una mesa: marca como pagados y entregados los pedidos abiertos que vio el cajero. */
export async function closeTableOrders(
  storeId: string,
  tableNumber: string,
  paymentMethod: "cash" | "transfer" | "card",
  expectedOrderIds: number[],
) {
  return ownerAction(storeId, ["/admin/orders", "/admin"], async ({ db }) => {
    const table = typeof tableNumber === "string" ? normalizeTableNumber(tableNumber) : "";
    if (!table) throw new Error("Ingresá el número de mesa.");
    if (table.length > MAX_TABLE_NUMBER_LENGTH) {
      throw new Error(
        `El número de mesa no puede superar los ${MAX_TABLE_NUMBER_LENGTH} caracteres.`,
      );
    }
    if (!MANUAL_PAYMENT_METHODS.includes(paymentMethod)) {
      throw new Error("Método de pago no válido.");
    }

    if (
      !Array.isArray(expectedOrderIds) ||
      expectedOrderIds.length === 0 ||
      expectedOrderIds.length > 200 ||
      !expectedOrderIds.every((id) => Number.isSafeInteger(id))
    ) {
      throw new Error("La mesa no tiene pedidos abiertos.");
    }

    const { data: open, error: openError } = await db
      .from("orders")
      .select("id")
      .eq("store_id", storeId)
      .eq("delivery_type", "dine_in")
      .eq("table_number", table)
      .is("paid_at", null)
      .or(NOT_CANCELLED_FILTER);
    if (openError) throw new Error(`Error al consultar la mesa: ${openError.message}`);

    const expected = new Set(expectedOrderIds);
    if (open.length !== expected.size || open.some((row) => !expected.has(row.id))) {
      throw new Error("La mesa cambió. Revisá las comandas y el total, y volvé a cobrar.");
    }

    const paidAt = new Date().toISOString();
    const { data, error } = await db
      .from("orders")
      .update({ paid_at: paidAt, payment_method: paymentMethod, status: "delivered" })
      .in("id", expectedOrderIds)
      .eq("store_id", storeId)
      .eq("delivery_type", "dine_in")
      .eq("table_number", table)
      .is("paid_at", null)
      .or(NOT_CANCELLED_FILTER)
      .select("id");
    if (error) throw new Error(`Error al cerrar la mesa: ${error.message}`);
    if (!data || data.length === 0) {
      throw new Error("La mesa no tiene pedidos abiertos.");
    }

    return { closedIds: data.map((row) => row.id), paidAt };
  });
}

/** Cancela un pedido sin cobrar. */
export async function cancelOrder(storeId: string, orderId: number) {
  return ownerAction(storeId, ["/admin/orders", "/admin", "/admin/finances"], async ({ db }) => {
    if (!Number.isInteger(orderId) || orderId <= 0) {
      throw new Error("El pedido no existe o no pertenece a este comercio.");
    }

    const { data, error } = await db
      .from("orders")
      .update({ status: "cancelled" })
      .eq("id", orderId)
      .eq("store_id", storeId)
      .is("paid_at", null)
      .or(NOT_CANCELLED_FILTER)
      .select("id");
    if (error) throw new Error(`Error al cancelar el pedido: ${error.message}`);
    if (!data || data.length === 0) {
      const { data: existing } = await db
        .from("orders")
        .select("status, paid_at")
        .eq("id", orderId)
        .eq("store_id", storeId)
        .maybeSingle();
      if (existing?.status === "cancelled") throw new Error("El pedido ya está cancelado.");
      if (existing?.paid_at) throw new Error("El pedido ya fue cobrado: no se puede cancelar.");
      throw new Error("El pedido no existe o no pertenece a este comercio.");
    }
    return { status: "cancelled" as const };
  });
}

/** Cambia el estado de un pedido del local (flujo opcional de cocina/entrega). */
export async function updateOrderStatus(storeId: string, orderId: number, status: OrderStatus) {
  return ownerAction(storeId, ["/admin/orders", "/admin"], async ({ db }) => {
    if (!ORDER_STATUSES.includes(status)) {
      throw new Error("El estado del pedido no es válido.");
    }
    if (!Number.isInteger(orderId) || orderId <= 0) {
      throw new Error("El pedido no existe o no pertenece a este comercio.");
    }

    const { data, error } = await db
      .from("orders")
      .update({ status })
      .eq("id", orderId)
      .eq("store_id", storeId)
      .or(NOT_CANCELLED_FILTER)
      .select("id");
    if (error) throw new Error(`Error al actualizar el estado del pedido: ${error.message}`);
    if (!data || data.length === 0) {
      const { data: existing } = await db
        .from("orders")
        .select("status")
        .eq("id", orderId)
        .eq("store_id", storeId)
        .maybeSingle();
      throw new Error(
        existing?.status === "cancelled"
          ? "El pedido está cancelado: no se puede cambiar su estado."
          : "El pedido no existe o no pertenece a este comercio.",
      );
    }
    return { status };
  });
}
