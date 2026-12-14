import type { Tables } from "./supabase";
import type { DeliveryZone } from "@/lib/deliveryZones";

export type Store = Pick<
  Tables<"stores">,
  | "id"
  | "name"
  | "slug"
  | "phone_whatsapp"
  | "is_open"
  | "delivery_cost"
  | "min_order_amount"
  | "theme_colors"
  | "logo_url"
  | "banner_url"
  | "payment_alias"
  | "estimated_time"
> & {
  /**
   * En la carta, `is_open` ya es el estado efectivo (manual u horario automático).
   * Si está cerrado por horario: cuándo vuelve a abrir ("hoy a las 20:00").
   */
  next_opening_label?: string | null;
};
export type Category = Tables<"categories">;
export type Product = Tables<"products">;
export type ProductOptionGroup = Tables<"product_option_groups">;
export type ProductOptionItem = Tables<"product_option_items">;

export type ProductOptionGroupWithItems = ProductOptionGroup & {
  items: ProductOptionItem[];
};

export type ProductWithOptions = Product & {
  option_groups: ProductOptionGroupWithItems[];
};

export type CategoryWithProducts = Category & {
  products: ProductWithOptions[];
};

export interface StoreThemeColors {
  primary?: string;
}

/** Catálogo de un local activo, o datos mínimos de uno suspendido/vencido (sin carta). */
export type CatalogData =
  | {
      available: true;
      store: Store;
      categories: CategoryWithProducts[];
      /** Vacío = el local usa el costo de envío único. */
      deliveryZones: DeliveryZone[];
    }
  | {
      available: false;
      store: Pick<Store, "name" | "logo_url" | "banner_url" | "theme_colors">;
    };

export interface SelectedOptionItem {
  id: string;
  name: string;
  price: number;
  group_id: string;
  group_name: string;
}

export interface ConfiguredItemPayload {
  product: ProductWithOptions;
  quantity: number;
  selected_options: SelectedOptionItem[];
  notes: string;
  unit_price: number;
  subtotal: number;
}

export interface CartItem {
  id: string;
  product_id: string;
  product_name: string;
  image_url: string | null;
  base_price: number;
  unit_price: number;
  quantity: number;
  selected_options: SelectedOptionItem[];
  notes: string;
  subtotal: number;
}

export type DeliveryType = "delivery" | "take_away" | "dine_in";
export type PaymentMethod = "cash" | "transfer" | "mercadopago" | "card";

/** Estados del pedido en el flujo opcional de cocina/entrega. */
export type OrderStatus = "pending" | "preparing" | "ready" | "delivered";

/** Respuesta exitosa de POST /api/orders (totales recalculados en el servidor). */
export interface CreateOrderResponse {
  success: true;
  orderId: number;
  subtotal: number;
  deliveryFee: number;
  total: number;
}
