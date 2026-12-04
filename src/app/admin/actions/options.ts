"use server";

import {
  assertGroupInStore,
  assertOptionItemInStore,
  assertValidPrice,
  ownerAction,
} from "./_shared";

export async function getProductOptionGroups(storeId: string, productId: string) {
  const result = await ownerAction(storeId, [], async ({ db }) => {
    const { data: groups, error } = await db
      .from("product_option_groups")
      .select(
        "id, name, is_required, max_selectable, product_id, store_id, product_option_items (id, name, price, is_available, group_id)",
      )
      .eq("store_id", storeId)
      .eq("product_id", productId);
    if (error) throw new Error(`Error al cargar opciones: ${error.message}`);

    return {
      groups: (groups ?? []).map((g) => ({
        id: g.id,
        name: g.name,
        is_required: Boolean(g.is_required),
        max_selectable: g.max_selectable,
        product_id: g.product_id,
        store_id: g.store_id,
        items: (g.product_option_items ?? []).map((item) => ({
          id: item.id,
          name: item.name,
          price: item.price ?? 0,
          is_available: item.is_available ?? true,
          group_id: item.group_id,
        })),
      })),
    };
  });
  return result.success ? result : { ...result, groups: [] };
}

export async function createOptionGroup(payload: {
  storeId: string;
  productId: string;
  name: string;
  isRequired: boolean;
  maxSelectable: number | null;
}) {
  return ownerAction(payload.storeId, ["/admin/menu"], async ({ db }) => {
    const name = typeof payload.name === "string" ? payload.name.trim() : "";
    if (!name) throw new Error("El nombre del grupo de opciones es obligatorio.");
    if (name.length > 80) throw new Error("El nombre del grupo no puede superar los 80 caracteres.");
    if (
      payload.maxSelectable !== null &&
      (!Number.isInteger(payload.maxSelectable) || payload.maxSelectable < 1)
    ) {
      throw new Error("El máximo de opciones debe ser un número entero positivo.");
    }

    const { data: product } = await db
      .from("products")
      .select("id")
      .eq("id", payload.productId)
      .eq("store_id", payload.storeId)
      .maybeSingle();
    if (!product) throw new Error("El producto no pertenece a este comercio.");

    const { data: group, error } = await db
      .from("product_option_groups")
      .insert({
        store_id: payload.storeId,
        product_id: payload.productId,
        name,
        is_required: payload.isRequired,
        max_selectable: payload.maxSelectable,
      })
      .select()
      .single();
    if (error) throw new Error(`Error al crear grupo: ${error.message}`);
    return { group };
  });
}

/** Elimina un grupo de opciones y todos sus ítems relacionados. */
export async function deleteOptionGroup(payload: { storeId: string; groupId: string }) {
  return ownerAction(payload.storeId, ["/admin/menu"], async ({ db }) => {
    await assertGroupInStore(db, payload.groupId, payload.storeId);

    const { error: itemsError } = await db
      .from("product_option_items")
      .delete()
      .eq("group_id", payload.groupId);
    if (itemsError) throw new Error(`Error al eliminar las opciones: ${itemsError.message}`);

    const { error } = await db
      .from("product_option_groups")
      .delete()
      .eq("id", payload.groupId)
      .eq("store_id", payload.storeId);
    if (error) throw new Error(`Error al eliminar grupo: ${error.message}`);
    return {};
  });
}

export async function createOptionItem(payload: {
  storeId: string;
  groupId: string;
  name: string;
  price: number;
}) {
  return ownerAction(payload.storeId, ["/admin/menu"], async ({ db }) => {
    const name = typeof payload.name === "string" ? payload.name.trim() : "";
    if (!name) throw new Error("El nombre de la opción es obligatorio.");
    if (name.length > 80) throw new Error("El nombre de la opción no puede superar los 80 caracteres.");
    assertValidPrice(payload.price, "El precio de la opción no puede ser negativo.");
    await assertGroupInStore(db, payload.groupId, payload.storeId);

    const { data: item, error } = await db
      .from("product_option_items")
      .insert({ group_id: payload.groupId, name, price: payload.price, is_available: true })
      .select()
      .single();
    if (error) throw new Error(`Error al crear opción: ${error.message}`);
    return { item };
  });
}

export async function deleteOptionItem(payload: { storeId: string; itemId: string }) {
  return ownerAction(payload.storeId, ["/admin/menu"], async ({ db }) => {
    await assertOptionItemInStore(db, payload.itemId, payload.storeId);
    const { error } = await db.from("product_option_items").delete().eq("id", payload.itemId);
    if (error) throw new Error(`Error al eliminar opción: ${error.message}`);
    return {};
  });
}

export async function toggleOptionItemAvailability(payload: {
  storeId: string;
  itemId: string;
  newIsAvailable: boolean;
}) {
  return ownerAction(payload.storeId, ["/admin/menu"], async ({ db }) => {
    await assertOptionItemInStore(db, payload.itemId, payload.storeId);
    const { error } = await db
      .from("product_option_items")
      .update({ is_available: payload.newIsAvailable })
      .eq("id", payload.itemId);
    if (error) throw new Error(`Error al actualizar disponibilidad: ${error.message}`);
    return { is_available: payload.newIsAvailable };
  });
}
