"use client";

import type { RefObject } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import { formatCurrencyARS } from "@/lib/format";
import type { CategoryWithProducts, ProductWithOptions } from "@/types/store";

const INPUT_CLASS =
  "w-full min-h-[44px] px-3.5 py-2.5 bg-background border rounded-xl text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-brand focus:bg-surface transition-colors";

interface PosCatalogPanelProps {
  catalog: CategoryWithProducts[];
  products: ProductWithOptions[];
  query: string;
  onQueryChange: (value: string) => void;
  categoryId: string;
  onCategoryChange: (id: string) => void;
  qtyByProduct: Map<string, number>;
  onProductTap: (product: ProductWithOptions) => void;
  searchRef: RefObject<HTMLInputElement | null>;
}

export function PosCatalogPanel({
  catalog,
  products,
  query,
  onQueryChange,
  categoryId,
  onCategoryChange,
  qtyByProduct,
  onProductTap,
  searchRef,
}: PosCatalogPanelProps) {
  return (
    <section aria-label="Catálogo" className="lg:overflow-y-auto lg:border-r lg:border-border">
      <div className="sticky top-0 z-[1] bg-surface px-4 sm:px-6 pt-4 pb-3 space-y-3 border-b border-border/60">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary pointer-events-none" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Buscar producto…"
            aria-label="Buscar producto"
            className={`${INPUT_CLASS} border-border pl-9`}
          />
        </div>
        <div className="flex gap-2 overflow-x-auto -mx-1 px-1 pb-1" role="group" aria-label="Categorías">
          {[{ id: "all", name: "Todas" }, ...catalog.map(({ id, name }) => ({ id, name }))].map(
            (cat) => {
              const active = cat.id === categoryId;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onCategoryChange(cat.id)}
                  className={`shrink-0 min-h-[40px] px-3.5 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                    active
                      ? "bg-brand border-brand text-brand-contrast"
                      : "bg-background border-border text-text-secondary hover:text-text-primary hover:border-border-strong"
                  }`}
                >
                  {cat.name}
                </button>
              );
            },
          )}
        </div>
      </div>

      <div className="px-4 sm:px-6 py-4">
        {catalog.length === 0 ? (
          <p className="py-10 text-center font-serif italic text-text-secondary">
            No hay productos disponibles. Activá productos en el menú para cargarlos acá.
          </p>
        ) : products.length === 0 ? (
          <p className="py-10 text-center font-serif italic text-text-secondary">
            No encontramos productos con “{query}”.
          </p>
        ) : (
          <ul className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
            {products.map((product) => {
              const hasOptions = product.option_groups.some((g) => g.items.length > 0);
              const inCart = qtyByProduct.get(product.id) ?? 0;
              return (
                <li key={product.id}>
                  <button
                    type="button"
                    onClick={() => onProductTap(product)}
                    className={`relative w-full h-full min-h-[84px] text-left rounded-2xl border p-3 flex flex-col justify-between gap-2 transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                      inCart > 0
                        ? "border-brand bg-brand-light"
                        : "border-border bg-background hover:border-border-strong hover:bg-surface-2"
                    }`}
                  >
                    <span className="text-sm font-medium text-text-primary leading-snug line-clamp-2 pr-6">
                      {product.name}
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm tabular-nums text-text-secondary">
                        {formatCurrencyARS(product.base_price)}
                      </span>
                      {hasOptions && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-brand-fg">
                          <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                          Opciones
                        </span>
                      )}
                    </span>
                    {inCart > 0 && (
                      <span
                        className="absolute top-2 right-2 min-w-[22px] h-[22px] px-1 rounded-full bg-brand text-brand-contrast text-[11px] font-bold tabular-nums flex items-center justify-center"
                        aria-label={`${inCart} en el pedido`}
                      >
                        {inCart}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
