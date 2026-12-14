/**
 * Lógica de precios y alta de pedidos compartida entre POST /api/orders (pedidos web)
 * y la Server Action `createManualOrder` (mostrador / teléfono).
 *
 * ⚠️  SOLO servidor: recibe un cliente service_role. Nunca importar desde componentes cliente.
 *
 * Los precios se recalculan SIEMPRE con los datos vigentes en la DB; los montos que manda
 * el frontend se ignoran.
 */
import type { createServiceClient } from "@/lib/supabase/service";
import type { Json, TablesInsert } from "@/types/supabase";

export type ServiceClient = ReturnType<typeof createServiceClient>;

export const MAX_ORDER_ITEMS = 50;
export const MAX_ITEM_NOTES_LENGTH = 150;
export const MAX_ITEM_QUANTITY = 100;
/** Máximo admitido por numeric(10,2) en PostgreSQL. */
export const MAX_MONETARY_AMOUNT = 99_999_999.99;
const MAX_ITEM_OPTIONS = 30;
const UUID_REGEX = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Redondeo monetario exacto a 2 decimales (evita drift IEEE-754). */
export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

export interface OrderItemInput {
  product_id: string;
  quantity: number;
  selected_options?: Array<{
    id: string;
    group_id?: string;
  }>;
  notes?: string | null;
}

export interface ProcessedOrderItem {
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
  selected_options: {
    options: Array<{
      id: string;
      name: string;
      price: number;
      group_id: string;
      group_name: string;
    }>;
    notes: string;
  };
}

/** Error de validación/consulta con el código HTTP que corresponde devolver. */
export class OrderValidationError extends Error {
  status: 400 | 500;

  constructor(message: string, status: 400 | 500 = 400) {
    super(message);
    this.name = "OrderValidationError";
    this.status = status;
  }
}

interface OptionWithGroup {
  id: string;
  name: string;
  price: number | null;
  is_available: boolean | null;
  group_id: string;
  product_option_groups: {
    id: string;
    store_id: string;
    product_id: string;
    name: string;
  } | null;
}

interface OptionGroupRow {
  id: string;
  product_id: string;
  store_id: string;
  name: string;
  is_required: boolean | null;
  max_selectable: number | null;
}

/**
 * Valida el formato de la lista de ítems (sin tocar la DB).
 * Lanza OrderValidationError (400) con el primer problema encontrado.
 */
export function validateOrderItemsInput(items: unknown): asserts items is OrderItemInput[] {
  if (!Array.isArray(items) || items.length === 0) {
    throw new OrderValidationError("El pedido debe incluir al menos un producto.");
  }
  if (items.length > MAX_ORDER_ITEMS) {
    throw new OrderValidationError(
      `El pedido no puede tener más de ${MAX_ORDER_ITEMS} productos distintos.`,
    );
  }

  for (const raw of items as unknown[]) {
    if (!raw || typeof raw !== "object") {
      throw new OrderValidationError("Formato de ítem inválido.");
    }
    const item = raw as Partial<OrderItemInput> & { selected_options?: unknown };
    if (!isUuid(item.product_id)) {
      throw new OrderValidationError("Cada ítem debe tener un product_id válido.");
    }
    const qty = Number(item.quantity);
    if (!Number.isInteger(qty) || qty <= 0 || qty > MAX_ITEM_QUANTITY) {
      throw new OrderValidationError(
        "La cantidad de cada producto debe ser un entero positivo (máx 100).",
      );
    }
    if (typeof item.notes === "string" && item.notes.trim().length > MAX_ITEM_NOTES_LENGTH) {
      throw new OrderValidationError(
        `Las aclaraciones de cada producto no pueden superar los ${MAX_ITEM_NOTES_LENGTH} caracteres.`,
      );
    }
    if (item.selected_options !== undefined && !Array.isArray(item.selected_options)) {
      throw new OrderValidationError("Formato de opciones inválido.");
    }
    // Una misma opción repetida en un ítem no tiene sentido (y cobraría dos veces el adicional)
    const optionIds = ((item.selected_options as Array<{ id?: unknown }> | undefined) ?? []).map(
      (o) => o?.id,
    );
    if (
      optionIds.length > MAX_ITEM_OPTIONS ||
      !optionIds.every(isUuid) ||
      new Set(optionIds).size !== optionIds.length
    ) {
      throw new OrderValidationError(
        "Las opciones seleccionadas son inválidas o están repetidas.",
      );
    }
  }
}

