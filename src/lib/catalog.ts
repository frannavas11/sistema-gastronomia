import type {
  Category,
  CategoryWithProducts,
  Product,
  ProductOptionGroup,
  ProductOptionGroupWithItems,
  ProductOptionItem,
  ProductWithOptions,
} from "@/types/store";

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

type RawOptionGroup = ProductOptionGroup & {
  product_option_items?: ProductOptionItem[] | null;
};

/**
 * Arma el árbol de categorías -> productos -> grupos de opciones disponibles.
 * Usado por la carta pública (`onlySellable: false`, marca sin stock) y por el POS
 * (`onlySellable: true`, oculta productos no vendibles y categorías vacías).
 */
export function buildCatalogTree(params: {
  storeId: string;
  categories: Category[];
  products: Product[];
  optionGroups: RawOptionGroup[];
  onlySellable?: boolean;
}): CategoryWithProducts[] {
  const { storeId, categories, products, optionGroups, onlySellable = false } = params;

  const optionGroupsByProduct = new Map<string, ProductOptionGroupWithItems[]>();
  for (const group of optionGroups) {
    const { product_option_items, ...groupFields } = group;
    const items = (product_option_items ?? []).filter((item) => item.is_available !== false);
    const existing = optionGroupsByProduct.get(group.product_id) ?? [];
    existing.push({ ...groupFields, items });
    optionGroupsByProduct.set(group.product_id, existing);
  }

  const categoryMap = new Map<string, CategoryWithProducts>();
  for (const cat of categories) {
    categoryMap.set(cat.id, { ...cat, products: [] });
  }

  const uncategorized: ProductWithOptions[] = [];
  for (const prod of products) {
    const { optionGroups: resolved, isSellable } = resolveOptionGroups(
      optionGroupsByProduct.get(prod.id) ?? [],
    );
    if (onlySellable && !isSellable) continue;
    const productWithOptions: ProductWithOptions = {
      ...prod,
      is_available: isSellable ? prod.is_available : false,
      option_groups: resolved,
    };

    const category = categoryMap.get(prod.category_id);
    if (category) category.products.push(productWithOptions);
    else uncategorized.push(productWithOptions);
  }

  const list = Array.from(categoryMap.values());
  const result = onlySellable ? list.filter((cat) => cat.products.length > 0) : list;

  if (uncategorized.length > 0) {
    result.push({
      id: "uncategorized",
      store_id: storeId,
      name: "Otros",
      display_order: 9999,
      is_active: true,
      created_at: null,
      products: uncategorized,
    });
  }

  return result;
}
