import { getOwnerContext } from "@/lib/supabase/owner";
import { buildCatalogTree } from "@/lib/catalog";
import { AdminOrdersClient } from "@/components/admin/AdminOrdersClient";
import { NoStoreNotice } from "@/components/admin/NoStoreNotice";
import { NOT_CANCELLED_FILTER } from "@/lib/finances";
import { ADMIN_ORDER_SELECT } from "@/types/orders";
import type { ProductOptionItem } from "@/types/store";

export const dynamic = "force-dynamic";

/** Cantidad de pedidos que se cargan (antes se traían todos los pedidos históricos sin límite). */
const ORDERS_LIMIT = 100;

export default async function AdminOrdersPage() {
  const { store, supabase } = await getOwnerContext();
  if (!store) return <NoStoreNotice />;

  // Pedidos + catálogo vendible para el POS de mostrador, en paralelo y siempre por store_id
  const [
    ordersResult,
    categoriesResult,
    productsResult,
    optionGroupsResult,
    openTableOrdersResult,
    zonesResult,
  ] = await Promise.all([
    supabase
      .from("orders")
      .select(ADMIN_ORDER_SELECT)
      .eq("store_id", store.id)
      .order("created_at", { ascending: false })
      .limit(ORDERS_LIMIT),
    supabase
      .from("categories")
      .select("*")
      .eq("store_id", store.id)
      .eq("is_active", true)
      .order("display_order", { ascending: true }),
    supabase
      .from("products")
      .select("*")
      .eq("store_id", store.id)
      .eq("is_active", true)
      .eq("is_available", true)
      .order("display_order", { ascending: true }),
    supabase
      .from("product_option_groups")
      .select("*, product_option_items (*)")
      .eq("store_id", store.id),
    // Mesas abiertas: todos los pedidos de mesa sin cobrar (sin límite, aunque superen ORDERS_LIMIT)
    supabase
      .from("orders")
      .select(ADMIN_ORDER_SELECT)
      .eq("store_id", store.id)
      .eq("delivery_type", "dine_in")
      .is("paid_at", null)
      .or(NOT_CANCELLED_FILTER)
      .order("created_at", { ascending: true }),
    // Zonas de envío para los pedidos de mostrador a domicilio
    supabase
      .from("delivery_zones")
      .select("id, name, fee")
      .eq("store_id", store.id)
      .order("display_order", { ascending: true }),
  ]);

  const error =
    ordersResult.error ??
    categoriesResult.error ??
    productsResult.error ??
    optionGroupsResult.error ??
    openTableOrdersResult.error ??
    zonesResult.error;
  if (error) throw new Error(`No se pudieron cargar los pedidos: ${error.message}`);

  const posCatalog = buildCatalogTree({
    storeId: store.id,
    categories: categoriesResult.data ?? [],
    products: productsResult.data ?? [],
    optionGroups: (optionGroupsResult.data ?? []).map((g) => ({
      ...g,
      product_option_items: (g.product_option_items as ProductOptionItem[] | null) ?? [],
    })),
    onlySellable: true,
  });

  return (
    <AdminOrdersClient
      storeId={store.id}
      orders={ordersResult.data ?? []}
      limit={ORDERS_LIMIT}
      store={{
        id: store.id,
        name: store.name,
        delivery_cost: store.delivery_cost,
        delivery_zones: (zonesResult.data ?? []).map((z) => ({ id: z.id, name: z.name, fee: Number(z.fee) })),
      }}
      posCatalog={posCatalog}
      openTableOrders={openTableOrdersResult.data ?? []}
    />
  );
}
