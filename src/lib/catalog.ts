import type { ProductOptionGroupWithItems } from "@/types/store";

/**
 * Regla única para grupos sin opciones disponibles (carta y mostrador):
 * el grupo vacío no se muestra y, si era obligatorio, el producto no se puede vender
 * (el servidor rechazaría el pedido en `priceOrderItems`).
 */
export function resolveOptionGroups(groups: ProductOptionGroupWithItems[]): {
  optionGroups: ProductOptionGroupWithItems[];
  isSellable: boolean;
} {
  return {
    optionGroups: groups.filter((group) => group.items.length > 0),
    isSellable: !groups.some((group) => group.is_required && group.items.length === 0),
  };
}
