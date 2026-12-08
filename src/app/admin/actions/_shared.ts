import "server-only";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { MAX_MONETARY_AMOUNT } from "@/lib/orders/pricing";
import { parseImageUrl } from "@/lib/image";

export type ServiceClient = ReturnType<typeof createServiceClient>;
export type ActionResult<T extends object = object> =
  | ({ success: true } & T)
  | { success: false; error: string };

export { DEFAULT_STORE_PRIMARY as DEFAULT_PRIMARY } from "@/lib/theme";

/**
 * Valida que la sesión actual pertenezca a un usuario autenticado
 * y que el comercio objetivo le pertenezca.
 */
async function verifyStoreOwnership(storeId: string) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error("No autenticado. Por favor iniciá sesión.");
  }

  const { data: store, error: storeError } = await supabase
    .from("stores")
    .select("id, slug, owner_id")
    .eq("id", storeId)
    .single();

  if (storeError || !store) {
    throw new Error("Comercio no encontrado.");
  }

  if (store.owner_id !== user.id) {
    throw new Error("No tenés permisos para administrar este comercio.");
  }

  return store;
}

/**
 * Envoltorio común de todas las acciones del panel: verifica la propiedad del local,
 * entrega un cliente service_role, revalida las rutas afectadas y normaliza los errores.
 */
export async function ownerAction<T extends object>(
  storeId: string,
  revalidate: string[],
  run: (ctx: { db: ServiceClient; store: { id: string; slug: string } }) => Promise<T>,
): Promise<ActionResult<T>> {
  try {
    if (!storeId || typeof storeId !== "string") {
      throw new Error("ID de comercio no especificado.");
    }
    const store = await verifyStoreOwnership(storeId);
    const result = await run({ db: createServiceClient(), store });
    for (const path of revalidate) revalidatePath(path);
    revalidatePath(`/${store.slug}`);
    return { success: true, ...result };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error desconocido",
    };
  }
}

export function assertValidPrice(value: number, message: string) {
  if (!Number.isFinite(value) || value < 0 || value > MAX_MONETARY_AMOUNT) {
    throw new Error(message);
  }
}

/** Borra de Supabase Storage una imagen previa del mismo local (best-effort). */
export async function removeStoredImage(
  db: ServiceClient,
  storeId: string,
  url: string | null | undefined,
) {
  if (!url) return;
  const marker = `/storage/v1/object/public/store-assets/${storeId}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return;
  const fileName = url.slice(idx + marker.length).split(/[?#]/)[0];
  // Las subidas son siempre `${storeId}/<archivo>`: un solo segmento, sin rutas ni codificación
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(fileName) || fileName.includes("..")) return;
  const path = `${storeId}/${fileName}`;
  await db.storage.from("store-assets").remove([path]).catch(() => {});
}

/**
 * Las imágenes se renderizan con next/image, que lanza un error (y rompe la carta entera)
 * si el host no está en `images.remotePatterns`. Sólo se aceptan URLs https de esos hosts.
 */
export function normalizeImageUrl(url: string | null | undefined): string | null {
  const trimmed = url?.trim();
  if (!trimmed) return null;
  const parsed = parseImageUrl(trimmed);
  if (!parsed) {
    throw new Error(
      "Por ahora sólo se aceptan imágenes subidas desde el panel (o de images.unsplash.com).",
    );
  }
  return parsed;
}

/** Siguiente display_order para que lo nuevo quede al final. */
export async function nextDisplayOrder(
  db: ServiceClient,
  table: "categories" | "products",
  storeId: string,
) {
  const { data } = await db
    .from(table)
    .select("display_order")
    .eq("store_id", storeId)
    .order("display_order", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();
  return (data?.display_order ?? 0) + 10;
}

/** Verifica que un grupo de opciones pertenezca al local. */
export async function assertGroupInStore(db: ServiceClient, groupId: string, storeId: string) {
  const { data } = await db
    .from("product_option_groups")
    .select("id")
    .eq("id", groupId)
    .eq("store_id", storeId)
    .maybeSingle();
  if (!data) throw new Error("El grupo no pertenece a este comercio.");
}

/** Verifica que una opción pertenezca al local a través de su grupo. */
export async function assertOptionItemInStore(db: ServiceClient, itemId: string, storeId: string) {
  const { data: item } = await db
    .from("product_option_items")
    .select("id, product_option_groups!inner(store_id)")
    .eq("id", itemId)
    .maybeSingle();
  const itemStoreId = (item?.product_option_groups as { store_id?: string } | null)?.store_id;
  if (!item || itemStoreId !== storeId) {
    throw new Error("La opción no existe o no pertenece a este comercio.");
  }
}
