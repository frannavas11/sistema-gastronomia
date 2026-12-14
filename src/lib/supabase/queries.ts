import { cache } from "react";
import { buildCatalogTree } from "@/lib/catalog";
import { createServiceClient } from "./service";
import { isStoreAvailable } from "@/lib/subscription";
import { getOpenState } from "@/lib/openingHours";
import type { CatalogData, ProductOptionItem } from "@/types/store";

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
        "id, name, slug, phone_whatsapp, is_open, delivery_cost, min_order_amount, theme_colors, logo_url, banner_url, payment_alias, estimated_time, is_active, paid_until, hours_mode, opening_hours, closed_until",
      )
      .eq("slug", slug)
      .maybeSingle();

    // Un fallo de la base no es "local inexistente": lo muestra error.tsx
    if (storeError) throw new Error(`No se pudo consultar el local: ${storeError.message}`);
    if (!row) return null;

    // La suscripción y el horario crudo no viajan al cliente: `store` llega a componentes
    // "use client". `is_open` pasa a ser el estado efectivo, calculado acá (página dinámica).
    const { is_active, paid_until, hours_mode, opening_hours, closed_until, ...rest } = row;
    const openState = getOpenState({ is_open: rest.is_open, hours_mode, opening_hours, closed_until });
    const store = {
      ...rest,
      is_open: openState.isOpen,
      next_opening_label: openState.nextOpeningLabel,
    };

    if (!isStoreAvailable({ is_active, paid_until })) {
      const { name, logo_url, banner_url, theme_colors } = store;
      return { available: false, store: { name, logo_url, banner_url, theme_colors } };
    }

    // 2. Consultar en paralelo: categorías activas, productos activos y modificadores
    const [categoriesResult, productsResult, optionGroupsResult, zonesResult] =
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
        supabase
          .from("delivery_zones")
          .select("id, name, fee")
          .eq("store_id", store.id)
          .order("display_order", { ascending: true })
          .order("name", { ascending: true }),
      ]);

    const error =
      categoriesResult.error ?? productsResult.error ?? optionGroupsResult.error ?? zonesResult.error;
    if (error) throw new Error(`No se pudo consultar la carta: ${error.message}`);

    const categories = buildCatalogTree({
      storeId: store.id,
      categories: categoriesResult.data ?? [],
      products: productsResult.data ?? [],
      optionGroups: (optionGroupsResult.data ?? []).map((g) => ({
        ...g,
        product_option_items: (g.product_option_items as ProductOptionItem[] | null) ?? [],
      })),
    });

    return {
      available: true,
      store,
      categories,
      deliveryZones: (zonesResult.data ?? []).map((z) => ({ id: z.id, name: z.name, fee: Number(z.fee) })),
    };
  },
);
