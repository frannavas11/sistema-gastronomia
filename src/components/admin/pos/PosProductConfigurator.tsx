"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronLeft, Minus, Plus } from "lucide-react";
import { formatCurrencyARS } from "@/lib/format";
import {
  OptionGroupsList,
  useOptionSelection,
} from "@/components/shared/OptionGroupsSelector";
import type { ProductWithOptions, SelectedOptionItem } from "@/types/store";

const ITEM_NOTES_MAX = 150;
const MAX_QTY = 99;
const INPUT_CLASS =
  "w-full min-h-[44px] px-3.5 py-2.5 bg-background border rounded-xl text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-brand focus:bg-surface transition-colors";

/** Panel interno para configurar un producto con grupos de opciones en el POS. */
export function PosProductConfigurator({
  product,
  onCancel,
  onAdd,
}: {
  product: ProductWithOptions;
  onCancel: () => void;
  onAdd: (payload: { options: SelectedOptionItem[]; quantity: number; notes: string }) => void;
}) {
  const titleId = useId();
  const notesId = useId();
  const firstRef = useRef<HTMLButtonElement>(null);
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

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  const handleAdd = () => {
    if (!isValid) return;
    onAdd({ options: buildSelectedOptions(), quantity, notes: notes.trim() });
  };

  return (
    <section
      aria-labelledby={titleId}
      className="absolute inset-0 z-10 flex flex-col bg-surface animate-fade"
    >
      <header className="shrink-0 flex items-center gap-2 px-3 sm:px-5 py-3 border-b border-border">
        <button
          ref={firstRef}
          type="button"
          onClick={onCancel}
          aria-label="Volver al catálogo"
          className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-surface-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <p className="eyebrow text-brand-fg tabular-nums">{formatCurrencyARS(product.base_price)}</p>
          <h3 id={titleId} className="font-serif text-xl text-text-primary truncate">
            {product.name}
          </h3>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-5 py-4 max-w-2xl w-full mx-auto space-y-6">
        <OptionGroupsList
          groups={visibleGroups}
          selection={selection}
          onToggle={toggleOption}
          namePrefix="pos-group"
          compact
        />

        <div>
          <label htmlFor={notesId} className="block text-xs font-medium text-text-secondary mb-1">
            Aclaración del ítem (opcional)
          </label>
          <textarea
            id={notesId}
            rows={2}
            maxLength={ITEM_NOTES_MAX}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Sin cebolla, bien cocido…"
            className={`${INPUT_CLASS} border-border resize-none`}
          />
          <span className="block text-right text-[11px] text-text-tertiary tabular-nums">
            {notes.length}/{ITEM_NOTES_MAX}
          </span>
        </div>
      </div>

      <footer className="shrink-0 border-t border-border bg-surface p-3 sm:p-4 safe-bottom">
        <div className="max-w-2xl mx-auto">
          {!isValid && (
            <p className="text-xs text-brand-fg mb-2 text-center">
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
                className="w-11 h-11 rounded-full flex items-center justify-center text-text-primary hover:bg-surface-2 disabled:opacity-30 transition-colors"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="w-7 text-center font-semibold tabular-nums" aria-live="polite">
                {quantity}
              </span>
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.min(MAX_QTY, q + 1))}
                aria-label="Sumar uno"
                className="w-11 h-11 rounded-full flex items-center justify-center text-text-primary hover:bg-surface-2 transition-colors"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={handleAdd}
              disabled={!isValid}
              className="flex-1 min-h-[52px] px-5 rounded-full bg-brand text-brand-contrast font-semibold text-sm flex items-center justify-between hover:bg-brand-dark disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              <span>Agregar</span>
              <span className="font-serif text-base tabular-nums">
                {formatCurrencyARS(unitPrice * quantity)}
              </span>
            </button>
          </div>
        </div>
      </footer>
    </section>
  );
}
