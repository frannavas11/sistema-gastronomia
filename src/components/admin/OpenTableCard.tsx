"use client";

import { useMemo } from "react";
import { HandCoins, Plus, Printer, UtensilsCrossed } from "lucide-react";
import { formatCurrencyARS, formatTimeAR } from "@/lib/format";
import { mergeTableItems, type OpenTable } from "./orderUtils";

interface OpenTableCardProps {
  table: OpenTable;
  highlighted?: boolean;
  onAddItems: (tableNumber: string) => void;
  onPrintBill: (table: OpenTable) => void;
  onCloseTable: (tableNumber: string) => void;
}

/** Tarjeta de mesa abierta: ítems unificados de todas sus comandas y total acumulado. */
export function OpenTableCard({
  table,
  highlighted = false,
  onAddItems,
  onPrintBill,
  onCloseTable,
}: OpenTableCardProps) {
  const items = useMemo(() => mergeTableItems(table.orders), [table.orders]);
  const count = table.orders.length;

  return (
    <article
      aria-label={`Mesa ${table.tableNumber}`}
      className={`relative rounded-3xl bg-surface border border-border shadow-[0_1px_0_var(--border)] overflow-hidden flex flex-col h-full transition-shadow duration-200 ${
        highlighted ? "ring-2 ring-brand ring-offset-2" : ""
      }`}
    >
      <header className="px-5 pt-5 pb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow text-text-tertiary tabular-nums">Abierta {formatTimeAR(table.openedAt)} hs</p>
          <h3 className="font-serif text-4xl leading-none mt-1 text-text-primary break-words">
            Mesa {table.tableNumber}
          </h3>
        </div>
        <span className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-brand-light text-brand-fg tabular-nums">
          <UtensilsCrossed className="w-3.5 h-3.5" aria-hidden="true" />
          {count} {count === 1 ? "comanda" : "comandas"}
        </span>
      </header>

      <div className="perforation mx-5 mb-4" />

      <ul className="px-5 space-y-3 flex-1">
        {items.map((item) => (
          <li key={item.key}>
            <div className="flex items-baseline gap-2 text-sm">
              <span className="font-semibold tabular-nums text-brand-fg">{item.quantity}×</span>
              <span className="text-text-primary">{item.product_name}</span>
              <span className="leader" aria-hidden="true" />
              <span className="tabular-nums text-text-primary">{formatCurrencyARS(item.subtotal)}</span>
            </div>
            {item.options.length > 0 && (
              <p className="ml-6 text-xs text-text-secondary">{item.options.join(" · ")}</p>
            )}
            {item.notes && <p className="ml-6 text-xs font-serif italic text-warning-fg">“{item.notes}”</p>}
          </li>
        ))}
      </ul>

      <div className="mt-auto pt-4">
        <div className="perforation mx-5 mb-4" />

        <dl className="px-5">
          <div className="flex items-baseline justify-between">
            <dt className="eyebrow text-text-primary">Total acumulado</dt>
            <dd className="font-serif text-3xl tabular-nums text-text-primary">{formatCurrencyARS(table.total)}</dd>
          </div>
        </dl>

        <footer className="mt-4 px-3 pb-3 space-y-2">
          <button
            type="button"
            onClick={() => onCloseTable(table.tableNumber)}
            className="w-full min-h-[48px] px-4 rounded-full bg-brand text-brand-contrast text-sm font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-brand-dark transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          >
            <HandCoins className="w-4 h-4" aria-hidden="true" />
            Cobrar / Cerrar mesa
          </button>

          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => onAddItems(table.tableNumber)}
              className="min-h-[44px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 text-brand-fg hover:bg-brand-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Sumar consumo
            </button>
            <button
              type="button"
              onClick={() => onPrintBill(table)}
              className="min-h-[44px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 text-text-secondary hover:text-text-primary hover:bg-surface-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              Imprimir cuenta
            </button>
          </div>
        </footer>
      </div>
    </article>
  );
}
