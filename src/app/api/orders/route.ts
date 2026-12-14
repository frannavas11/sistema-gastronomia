import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { isStoreAvailable } from "@/lib/subscription";
import { getOpenState } from "@/lib/openingHours";
import { formatCurrencyARS } from "@/lib/format";
import { clientIp, isRateLimited } from "@/lib/rateLimit";
import {
  MAX_MONETARY_AMOUNT,
  OrderValidationError,
  insertOrderWithItems,
  isUuid,
  priceOrderItems,
  resolveDeliveryFee,
  roundMoney,
  validateOrderItemsInput,
  type OrderItemInput,
} from "@/lib/orders/pricing";
import type { DeliveryType, PaymentMethod } from "@/types/store";

/** Límites de largo para que un pedido anónimo no pueda inflar la base con textos enormes. */
const MAX_LENGTH = {
  name: 80,
  phone: 30,
  address: 200,
  orderNotes: 500,
} as const;
/** Holgado: varios clientes pueden compartir IP (wifi del local, datos móviles). */
const MAX_ORDERS_PER_MINUTE = 10;

interface CreateOrderBody {
  store_id: string;
  customer_name: string;
  customer_phone: string;
  delivery_type: DeliveryType;
  delivery_address?: string | null;
  /** Zona de envío elegida (obligatoria si el local cargó zonas y es envío a domicilio). */
  delivery_zone_id?: string | null;
  payment_method: PaymentMethod;
  /** Monto con el que abona en efectivo (para calcular el vuelto). Sólo aplica a 'cash'. */
  cash_amount?: number | string | null;
  notes?: string | null;
  items: OrderItemInput[];
  /** Id del intento: reintentar el mismo pedido no lo duplica. */
  client_request_id?: string | null;
  /** Total que vio el cliente. Sólo se compara: nunca se usa como monto. */
  expected_total?: number | null;
}

