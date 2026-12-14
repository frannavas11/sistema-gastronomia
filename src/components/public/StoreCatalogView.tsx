"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, UtensilsCrossed, X } from "lucide-react";
import { toast } from "sonner";
import type {
  Store,
  CategoryWithProducts,
  ProductWithOptions,
  ConfiguredItemPayload,
} from "@/types/store";
import { reconcileCart } from "@/lib/cart";
import type { DeliveryZone } from "@/lib/deliveryZones";
import { normalizeSearch } from "@/lib/format";
import { useCart } from "@/lib/store/useCartStore";
import { CategoryPills } from "./CategoryPills";
import { ProductCard } from "./ProductCard";
import { VariantModal } from "./VariantModal";
import { FloatingCartBar } from "./FloatingCartBar";
import { CheckoutModal } from "./CheckoutModal";

interface StoreCatalogViewProps {
  store: Store;
  categories: CategoryWithProducts[];
  deliveryZones: DeliveryZone[];
}

export function StoreCatalogView({ store, categories, deliveryZones }: StoreCatalogViewProps) {
  const cart = useCart(store.slug);
  const [selectedProduct, setSelectedProduct] = useState<ProductWithOptions | null>(null);
  const [isVariantModalOpen, setIsVariantModalOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  /** Cambia en cada apertura: el modal arranca limpio aunque sea el mismo producto. */
  const [openCount, setOpenCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");

  // El carrito queda guardado en el dispositivo: se pone al día con la carta vigente
  const { hasHydrated, items: cartItems, replaceItems } = cart;
  useEffect(() => {
    if (!hasHydrated) return;
    const { items, removed, repriced } = reconcileCart(cartItems, categories);
    if (items === cartItems) return;
    replaceItems(items);
    if (removed.length > 0) {
      toast.warning("Actualizamos tu pedido", {
        id: "cart-sync",
        description: `Ya no está disponible: ${[...new Set(removed)].join(", ")}.`,
      });
    } else if (repriced) {
      toast.warning("Actualizamos tu pedido", {
        id: "cart-sync",
        description: "Algunos precios cambiaron desde que lo armaste.",
      });
    }
  }, [hasHydrated, cartItems, categories, replaceItems]);

  const hasCartItems = cart.hasHydrated && cart.totalItems > 0;
  const activeCategories = useMemo(
    () => categories.filter((cat) => cat.products.length > 0),
    [categories],
  );

  const normalizedQuery = normalizeSearch(searchQuery);
  const visibleCategories = useMemo(() => {
    if (!normalizedQuery) return activeCategories;
    return activeCategories
      .map((cat) => ({
        ...cat,
        products: cat.products.filter((p) =>
          normalizeSearch(`${p.name} ${p.description ?? ""}`).includes(normalizedQuery),
        ),
      }))
      .filter((cat) => cat.products.length > 0);
  }, [activeCategories, normalizedQuery]);

  const qtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    if (!cart.hasHydrated) return map;
    for (const item of cart.items) {
      map.set(item.product_id, (map.get(item.product_id) ?? 0) + item.quantity);
    }
    return map;
  }, [cart.hasHydrated, cart.items]);

  const addToCart = (payload: ConfiguredItemPayload) => {
    cart.addItem(payload);
    toast.success(`${payload.quantity}× ${payload.product.name}`, {
      description: "Agregado a tu pedido",
    });
  };

  const openProduct = (product: ProductWithOptions) => {
    setSelectedProduct(product);
    setOpenCount((n) => n + 1);
    setIsVariantModalOpen(true);
  };

  const quickAdd = (product: ProductWithOptions) =>
    addToCart({
      product,
      quantity: 1,
      selected_options: [],
      notes: "",
      unit_price: product.base_price,
      subtotal: product.base_price,
    });

  return (
    <>
      <CategoryPills categories={visibleCategories.map(({ id, name }) => ({ id, name }))} />

      <main
        className={`max-w-2xl mx-auto px-5 pt-8 space-y-12 transition-[padding] duration-200 ease-out ${
          hasCartItems ? "pb-36" : "pb-16"
        }`}
      >
        {activeCategories.length > 0 && (
          <div className="relative">
            <Search
              className="w-4 h-4 text-text-tertiary absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar un plato, bebida o ingrediente…"
              aria-label="Buscar en la carta"
              className="w-full min-h-[48px] pl-11 pr-10 rounded-full border border-border bg-surface text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-brand transition-colors duration-200 ease-out"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Limpiar búsqueda"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-surface-2 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {activeCategories.length === 0 ? (
          <div className="text-center py-16 px-6 max-w-md mx-auto animate-rise">
            <div className="w-16 h-16 rounded-full bg-brand-light mx-auto flex items-center justify-center text-brand-fg mb-5">
              <UtensilsCrossed className="w-7 h-7" />
            </div>
            <p className="eyebrow text-brand-fg">En la cocina</p>
            <h2 className="mt-2 font-serif text-3xl text-text-primary">La carta se está actualizando</h2>
            <p className="mt-2 font-serif italic text-text-secondary leading-relaxed">
              El local está renovando sus platos y precios. Volvé en unos minutos.
            </p>
          </div>
        ) : visibleCategories.length === 0 ? (
          <div className="text-center py-12 px-6 max-w-md mx-auto animate-fade">
            <p className="font-serif text-2xl text-text-primary">No encontramos &ldquo;{searchQuery}&rdquo;</p>
            <p className="mt-1.5 text-sm text-text-secondary">
              Probá con otra palabra o recorré las categorías de la carta.
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="mt-4 min-h-[44px] px-5 rounded-full border border-border bg-surface text-xs font-semibold text-text-primary hover:border-border-strong transition-colors"
            >
              Ver toda la carta
            </button>
          </div>
        ) : (
          visibleCategories.map((category, index) => (
            <section
              key={category.id}
              id={`cat-${category.id}`}
              className="scroll-mt-20 animate-rise"
              style={{ animationDelay: `${Math.min(index, 4) * 70}ms` }}
            >
              <header className="mb-2">
                <div>
                  <h2 className="font-serif text-3xl sm:text-4xl leading-tight text-text-primary tracking-tight">
                    {category.name}
                  </h2>
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <div className="rule-double flex-1" />
                  <span className="eyebrow text-text-tertiary">
                    {category.products.length} {category.products.length === 1 ? "plato" : "platos"}
                  </span>
                </div>
              </header>

              <div className="divide-y divide-border/70">
                {category.products.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    cartQuantity={qtyByProduct.get(product.id) ?? 0}
                    onSelect={openProduct}
                    onQuickAdd={quickAdd}
                  />
                ))}
              </div>
            </section>
          ))
        )}

        {activeCategories.length > 0 && (
          <footer className="pt-4 text-center text-text-tertiary">
            <p className="font-serif italic text-lg">✦ Buen provecho ✦</p>
            <p className="eyebrow mt-2">{store.name}</p>
          </footer>
        )}
      </main>

      {selectedProduct && (
        <VariantModal
          key={openCount}
          product={selectedProduct}
          isOpen={isVariantModalOpen}
          onClose={() => setIsVariantModalOpen(false)}
          onConfirm={addToCart}
        />
      )}

      <FloatingCartBar
        totalItems={cart.totalItems}
        subtotal={cart.subtotal}
        isVisible={hasCartItems && !isCheckoutOpen}
        onOpenCheckout={() => setIsCheckoutOpen(true)}
      />

      <CheckoutModal
        store={store}
        deliveryZones={deliveryZones}
        items={cart.items}
        subtotal={cart.subtotal}
        isOpen={isCheckoutOpen}
        onClose={() => setIsCheckoutOpen(false)}
        onUpdateQuantity={cart.updateQuantity}
        onRemoveItem={cart.removeItem}
        onOrderPlaced={cart.clearCart}
      />
    </>
  );
}
