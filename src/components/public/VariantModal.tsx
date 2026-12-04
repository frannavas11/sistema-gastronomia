"use client";

import { useState } from "react";
import Image from "next/image";
import { Drawer } from "vaul";
import { X, Minus, Plus } from "lucide-react";
import { formatCurrencyARS } from "@/lib/format";
import {
  OptionGroupsList,
  useOptionSelection,
} from "@/components/shared/OptionGroupsSelector";
import type { ProductWithOptions, ConfiguredItemPayload } from "@/types/store";

interface VariantModalProps {
  product: ProductWithOptions;
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (payload: ConfiguredItemPayload) => void;
}

const NOTES_MAX = 150;

export function VariantModal({ product, isOpen, onClose, onConfirm }: VariantModalProps) {
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const {
    visibleGroups,
    selection,
    missingRequired,
    isValid,
    unitPrice,
    toggleOption,
    buildSelectedOptions,
  } = useOptionSelection(product);

  const subtotal = unitPrice * quantity;

  const handleConfirm = () => {
    if (!isValid) return;
    onConfirm({
      product,
      quantity,
      selected_options: buildSelectedOptions(),
      notes: notes.trim(),
      unit_price: unitPrice,
      subtotal,
    });
    onClose();
  };

  return (
    <Drawer.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50" />
        <Drawer.Content className="fixed bottom-0 inset-x-0 z-50 max-w-lg mx-auto max-h-[94vh] flex flex-col rounded-t-[2rem] bg-surface shadow-2xl overflow-hidden focus:outline-none">
          {/* Cabecera con foto a sangre o franja de color */}
          <div className="relative shrink-0">
            {product.image_url ? (
              <div className="relative h-56 sm:h-64 bg-surface-2">
                <Image
                  src={product.image_url}
                  alt={product.name}
                  fill
                  priority
                  className="object-cover"
                  sizes="(max-width: 640px) 100vw, 512px"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-surface via-transparent to-black/20" />
              </div>
            ) : (
              <div className="h-20 bg-brand-light" />
            )}
            <div className="absolute top-3 inset-x-0 mx-auto w-10 h-1.5 rounded-full bg-white/70" />
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="absolute top-4 right-4 w-10 h-10 rounded-full bg-surface/90 backdrop-blur text-text-primary shadow-md flex items-center justify-center hover:bg-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-6 pb-6 -mt-6 relative">
            <p className="eyebrow text-brand-fg">{formatCurrencyARS(product.base_price)}</p>
            <Drawer.Title className="mt-1 font-serif text-3xl leading-tight text-text-primary text-balance">
              {product.name}
            </Drawer.Title>
            <Drawer.Description
              className={
                product.description
                  ? "mt-2 font-serif italic text-text-secondary leading-relaxed"
                  : "sr-only"
              }
            >
              {product.description || `Opciones de ${product.name}`}
            </Drawer.Description>

            <OptionGroupsList
              groups={visibleGroups}
              selection={selection}
              onToggle={toggleOption}
              namePrefix="group"
            />

            <div className="mt-8">
              <label htmlFor="product-notes" className="font-serif text-xl text-text-primary">
                ¿Alguna aclaración?
              </label>
              <textarea
                id="product-notes"
                rows={2}
                maxLength={NOTES_MAX}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Sin cebolla, salsa aparte, bien cocido…"
                className="mt-2 w-full p-3.5 rounded-2xl border border-border bg-background text-sm text-text-primary placeholder:text-text-tertiary placeholder:italic focus:outline-none focus:ring-2 focus:ring-brand focus:bg-surface resize-none transition-colors"
              />
              <span className="block text-right text-[11px] text-text-tertiary tabular-nums">
                {notes.length}/{NOTES_MAX}
              </span>
            </div>
          </div>

          <div className="shrink-0 p-4 border-t border-border bg-surface safe-bottom">
            {!isValid && (
              <p className="text-xs text-brand-fg mb-3 text-center">
                Falta elegir: {missingRequired.map((g) => g.name).join(", ")}
              </p>
            )}
            <div className="flex items-center gap-3">
              <div className="flex items-center rounded-full border border-border bg-background p-1">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  disabled={quantity <= 1}
                  aria-label="Restar uno"
                  className="w-10 h-10 rounded-full flex items-center justify-center text-text-primary hover:bg-surface-2 disabled:opacity-30 transition-colors"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-7 text-center font-semibold tabular-nums">{quantity}</span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(99, q + 1))}
                  aria-label="Sumar uno"
                  className="w-10 h-10 rounded-full flex items-center justify-center text-text-primary hover:bg-surface-2 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleConfirm}
                disabled={!isValid}
                className="flex-1 min-h-[52px] px-5 rounded-full bg-brand text-brand-contrast font-semibold text-sm flex items-center justify-between shadow-lg shadow-black/10 hover:bg-brand-dark active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed transition-[background-color,transform,opacity] duration-200 ease-out focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30"
              >
                <span>Agregar</span>
                <span className="font-serif text-base tabular-nums">{formatCurrencyARS(subtotal)}</span>
              </button>
            </div>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
