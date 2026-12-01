"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Banknote, CreditCard, Landmark, Loader2, X, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { closeTableOrders } from "@/app/admin/actions";
import { formatChange } from "@/lib/whatsapp";
import { formatCurrencyARS, parseAmountInput } from "@/lib/format";

export type TablePayment = "cash" | "transfer" | "card";

const PAYMENT_OPTIONS: Array<{ value: TablePayment; label: string; icon: LucideIcon }> = [
  { value: "cash", label: "Efectivo", icon: Banknote },
  { value: "transfer", label: "Transferencia", icon: Landmark },
  { value: "card", label: "Débito / Crédito", icon: CreditCard },
];

const INPUT_CLASS =
  "w-full min-h-[44px] px-3.5 py-2.5 bg-background border rounded-xl text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-brand focus:bg-surface transition-colors";

interface CloseTableDialogProps {
  storeId: string;
  tableNumber: string;
  /** Total acumulado de referencia (el servidor no lo recalcula al cobrar: sólo marca pagado). */
  total: number;
  /** Comandas que se están cobrando: el servidor rechaza el cobro si la mesa cambió. */
  orderIds: number[];
  /** El cobro falló: conviene volver a traer la mesa. */
  onStale: () => void;
  onClose: () => void;
  onClosed: (result: { closedIds: number[]; paidAt: string; paymentMethod: TablePayment }) => void;
}

/** Cobro de una mesa: elige el medio de pago y marca todas sus comandas como cobradas. */
export function CloseTableDialog({
  storeId,
  tableNumber,
  total,
  orderIds,
  onStale,
  onClose,
  onClosed,
}: CloseTableDialogProps) {
  const titleId = useId();
  const cashId = useId();
  const firstRef = useRef<HTMLButtonElement>(null);

  const [paymentMethod, setPaymentMethod] = useState<TablePayment>("cash");
  const [cashInput, setCashInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Escape, bloqueo de scroll, foco inicial y restauración del foco
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const raf = requestAnimationFrame(() => firstRef.current?.focus());

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (!submittingRef.current) onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, []);

  // Vuelto: sólo UI, no se envía
  const isCash = paymentMethod === "cash";
  const cashAmount = isCash ? parseAmountInput(cashInput) : null;
  const cashTooLow = isCash && cashAmount !== null && cashAmount < total;
  const change = cashAmount !== null ? formatChange(total, cashAmount) : null;

  const handleConfirm = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await closeTableOrders(storeId, tableNumber, paymentMethod, orderIds);
      if (res.success) {
        onClosed({ closedIds: res.closedIds, paidAt: res.paidAt, paymentMethod });
        toast.success(`Mesa ${tableNumber} cobrada`);
        onClose();
      } else {
        toast.error(res.error || "No se pudo cerrar la mesa.");
        onStale();
      }
    } catch {
      toast.error("No hay conexión con el servidor. Intentá de nuevo.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-6 animate-fade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submittingRef.current) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full sm:max-w-md bg-surface border border-border rounded-t-3xl sm:rounded-3xl shadow-xl text-text-primary flex flex-col max-h-dvh overflow-y-auto"
      >
        <header className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="min-w-0">
            <p className="eyebrow text-brand-fg">Cobrar y cerrar</p>
            <h2 id={titleId} className="mt-1 font-serif text-3xl text-text-primary break-words">
              Mesa {tableNumber}
            </h2>
            <p className="mt-0.5 text-xs text-text-tertiary tabular-nums">
              {orderIds.length} {orderIds.length === 1 ? "comanda" : "comandas"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Cerrar"
            className="min-h-[44px] min-w-[44px] rounded-full text-text-secondary hover:text-text-primary hover:bg-surface-2 transition-colors flex items-center justify-center disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="px-5 safe-bottom space-y-5">
          <div className="perforation" />
          <div className="flex items-baseline justify-between">
            <p className="eyebrow text-text-primary">Total</p>
            <p className="font-serif text-4xl tabular-nums text-text-primary">{formatCurrencyARS(total)}</p>
          </div>

          <fieldset>
            <legend className="block text-xs font-medium text-text-secondary mb-1.5">Forma de pago</legend>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1 border border-border">
              {PAYMENT_OPTIONS.map((opt, i) => {
                const active = opt.value === paymentMethod;
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.value}
                    ref={i === 0 ? firstRef : undefined}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPaymentMethod(opt.value)}
                    disabled={submitting}
                    className={`min-h-[52px] px-2 rounded-lg text-xs font-medium inline-flex flex-col items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                      active
                        ? "bg-surface text-brand-fg shadow-xs font-semibold"
                        : "text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="text-center leading-tight">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {isCash && (
            <div>
              <label htmlFor={cashId} className="block text-xs font-medium text-text-secondary mb-1">
                Abona con $ (opcional)
              </label>
              <input
                id={cashId}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={12}
                value={cashInput}
                onChange={(e) => setCashInput(e.target.value.replace(/[^\d.,]/g, ""))}
                placeholder="10000"
                aria-describedby={`${cashId}-hint`}
                className={`${INPUT_CLASS} tabular-nums ${cashTooLow ? "border-warning-border" : "border-border"}`}
              />
              <p id={`${cashId}-hint`} aria-live="polite" className="mt-1 text-xs tabular-nums min-h-[1rem]">
                {cashTooLow ? (
                  <span className="text-warning-fg">
                    El monto es menor al total (faltan {formatCurrencyARS(total - (cashAmount ?? 0))}).
                  </span>
                ) : change !== null ? (
                  <span className="text-success">
                    Vuelto: <strong className="font-semibold">{formatCurrencyARS(change)}</strong>
                  </span>
                ) : null}
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            className="w-full min-h-[52px] px-5 rounded-full bg-brand text-brand-contrast font-semibold text-sm flex items-center justify-between hover:bg-brand-dark disabled:opacity-60 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          >
            {submitting ? (
              <span className="mx-auto inline-flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Cobrando…
              </span>
            ) : (
              <>
                <span>Confirmar cobro</span>
                <span className="font-serif text-base tabular-nums">{formatCurrencyARS(total)}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