export async function POST(request: Request) {
  try {
    let body: CreateOrderBody;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Payload inválido. Se esperaba un JSON válido." },
        { status: 400 },
      );
    }

    // 1. Validaciones de presencia y formato básico
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Cuerpo de solicitud requerido." },
        { status: 400 },
      );
    }

    if (!isUuid(body.store_id)) {
      return NextResponse.json(
        { error: "El campo store_id es obligatorio." },
        { status: 400 },
      );
    }

    const ip = clientIp(request);
    if (ip && isRateLimited(`orders:${body.store_id}:${ip}`, MAX_ORDERS_PER_MINUTE, 60_000)) {
      return NextResponse.json(
        { error: "Demasiados pedidos seguidos. Esperá un minuto e intentá de nuevo." },
        { status: 429 },
      );
    }

    const clientRequestId = isUuid(body.client_request_id) ? body.client_request_id : null;

    const customerName =
      typeof body.customer_name === "string" ? body.customer_name.trim() : "";
    if (customerName.length < 2 || customerName.length > MAX_LENGTH.name) {
      return NextResponse.json(
        { error: `El nombre del cliente debe tener entre 2 y ${MAX_LENGTH.name} caracteres.` },
        { status: 400 },
      );
    }

    const customerPhone =
      typeof body.customer_phone === "string" ? body.customer_phone.trim() : "";
    const cleanDigits = customerPhone.replace(/\D/g, "");
    // Mismo mínimo que valida el formulario del checkout (8 dígitos)
    if (cleanDigits.length < 8 || customerPhone.length > MAX_LENGTH.phone) {
      return NextResponse.json(
        { error: "Ingresá un número de teléfono válido (mín. 8 dígitos)." },
        { status: 400 },
      );
    }

    if (body.delivery_type !== "delivery" && body.delivery_type !== "take_away") {
      return NextResponse.json(
        { error: "El tipo de entrega debe ser 'delivery' o 'take_away'." },
        { status: 400 },
      );
    }

    const deliveryAddress =
      typeof body.delivery_address === "string"
        ? body.delivery_address.trim()
        : "";
    if (body.delivery_type === "delivery" && (!deliveryAddress || deliveryAddress.length < 3)) {
      return NextResponse.json(
        { error: "La dirección de entrega es obligatoria para envíos a domicilio." },
        { status: 400 },
      );
    }
    if (deliveryAddress.length > MAX_LENGTH.address) {
      return NextResponse.json(
        { error: `La dirección no puede superar los ${MAX_LENGTH.address} caracteres.` },
        { status: 400 },
      );
    }

    const orderNotes = typeof body.notes === "string" ? body.notes.trim() : "";
    if (orderNotes.length > MAX_LENGTH.orderNotes) {
      return NextResponse.json(
        { error: `Las aclaraciones no pueden superar los ${MAX_LENGTH.orderNotes} caracteres.` },
        { status: 400 },
      );
    }

    // La carta web no ofrece 'card': ese método es sólo para pedidos cargados en el mostrador.
    const validPaymentMethods: PaymentMethod[] = ["cash", "transfer", "mercadopago"];
    if (!validPaymentMethods.includes(body.payment_method)) {
      return NextResponse.json(
        { error: "Método de pago no válido." },
        { status: 400 },
      );
    }

    // Formato de cada ítem (cantidad, notas, opciones repetidas, máx. de ítems)
    validateOrderItemsInput(body.items);
    const items = body.items;

    // 2. Conectar a Supabase con service_role (bypasea RLS de forma segura en servidor)
    const supabase = createServiceClient();

    // 3. Consultar datos y estado del comercio
    const { data: store, error: storeError } = await supabase
      .from("stores")
      .select(
        "id, name, is_open, delivery_cost, min_order_amount, phone_whatsapp, is_active, paid_until, hours_mode, opening_hours, closed_until",
      )
      .eq("id", body.store_id)
      .single();

    if (storeError || !store) {
      return NextResponse.json(
        { error: "El comercio no existe o no se encuentra disponible." },
        { status: 404 },
      );
    }

    // Reintento de un pedido ya registrado (se perdió la respuesta): se devuelve el original,
    // aunque entretanto el local haya cerrado o cambiado un precio
    if (clientRequestId) {
      const { data: existing } = await supabase
        .from("orders")
        .select("id, subtotal, delivery_fee, total")
        .eq("store_id", store.id)
        .eq("client_request_id", clientRequestId)
        .maybeSingle();
      if (existing) {
        return NextResponse.json({
          success: true,
          orderId: existing.id,
          subtotal: Number(existing.subtotal),
          deliveryFee: Number(existing.delivery_fee ?? 0),
          total: Number(existing.total),
        });
      }
    }

    // Suscripción suspendida o vencida: no recibe pedidos web
    if (!isStoreAvailable(store)) {
      return NextResponse.json(
        { error: "El local no está disponible en este momento y no recibe pedidos." },
        { status: 403 },
      );
    }

    // Estado efectivo: switch manual u horario automático (hora de Mendoza)
    const openState = getOpenState(store);
    if (!openState.isOpen) {
      return NextResponse.json(
        {
          error: openState.nextOpeningLabel
            ? `El comercio está cerrado y no recibe pedidos. Abre ${openState.nextOpeningLabel}.`
            : "El comercio se encuentra actualmente cerrado y no recibe pedidos.",
        },
        { status: 400 },
      );
    }

    // 4–8. Productos, opciones, variantes y recálculo con precios de la DB
    const { processedItems, subtotal: calculatedSubtotal } = await priceOrderItems(
      supabase,
      store.id,
      items,
    );

    // Validar monto mínimo si aplica
    if (
      store.min_order_amount &&
      store.min_order_amount > 0 &&
      calculatedSubtotal < store.min_order_amount
    ) {
      return NextResponse.json(
        {
          error: `El pedido no alcanza el monto mínimo de compra (${formatCurrencyARS(store.min_order_amount)}).`,
        },
        { status: 400 },
      );
    }

    // Costo de envío según tipo de entrega (zona del local o costo único), siempre de la DB
    const { fee: deliveryFee, zone: deliveryZone } =
      body.delivery_type === "delivery"
        ? await resolveDeliveryFee(supabase, store.id, store.delivery_cost, body.delivery_zone_id)
        : { fee: 0, zone: null };
    const calculatedTotal = roundMoney(calculatedSubtotal + deliveryFee);
    if (calculatedTotal > MAX_MONETARY_AMOUNT) {
      return NextResponse.json(
        { error: "El monto total del pedido supera el máximo permitido." },
        { status: 400 },
      );
    }

    // El cliente confirma el total que se va a registrar, no uno viejo
    if (
      typeof body.expected_total === "number" &&
      Math.abs(body.expected_total - calculatedTotal) >= 0.01
    ) {
      return NextResponse.json(
        {
          error: `Los precios cambiaron: el total ahora es ${formatCurrencyARS(calculatedTotal)}. Revisá tu pedido y confirmalo de nuevo.`,
        },
        { status: 409 },
      );
    }

    // Monto con el que abona (sólo efectivo; vacío = no informado)
    let cashAmount: number | null = null;
    if (
      body.payment_method === "cash" &&
      body.cash_amount !== null &&
      body.cash_amount !== undefined &&
      body.cash_amount !== ""
    ) {
      const parsed = roundMoney(Number(body.cash_amount));
      if (!Number.isFinite(parsed) || parsed < calculatedTotal || parsed > MAX_MONETARY_AMOUNT) {
        return NextResponse.json(
          { error: "El monto con el que abonás debe ser mayor o igual al total." },
          { status: 400 },
        );
      }
      cashAmount = parsed;
    }

    // 9. Insertar orden + ítems (con rollback si fallan los ítems)
    const orderId = await insertOrderWithItems(
      supabase,
      {
        store_id: store.id,
        client_request_id: clientRequestId,
        origin: "web",
        customer_name: customerName,
        customer_phone: customerPhone,
        delivery_type: body.delivery_type,
        delivery_address:
          body.delivery_type === "delivery" ? deliveryAddress : null,
        delivery_zone: deliveryZone,
        delivery_fee: deliveryFee,
        payment_method: body.payment_method,
        cash_amount: cashAmount,
        notes: orderNotes || null,
        status: "pending",
        subtotal: calculatedSubtotal,
        total: calculatedTotal,
      },
      processedItems,
    );

    // 10. Respuesta exitosa con ID público del pedido y totales recalculados
    return NextResponse.json({
      success: true,
      orderId,
      subtotal: calculatedSubtotal,
      deliveryFee,
      total: calculatedTotal,
    });
  } catch (err) {
    if (err instanceof OrderValidationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("Error inesperado en POST /api/orders:", err);
    return NextResponse.json(
      { error: "Ocurrió un error inesperado al procesar el pedido." },
      { status: 500 },
    );
  }
}
