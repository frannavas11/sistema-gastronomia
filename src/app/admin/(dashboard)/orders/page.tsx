import { getOwnerContext } from "@/lib/supabase/owner";
import { resolveOptionGroups } from "@/lib/catalog";
import { AdminOrdersClient } from "@/components/admin/AdminOrdersClient";
import { NoStoreNotice } from "@/components/admin/NoStoreNotice";
import { NOT_CANCELLED_FILTER } from "@/lib/finances";
import { ADMIN_ORDER_SELECT } from "@/types/orders";
import type {
  CategoryWithProducts,
  ProductOptionGroupWithItems,
  ProductOptionItem,
  ProductWithOptions,
} from "@/types/store";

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
  ]);

  const error =
    ordersResult.error ??
    categoriesResult.error ??
    productsResult.error ??
    optionGroupsResult.error ??
    openTableOrdersResult.error;
  if (error) throw new Error(`No se pudieron cargar los pedidos: ${error.message}`);

  const optionGroupsByProduct = new Map<string, ProductOptionGroupWithItems[]>();
  for (const group of optionGroupsResult.data ?? []) {
    const { product_option_items, ...groupFields } = group;
    const items = ((product_option_items as ProductOptionItem[] | null) ?? []).filter(
      (item) => item.is_available !== false,
    );
    const existing = optionGroupsByProduct.get(group.product_id) ?? [];
    existing.push({ ...groupFields, items });
    optionGroupsByProduct.set(group.product_id, existing);
  }

  const categoryMap = new Map<string, CategoryWithProducts>();
  for (const cat of categoriesResult.data ?? []) {
    categoryMap.set(cat.id, { ...cat, products: [] });
  }

  const uncategorized: ProductWithOptions[] = [];
  for (const prod of productsResult.data ?? []) {
    const { optionGroups, isSellable } = resolveOptionGroups(
      optionGroupsByProduct.get(prod.id) ?? [],
    );
    if (!isSellable) continue;
    const product: ProductWithOptions = { ...prod, option_groups: optionGroups };
    const category = categoryMap.get(prod.category_id);
    if (category) category.products.push(product);
    else uncategorized.push(product);
  }

  const posCatalog: CategoryWithProducts[] = Array.from(categoryMap.values()).filter(
    (cat) => cat.products.length > 0,
  );
  if (uncategorized.length > 0) {
    posCatalog.push({
      id: "uncategorized",
      store_id: store.id,
      name: "Otros",
      display_order: 9999,
      is_active: true,
      created_at: null,
      products: uncategorized,
    });
  }

  return (
    <AdminOrdersClient
      storeId={store.id}
      orders={ordersResult.data ?? []}
      limit={ORDERS_LIMIT}
      store={{ id: store.id, name: store.name, delivery_cost: store.delivery_cost }}
      posCatalog={posCatalog}
      openTableOrders={openTableOrdersResult.data ?? []}
    />
  );
}