/**
 * Valida productos y opciones contra la DB del local y recalcula precios.
 * Todas las consultas filtran por `storeId` (multi-tenant).
 */
export async function priceOrderItems(
  db: ServiceClient,
  storeId: string,
  items: OrderItemInput[],
): Promise<{ processedItems: ProcessedOrderItem[]; subtotal: number }> {
  // 1. Productos vigentes del local
  const productIds = Array.from(new Set(items.map((i) => i.product_id)));

  const { data: dbProducts, error: productsError } = await db
    .from("products")
    .select("id, name, base_price, is_active, is_available, store_id")
    .in("id", productIds)
    .eq("store_id", storeId);

  if (productsError || !dbProducts) {
    throw new OrderValidationError("Error al consultar productos en la base de datos.", 500);
  }

  const productsMap = new Map(dbProducts.map((p) => [p.id, p]));

  for (const item of items) {
    const prod = productsMap.get(item.product_id);
    if (!prod) {
      throw new OrderValidationError(
        "Uno o más productos no pertenecen a este comercio o no existen.",
      );
    }
    if (prod.is_active === false || prod.is_available === false) {
      throw new OrderValidationError(`El producto "${prod.name}" no está disponible actualmente.`);
    }
  }

  // 2. Grupos de opciones de esos productos (validación estricta de variantes)
  const { data: dbOptionGroups, error: optionGroupsError } = await db
    .from("product_option_groups")
    .select("id, product_id, store_id, name, is_required, max_selectable")
    .in("product_id", productIds)
    .eq("store_id", storeId);

  if (optionGroupsError || !dbOptionGroups) {
    throw new OrderValidationError(
      "Error al consultar los grupos de opciones en la base de datos.",
      500,
    );
  }

  const optionGroupsByProduct = new Map<string, OptionGroupRow[]>();
  for (const group of dbOptionGroups as OptionGroupRow[]) {
    const existing = optionGroupsByProduct.get(group.product_id) ?? [];
    existing.push(group);
    optionGroupsByProduct.set(group.product_id, existing);
  }

  // 3. Opciones/adicionales seleccionados
  const optionIds = Array.from(
    new Set(
      items.flatMap((item) => (item.selected_options || []).map((opt) => opt.id).filter(Boolean)),
    ),
  );

  const optionsMap = new Map<string, OptionWithGroup>();

  if (optionIds.length > 0) {
    const { data: dbOptions, error: optionsError } = await db
      .from("product_option_items")
      .select(`
        id,
        name,
        price,
        is_available,
        group_id,
        product_option_groups!inner (
          id,
          store_id,
          product_id,
          name
        )
      `)
      .in("id", optionIds);

    if (optionsError || !dbOptions) {
      throw new OrderValidationError(
        "Error al consultar opciones y adicionales en la base de datos.",
        500,
      );
    }

    for (const opt of dbOptions as unknown as OptionWithGroup[]) {
      optionsMap.set(opt.id, opt);
    }

    // Validar pertenencia, disponibilidad y correspondencia de producto
    for (const item of items) {
      for (const optRef of item.selected_options || []) {
        const dbOpt = optionsMap.get(optRef.id);
        if (!dbOpt) {
          throw new OrderValidationError("Una o más opciones seleccionadas no existen.");
        }
        if (dbOpt.product_option_groups?.store_id !== storeId) {
          throw new OrderValidationError("Una o más opciones no pertenecen a este comercio.");
        }
        if (dbOpt.product_option_groups?.product_id !== item.product_id) {
          throw new OrderValidationError(
            `La opción "${dbOpt.name}" no corresponde al producto seleccionado.`,
          );
        }
        if (dbOpt.is_available === false) {
          throw new OrderValidationError(`La opción "${dbOpt.name}" no se encuentra disponible.`);
        }
      }
    }
  }

  // 4. Validación de variantes (is_required y max_selectable) por ítem
  for (const item of items) {
    const product = productsMap.get(item.product_id)!;
    const groups = optionGroupsByProduct.get(item.product_id) ?? [];
    const itemOptions = item.selected_options || [];

    const countByGroup = new Map<string, number>();
    for (const optRef of itemOptions) {
      const dbOpt = optionsMap.get(optRef.id);
      if (dbOpt) {
        countByGroup.set(dbOpt.group_id, (countByGroup.get(dbOpt.group_id) ?? 0) + 1);
      }
    }

    for (const group of groups) {
      const selectedCount = countByGroup.get(group.id) ?? 0;

      if (group.is_required && selectedCount === 0) {
        throw new OrderValidationError(
          `El grupo de opciones "${group.name}" en el producto "${product.name}" es obligatorio.`,
        );
      }

      if (
        group.max_selectable !== null &&
        group.max_selectable !== undefined &&
        group.max_selectable > 0 &&
        selectedCount > group.max_selectable
      ) {
        throw new OrderValidationError(
          `El grupo "${group.name}" en el producto "${product.name}" permite como máximo ${group.max_selectable} ${
            group.max_selectable === 1 ? "opción" : "opciones"
          } (se seleccionaron ${selectedCount}).`,
        );
      }
    }
  }

  // 5. Recalcular subtotales con precios de la DB
  let subtotal = 0;
  const processedItems: ProcessedOrderItem[] = [];

  for (const item of items) {
    const dbProduct = productsMap.get(item.product_id)!;
    const quantity = Math.floor(Number(item.quantity));

    const itemOptions = (item.selected_options || []).map((optRef) => {
      const dbOpt = optionsMap.get(optRef.id)!;
      return {
        id: dbOpt.id,
        name: dbOpt.name,
        price: Number(dbOpt.price ?? 0),
        group_id: dbOpt.group_id,
        group_name: dbOpt.product_option_groups?.name ?? "",
      };
    });

    const optionsUnitPrice = roundMoney(itemOptions.reduce((sum, opt) => sum + opt.price, 0));
    const realUnitPrice = roundMoney(Number(dbProduct.base_price) + optionsUnitPrice);
    const itemSubtotal = roundMoney(realUnitPrice * quantity);

    subtotal = roundMoney(subtotal + itemSubtotal);
    if (subtotal > MAX_MONETARY_AMOUNT) {
      throw new OrderValidationError("El monto total del pedido supera el máximo permitido.");
    }

    processedItems.push({
      product_id: dbProduct.id,
      product_name: dbProduct.name,
      quantity,
      unit_price: realUnitPrice,
      subtotal: itemSubtotal,
      selected_options: {
        options: itemOptions,
        notes: typeof item.notes === "string" ? item.notes.trim() : "",
      },
    });
  }

  return { processedItems, subtotal };
}

