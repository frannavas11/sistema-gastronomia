"use server";

import {
  assertValidPrice,
  nextDisplayOrder,
  normalizeImageUrl,
  ownerAction,
  removeStoredImage,
} from "./_shared";

export async function createCategory(storeId: string, name: string) {
  return ownerAction(storeId, ["/admin/menu"], async ({ db }) => {
    const cleanName = typeof name === "string" ? name.trim() : "";
    if (!cleanName) throw new Error("El nombre de la categoría es obligatorio.");
    if (cleanName.length > 60) throw new Error("El nombre de la categoría es demasiado largo.");

    const { data: category, error } = await db
      .from("categories")
      .insert({
        store_id: storeId,
        name: cleanName,
        is_active: true,
        display_order: await nextDisplayOrder(db, "categories", storeId),
      })
      .select()
      .single();
    if (error) throw new Error(`Error al crear categoría: ${error.message}`);
    return { category };
  });
}

/** Actualiza el nombre de una categoría. */
export async function updateCategory(storeId: string, categoryId: string, name: string) {
  return ownerAction(storeId, ["/admin/menu"], async ({ db }) => {
    const cleanName = typeof name === "string" ? name.trim() : "";
    if (!cleanName) throw new Error("El nombre de la categoría es obligatorio.");
    if (cleanName.length > 60) throw new Error("El nombre de la categoría es demasiado largo.");

    const { data: category, error } = await db
      .from("categories")
      .update({ name: cleanName })
      .eq("id", categoryId)
      .eq("store_id", storeId)
      .select()
      .single();
    if (error) throw new Error(`Error al actualizar categoría: ${error.message}`);
    return { category };
  });
}

/** Elimina una categoría del menú (solo si no contiene productos). */
export async function deleteCategory(storeId: string, categoryId: string) {
  return ownerAction(storeId, ["/admin/menu"], async ({ db }) => {
    const { count, error: countError } = await db
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("category_id", categoryId)
      .eq("store_id", storeId);
    if (countError) {
      throw new Error(`Error al verificar productos de la categoría: ${countError.message}`);
    }
    if (count && count > 0) {
      throw new Error(
        `No podés eliminar esta categoría porque contiene ${count} producto(s). Reubicá o eliminá los productos primero.`,
      );
    }

    const { error } = await db
      .from("categories")
      .delete()
      .eq("id", categoryId)
      .eq("store_id", storeId);
    if (error) throw new Error(`Error al eliminar categoría: ${error.message}`);
    return {};
  });
}

export async function createProduct(payload: {
  storeId: string;
  categoryId: string;
  name: string;
  description?: string;
  basePrice: number;
  imageUrl?: string;
}) {
  return ownerAction(payload.storeId, ["/admin/menu"], async ({ db }) => {
    const name = typeof payload.name === "string" ? payload.name.trim() : "";
    if (!name) throw new Error("El nombre del producto es obligatorio.");
    if (name.length > 80) throw new Error("El nombre del producto es demasiado largo.");
    assertValidPrice(payload.basePrice, "El precio base debe ser un valor positivo.");

    const { data: category } = await db
      .from("categories")
      .select("id")
      .eq("id", payload.categoryId)
      .eq("store_id", payload.storeId)
      .maybeSingle();
    if (!category) throw new Error("La categoría seleccionada no pertenece a este comercio.");

    const { data: product, error } = await db
      .from("products")
      .insert({
        store_id: payload.storeId,
        category_id: payload.categoryId,
        name,
        description: payload.description?.trim().slice(0, 300) || null,
        base_price: payload.basePrice,
        image_url: normalizeImageUrl(payload.imageUrl),
        is_active: true,
        is_available: true,
        display_order: await nextDisplayOrder(db, "products", payload.storeId),
      })
      .select()
      .single();
    if (error) throw new Error(`Error al crear producto: ${error.message}`);
    return { product };
  });
}

export async function updateProduct(payload: {
  productId: string;
  storeId: string;
  categoryId: string;
  name: string;
  description?: string | null;
  basePrice: number;
  imageUrl?: string | null;
}) {
  return ownerAction(payload.storeId, ["/admin/menu"], async ({ db }) => {
    if (!payload.productId) throw new Error("ID de producto no especificado.");
    const name = typeof payload.name === "string" ? payload.name.trim() : "";
    if (!name) throw new Error("El nombre del producto es obligatorio.");
    if (name.length > 80) throw new Error("El nombre del producto es demasiado largo.");
    assertValidPrice(payload.basePrice, "El precio base debe ser un valor positivo.");

    const { data: category } = await db
      .from("categories")
      .select("id")
      .eq("id", payload.categoryId)
      .eq("store_id", payload.storeId)
      .maybeSingle();
    if (!category) throw new Error("La categoría seleccionada no pertenece a este comercio.");

    const { data: prevProd } = await db
      .from("products")
      .select("image_url")
      .eq("id", payload.productId)
      .eq("store_id", payload.storeId)
      .maybeSingle();

    const normalizedImage = normalizeImageUrl(payload.imageUrl);

    const { data: product, error } = await db
      .from("products")
      .update({
        category_id: payload.categoryId,
        name,
        description: payload.description?.trim().slice(0, 300) || null,
        base_price: payload.basePrice,
        image_url: normalizedImage,
      })
      .eq("id", payload.productId)
      .eq("store_id", payload.storeId)
      .select()
      .single();

    if (error) throw new Error(`Error al actualizar producto: ${error.message}`);
    if (prevProd?.image_url && prevProd.image_url !== normalizedImage) {
      await removeStoredImage(db, payload.storeId, prevProd.image_url);
    }
    return { product };
  });
}

/** Elimina un producto del local y limpia su imagen en Storage. */
export async function deleteProduct(productId: string, storeId: string) {
  return ownerAction(storeId, ["/admin/menu"], async ({ db }) => {
    if (!productId) throw new Error("ID de producto no especificado.");
    const { data: deleted, error } = await db
      .from("products")
      .delete()
      .eq("id", productId)
      .eq("store_id", storeId)
      .select("id, image_url")
      .maybeSingle();

    if (error) throw new Error(`Error al eliminar producto: ${error.message}`);
    if (!deleted) throw new Error("Producto no encontrado.");
    await removeStoredImage(db, storeId, deleted.image_url);
    return {};
  });
}

export async function toggleProductAvailability(
  productId: string,
  storeId: string,
  newIsAvailable: boolean,
) {
  return ownerAction(storeId, ["/admin/menu"], async ({ db }) => {
    const { error } = await db
      .from("products")
      .update({ is_available: newIsAvailable })
      .eq("id", productId)
      .eq("store_id", storeId);
    if (error) throw new Error(`Error al actualizar disponibilidad: ${error.message}`);
    return { is_available: newIsAvailable };
  });
}

export async function updateProductBasePrice(productId: string, storeId: string, newPrice: number) {
  return ownerAction(storeId, ["/admin/menu"], async ({ db }) => {
    assertValidPrice(newPrice, "El precio ingresado no es válido.");
    const { error } = await db
      .from("products")
      .update({ base_price: newPrice })
      .eq("id", productId)
      .eq("store_id", storeId);
    if (error) throw new Error(`Error al actualizar precio: ${error.message}`);
    return { base_price: newPrice };
  });
}
