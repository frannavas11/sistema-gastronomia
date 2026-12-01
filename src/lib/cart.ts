import type { CartItem, CategoryWithProducts, ProductWithOptions } from "@/types/store";

/** El servidor rechaza más de 100 unidades por línea (MAX_ITEM_QUANTITY en pricing.ts). */
export const MAX_CART_QUANTITY = 99;

/**
 * Pone el carrito guardado al día con la carta: actualiza nombres y precios, y quita lo que ya
 * no se puede pedir. Devuelve los mismos `items` si no hubo cambios.
 */
export function reconcileCart(
  items: CartItem[],
  categories: CategoryWithProducts[],
): { items: CartItem[]; removed: string[]; repriced: boolean } {
  const products = new Map<string, ProductWithOptions>();
  for (const category of categories) {
    for (const product of category.products) products.set(product.id, product);
  }

  const removed: string[] = [];
  let repriced = false;
  let changed = false;
  const next: CartItem[] = [];

  for (const item of items) {
    const product = products.get(item.product_id);
    const updated = product ? refreshItem(item, product) : null;
    if (!updated) {
      removed.push(item.product_name);
      changed = true;
      continue;
    }
    if (updated.unit_price !== item.unit_price) repriced = true;
    if (JSON.stringify(updated) !== JSON.stringify(item)) changed = true;
    next.push(updated);
  }

  return { items: changed ? next : items, removed, repriced };
}

/** Ítem con los datos vigentes, o null si el servidor lo rechazaría. */
function refreshItem(item: CartItem, product: ProductWithOptions): CartItem | null {
  if (product.is_available === false) return null;

  const options: CartItem["selected_options"] = [];
  for (const selected of item.selected_options) {
    const group = product.option_groups.find((g) => g.items.some((o) => o.id === selected.id));
    const option = group?.items.find((o) => o.id === selected.id);
    if (!group || !option) return null;
    options.push({
      ...selected,
      name: option.name,
      price: option.price ?? 0,
      group_id: group.id,
      group_name: group.name,
    });
  }

  for (const group of product.option_groups) {
    const count = options.filter((o) => o.group_id === group.id).length;
    if (group.is_required && count === 0) return null;
    if (group.max_selectable && count > group.max_selectable) return null;
  }

  const unitPrice = product.base_price + options.reduce((sum, o) => sum + o.price, 0);
  const quantity = Math.min(item.quantity, MAX_CART_QUANTITY);
  return {
    ...item,
    product_name: product.name,
    base_price: product.base_price,
    unit_price: unitPrice,
    quantity,
    selected_options: options,
    subtotal: unitPrice * quantity,
  };
}
