"use client";

import { useState, useRef, useEffect } from "react";
import { MessageCircle, Copy, Check, type LucideIcon } from "lucide-react";
import { copyText } from "@/lib/clipboard";
import { formatCurrencyARS } from "@/lib/format";
import type { PaymentMethod } from "@/types/store";

export interface PlacedOrder {
  orderId: number;
  whatsappUrl: string;
  total: number;
}

/**
 * Texto de ayuda bajo el alias para los medios que se pagan al alias/CBU del local, o null.
 * Mercado Pago es, por ahora, una transferencia desde la app de MP (sin cobro integrado).
 */
export function paymentAliasHint(method: PaymentMethod): string | null {
  if (method === "transfer") {
    return "Podés transferir el total exacto y enviar el comprobante por WhatsApp.";
  }
  if (method === "mercadopago") {
    return "Pagá desde la app de Mercado Pago a este alias y enviá el comprobante por WhatsApp.";
  }
  return null;
}

/** Botonera de opciones excluyentes para entrega y pago en checkout. */
export function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; icon: LucideIcon }>;
  onChange: (value: T) => void;
  hint?: (value: T) => string | null;
}) {
  return (
    <fieldset>
      <legend className="eyebrow text-text-tertiary mb-2.5">{label}</legend>
      <div className={`grid gap-2 ${options.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
        {options.map((opt) => {
          const active = opt.value === value;
          const Icon = opt.icon;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              aria-pressed={active}
              className={`min-h-[64px] rounded-2xl border px-2 py-2.5 flex flex-col items-center justify-center gap-1 text-xs font-semibold transition-[border-color,background-color,color] duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                active
                  ? "border-brand bg-brand-light text-text-primary shadow-sm"
                  : "border-border text-text-secondary hover:border-border-strong hover:text-text-primary"
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? "text-brand-fg" : ""}`} />
              <span>{opt.label}</span>
              {hint?.(opt.value) && (
                <span className="text-[10px] font-normal text-text-tertiary tabular-nums">
                  {hint(opt.value)}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function Field({
  id,
  label,
  error,
  ...input
}: { id: string; label: string; error?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const errorId = `${id}-error`;
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-text-secondary mb-1.5">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? errorId : undefined}
        className={`w-full min-h-[48px] px-4 rounded-2xl border bg-background text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-brand focus:bg-surface transition-colors ${
          error ? "border-error" : "border-border"
        }`}
        {...input}
      />
      {error && (
        <p id={errorId} role="alert" className="text-[11px] text-error mt-1">
          {error}
        </p>
      )}
    </div>
  );
}

/** Select con el mismo aspecto y accesibilidad que `Field`. */
export function SelectField({
  id,
  label,
  error,
  children,
  ...select
}: { id: string; label: string; error?: string } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  const errorId = `${id}-error`;
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-text-secondary mb-1.5">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? errorId : undefined}
        className={`w-full min-h-[48px] px-4 rounded-2xl border bg-background text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-brand focus:bg-surface transition-colors ${
          error ? "border-error" : "border-border"
        }`}
        {...select}
      >
        {children}
      </select>
      {error && (
        <p id={errorId} role="alert" className="text-[11px] text-error mt-1">
          {error}
        </p>
      )}
    </div>
  );
}

/** Caja con el alias/CBU del local y botón para copiarlo. */
export function PaymentAliasBox({ alias }: { alias: string }) {
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const markCopied = () => {
    setCopied(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 2000);
  };

  const handleCopy = async () => {
    if (await copyText(alias)) {
      markCopied();
      return;
    }
    inputRef.current?.focus();
    inputRef.current?.select();
  };

  return (
    <div className="mt-3 rounded-2xl bg-surface-2 border border-border p-3.5 flex items-center gap-3">
      <div className="flex-1 min-w-0">
        <p className="eyebrow text-text-tertiary">Alias / CBU</p>
        <input
          ref={inputRef}
          readOnly
          value={alias}
          aria-label="Alias o CBU del local"
          onFocus={(e) => e.currentTarget.select()}
          className="mt-0.5 w-full bg-transparent font-mono text-sm text-text-primary truncate focus:outline-none"
        />
      </div>
      <button
        type="button"
        onClick={handleCopy}
        className="shrink-0 min-h-[44px] px-4 rounded-full border border-border bg-surface text-xs font-semibold text-text-primary inline-flex items-center gap-1.5 hover:border-border-strong transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        {copied ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
        <span aria-live="polite">{copied ? "Copiado ✓" : "Copiar"}</span>
      </button>
    </div>
  );
}

export function OrderPlacedView({
  placedOrder,
  paymentAlias,
  paymentMethod,
  onClose,
}: {
  placedOrder: PlacedOrder;
  paymentAlias: string | null;
  paymentMethod: PaymentMethod;
  onClose: () => void;
}) {
  const aliasHint = paymentAliasHint(paymentMethod);
  return (
    <div className="flex-1 overflow-y-auto px-6 pb-8 text-center animate-fade">
      <div className="mx-auto mt-4 w-full max-w-sm rounded-3xl border border-border bg-background p-6">
        <p className="eyebrow text-text-tertiary">Comanda</p>
        <p className="font-serif text-5xl text-text-primary tabular-nums mt-1">
          #{placedOrder.orderId}
        </p>
        <div className="perforation my-5" />
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-text-secondary">Total</span>
          <span className="font-serif text-2xl tabular-nums">{formatCurrencyARS(placedOrder.total)}</span>
        </div>
      </div>
      <p className="mt-5 font-serif italic text-text-secondary leading-relaxed max-w-sm mx-auto">
        <strong className="not-italic font-sans font-semibold text-text-primary">Último paso:</strong>{" "}
        tocá &ldquo;Enviar por WhatsApp&rdquo; para mandarle tu pedido al local y esperar su confirmación.
      </p>
      {paymentAlias && aliasHint && (
        <div className="max-w-sm mx-auto text-left">
          <PaymentAliasBox alias={paymentAlias} />
          <p className="mt-1.5 text-[11px] text-text-tertiary px-1">{aliasHint}</p>
        </div>
      )}
      <a
        href={placedOrder.whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-6 w-full max-w-sm mx-auto min-h-[52px] rounded-full bg-success-solid hover:bg-success text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-black/10 transition-colors duration-200 ease-out"
      >
        <MessageCircle className="w-5 h-5 fill-current" aria-hidden="true" />
        Enviar por WhatsApp
      </a>
      <button
        type="button"
        onClick={onClose}
        className="mt-2 w-full max-w-sm mx-auto min-h-[44px] rounded-full text-sm text-text-secondary hover:text-text-primary transition-colors"
      >
        Volver a la carta
      </button>
    </div>
  );
}