/**
 * Costo de envío de un pedido a domicilio, con los datos vigentes de la DB.
 * - Local sin zonas: costo único `stores.delivery_cost` (zona null).
 * - Local con zonas: la zona elegida es obligatoria y debe ser del local; se cobra su costo
 *   y se devuelve su nombre para guardarlo en el pedido.
 */
export async function resolveDeliveryFee(
  db: ServiceClient,
  storeId: string,
  defaultCost: number | null,
  zoneId: unknown,
): Promise<{ fee: number; zone: string | null }> {
  const { data: zones, error } = await db
    .from("delivery_zones")
    .select("id, name, fee")
    .eq("store_id", storeId);
  if (error || !zones) {
    throw new OrderValidationError("Error al consultar las zonas de envío.", 500);
  }
  if (zones.length === 0) return { fee: roundMoney(Number(defaultCost ?? 0)), zone: null };

  if (!isUuid(zoneId)) throw new OrderValidationError("Elegí tu barrio o zona de envío.");
  const zone = zones.find((z) => z.id === zoneId);
  if (!zone) {
    throw new OrderValidationError("La zona de envío elegida ya no está disponible. Elegí otra.");
  }
  return { fee: roundMoney(Number(zone.fee)), zone: zone.name };
}

/**
 * Inserta la orden y sus ítems en una transacción (función SQL `create_order`). Con un
 * `client_request_id` ya usado devuelve el pedido original en vez de duplicarlo.
 */
export async function insertOrderWithItems(
  db: ServiceClient,
  orderRow: TablesInsert<"orders">,
  processedItems: ProcessedOrderItem[],
): Promise<number> {
  const { data: orderId, error } = await db.rpc("create_order", {
    p_order: orderRow as Json,
    p_items: processedItems as unknown as Json,
  });

  if (error || typeof orderId !== "number") {
    console.error("Error al registrar el pedido:", error);
    throw new OrderValidationError("Error al registrar el pedido en la base de datos.", 500);
  }
  return orderId;
}
