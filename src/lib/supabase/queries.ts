import { cache } from "react";
import { resolveOptionGroups } from "@/lib/catalog";
import { createServiceClient } from "./service";
import { isStoreAvailable } from "@/lib/subscription";
import type {
  CatalogData,
  CategoryWithProducts,
  ProductOptionGroupWithItems,
  ProductOptionItem,
  ProductWithOptions,
} from "@/types/store";

/**
 * Obtiene los datos del comercio y su catálogo completo (categorías, productos activos y grupos de opciones).
 * Con la suscripción suspendida o vencida corta antes de traer la carta (`available: false`).
 * Lee con service_role (sin RLS): filtra siempre por el local y lista las columnas a mano,
 * porque el resultado viaja al navegador.
 * Está envuelta en `cache()` de React para que llamadas en `generateMetadata` y en el
 * Server Component de la página compartan la misma ejecución sin repetir consultas a Supabase.
 */
export const getStoreCatalog = cache(
  async (slug: string): Promise<CatalogData | null> => {
    const supabase = createServiceClient();

    // 1. Obtener la tienda por su slug (solo campos públicos, excluyendo owner_id por higiene de datos)
    const { data: row, error: storeError } = await supabase
      .from("stores")
      .select(
        "id, name, slug, phone_whatsapp, is_open, delivery_cost, min_order_amount, theme_colors, logo_url, banner_url, payment_alias, estimated_time, is_active, paid_until",
      )
      .eq("slug", slug)
      .maybeSingle();

    // Un fallo de la base no es "local inexistente": lo muestra error.tsx
    if (storeError) throw new Error(`No se pudo consultar el local: ${storeError.message}`);
    if (!row) return null;

    // La suscripción no viaja al cliente: `store` llega a componentes "use client"
    const { is_active, paid_until, ...store } = row;

    if (!isStoreAvailable({ is_active, paid_until })) {
      const { name, logo_url, banner_url, theme_colors } = store;
      return { available: false, store: { name, logo_url, banner_url, theme_colors } };
    }

    // 2. Consultar en paralelo: categorías activas, productos activos y modificadores
    const [categoriesResult, productsResult, optionGroupsResult] =
      await Promise.all([
        supabase
          .from("categories")
          .select("id, store_id, name, display_order, is_active, created_at")
          .eq("store_id", store.id)
          .eq("is_active", true)
          .order("display_order", { ascending: true }),
        supabase
          .from("products")
          .select(
            "id, store_id, category_id, name, description, base_price, image_url, is_available, is_active, display_order, created_at",
          )
          .eq("store_id", store.id)
          .eq("is_active", true)
          .order("display_order", { ascending: true }),
        supabase
          .from("product_option_groups")
          .select(
            `
            id, store_id, product_id, name, is_required, max_selectable, created_at,
            product_option_items (
              id, group_id, name, price, is_available, created_at
            )
          `,
          )
          .eq("store_id", store.id),
      ]);

    const error = categoriesResult.error ?? productsResult.error ?? optionGroupsResult.error;
    if (error) throw new Error(`No se pudo consultar la carta: ${error.message}`);

    const rawCategories = categoriesResult.data ?? [];
    const rawProducts = productsResult.data ?? [];
    const rawOptionGroups = optionGroupsResult.data ?? [];

    // 3. Organizar los grupos de opciones e ítems por producto
    const optionGroupsByProduct = new Map<
      string,
      ProductOptionGroupWithItems[]
    >();

    for (const group of rawOptionGroups) {
      const items = (
        (group.product_option_items as ProductOptionItem[]) ?? []
      ).filter((item) => item.is_available !== false);

      const groupWithItems: ProductOptionGroupWithItems = {
        id: group.id,
        created_at: group.created_at,
        is_required: group.is_required,
        max_selectable: group.max_selectable,
        name: group.name,
        product_id: group.product_id,
        store_id: group.store_id,
        items,
      };

      const existing = optionGroupsByProduct.get(group.product_id) ?? [];
      existing.push(groupWithItems);
      optionGroupsByProduct.set(group.product_id, existing);
    }

    // 4. Mapear y anidar productos dentro de sus respectivas categorías
    const categoryMap = new Map<string, CategoryWithProducts>();

    for (const cat of rawCategories) {
      categoryMap.set(cat.id, {
        ...cat,
        products: [],
      });
    }

    const uncategorizedProducts: ProductWithOptions[] = [];

    for (const prod of rawProducts) {
      const { optionGroups, isSellable } = resolveOptionGroups(
        optionGroupsByProduct.get(prod.id) ?? [],
      );
      const productWithOptions: ProductWithOptions = {
        ...prod,
        is_available: isSellable ? prod.is_available : false,
        option_groups: optionGroups,
      };

      const category = categoryMap.get(prod.category_id);
      if (category) {
        category.products.push(productWithOptions);
      } else {
        uncategorizedProducts.push(productWithOptions);
      }
    }

    const categories = Array.from(categoryMap.values());

    // Si existen productos activos cuya categoría no esté activa o no exista, se agrupan en "Otros"
    if (uncategorizedProducts.length > 0) {
      categories.push({
        id: "uncategorized",
        store_id: store.id,
        name: "Otros",
        display_order: 9999,
        is_active: true,
        created_at: null,
        products: uncategorizedProducts,
      });
    }

    return {
      available: true,
      store,
      categories,
    };
  },
);
