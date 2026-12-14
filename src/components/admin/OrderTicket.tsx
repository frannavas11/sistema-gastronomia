"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bike,
  Store as StoreIcon,
  MapPin,
  Trash2,
  Ban,
  MessageCircle,
  Loader2,
  Phone,
  Globe,
  Printer,
  ChevronRight,
  UtensilsCrossed,
  CircleCheck,
  type LucideIcon,
} from "lucide-react";
import { buildCustomerStatusUrl, cleanWhatsAppNumber, formatChange } from "@/lib/whatsapp";
import {
  formatCurrencyARS,
  formatDateTimeAR,
  PAYMENT_LABELS,
  STATUS_LABELS,
} from "@/lib/format";
import type { AdminOrder } from "@/types/orders";
import {
  ADVANCE_LABELS,
  nextStatus,
  panelStatus,
  parseItemDetails,
  phoneDigits,
  type PanelStatus,
} from "./orderUtils";

const ORIGIN_ICONS: Record<string, LucideIcon> = {
  web: Globe,
  counter: StoreIcon,
  phone: Phone,
};

const STATUS_BADGE: Record<PanelStatus, string> = {
  pending: "bg-warning-soft text-warning-fg border-warning-border",
  preparing: "bg-brand-light text-brand-fg border-brand/30",
  ready: "bg-success-soft text-success border-success-border",
  delivered: "bg-surface-2 text-text-tertiary border-border",
  cancelled: "bg-error-soft text-error border-error-border",
};

interface OrderTicketProps {
  order: AdminOrder;
  storeName: string;
  highlighted?: boolean;
  advancing?: boolean;
  onAdvance: (order: AdminOrder) => void;
  onPrint: (order: AdminOrder) => void;
  onCancel: (id: number) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
}

export function OrderTicket({
  order,
  storeName,
  highlighted = false,
  advancing = false,
  onAdvance,
  onPrint,
  onCancel,
  onDelete,
}: OrderTicketProps) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const cancelTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
    if (cancelTimer.current) clearTimeout(cancelTimer.current);
  }, []);

  const status = panelStatus(order.status);
  const statusLabel =
    order.status === "confirmed" ? STATUS_LABELS.confirmed : STATUS_LABELS[status] ?? status;
  const next = nextStatus(status);
  const advanceLabel = ADVANCE_LABELS[status];
  const isDelivery = order.delivery_type === "delivery";
  const isDineIn = order.delivery_type === "dine_in";
  const isPaid = Boolean(order.paid_at);
  // Cobrado o ya cancelado: no se cancela (el servidor también lo rechaza)
  const canCancel = !isPaid && status !== "cancelled";
  const deliveryFee = Number(order.delivery_fee ?? 0);
  const phone = order.customer_phone?.trim() ?? "";
  const hasValidPhone = phoneDigits(phone) >= 8;
  const OriginIcon = ORIGIN_ICONS[order.origin] ?? Globe;
  const channelLabel =
    order.origin === "web"
      ? "ONLINE"
      : order.origin === "phone"
        ? "TELÉFONO"
        : "MOSTRADOR";

  const cash = order.payment_method === "cash" ? order.cash_amount : null;
  const change = cash !== null && cash !== undefined ? formatChange(order.total, cash) : null;

  // Aviso por WhatsApp con el estado actual (los cancelados y las mesas no se avisan)
  const statusUrl =
    hasValidPhone && status !== "cancelled" && !isDineIn
      ? buildCustomerStatusUrl({
          storeName,
          order: {
            id: order.id,
            customer_name: order.customer_name,
            customer_phone: phone,
            delivery_type: order.delivery_type,
          },
          status,
        })
      : null;

  const handleDelete = async () => {
    // Confirmación en dos pasos dentro de la misma tarjeta (reemplaza el confirm() nativo)
    if (!confirming) {
      setConfirming(true);
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      confirmTimer.current = setTimeout(() => setConfirming(false), 4000);
      return;
    }
    setDeleting(true);
    await onDelete(order.id);
    setDeleting(false);
  };

  const handleCancel = async () => {
    // Confirmación propia, independiente de la de eliminar
    if (cancelTimer.current) clearTimeout(cancelTimer.current);
    if (!confirmingCancel) {
      setConfirmingCancel(true);
      cancelTimer.current = setTimeout(() => setConfirmingCancel(false), 4000);
      return;
    }
    setCancelling(true);
    await onCancel(order.id);
    setCancelling(false);
    setConfirmingCancel(false);
  };

  const deleteButton = (
    <button
      type="button"
      onClick={handleDelete}
      disabled={deleting || cancelling}
      className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 ${
        confirming
          ? "bg-error-solid text-white"
          : "text-text-tertiary hover:text-error hover:bg-error-soft"
      }`}
    >
      {deleting ? (
        <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
      ) : (
        <Trash2 className="w-3.5 h-3.5 shrink-0" />
      )}
      {confirming ? "¿Eliminar? Tocá de nuevo" : "Eliminar"}
    </button>
  );

  return (
    <article
      className={`relative rounded-3xl bg-surface border border-border shadow-[0_1px_0_var(--border)] overflow-hidden flex flex-col h-full transition-shadow duration-200 ${
        highlighted ? "ring-2 ring-brand ring-offset-2" : ""
      } ${status === "delivered" || status === "cancelled" ? "opacity-80" : ""}`}
    >
      <header className="px-5 pt-5 pb-4 flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-text-tertiary">{formatDateTimeAR(order.created_at)} hs</p>
          <p className="font-serif text-4xl leading-none mt-1 text-text-primary tabular-nums">#{order.id}</p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
              isDelivery || isDineIn ? "bg-brand-light text-brand-fg" : "bg-surface-2 text-text-secondary"
            }`}
          >
            {isDineIn ? (
              <UtensilsCrossed className="w-3.5 h-3.5" />
            ) : isDelivery ? (
              <Bike className="w-3.5 h-3.5" />
            ) : (
              <StoreIcon className="w-3.5 h-3.5" />
            )}
            {isDineIn ? `Mesa ${order.table_number ?? ""}`.trim() : isDelivery ? "Envío" : "Retiro"}
          </span>
        </div>
      </header>

      <div className="px-5 -mt-1 mb-3 flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-bold tracking-wide ${
            order.origin === "web"
              ? "bg-brand text-brand-contrast border-brand"
              : "bg-surface-2 text-text-primary border-border-strong"
          }`}
        >
          <OriginIcon className="w-3 h-3" aria-hidden="true" />
          {channelLabel}
        </span>
        <span
          className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${STATUS_BADGE[status]}`}
        >
          {statusLabel}
        </span>
        {isPaid && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold bg-success-soft text-success border-success-border">
            <CircleCheck className="w-3 h-3" aria-hidden="true" />
            Cobrado
          </span>
        )}
      </div>

      <div className="px-5">
        <p className="font-medium text-text-primary">{order.customer_name}</p>
        {phone && (
          <a
            href={hasValidPhone ? `https://wa.me/${cleanWhatsAppNumber(phone)}` : `tel:${phone}`}
            target={hasValidPhone ? "_blank" : undefined}
            rel="noopener noreferrer"
            className="mt-0.5 inline-flex items-center gap-1.5 text-sm text-text-secondary hover:text-success transition-colors tabular-nums"
          >
            <Phone className="w-3.5 h-3.5" />
            {phone}
          </a>
        )}
        {isDelivery && order.delivery_address && (
          <p className="mt-1 flex items-start gap-1.5 text-sm text-text-secondary">
            <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">
              {order.delivery_address}
              {order.delivery_zone && (
                <span className="ml-1.5 inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-brand-light text-brand-fg">
                  {order.delivery_zone}
                </span>
              )}
            </span>
          </p>
        )}
      </div>

      <div className="perforation mx-5 my-4" />

      <ul className="px-5 space-y-3 flex-1">
        {order.order_items.map((item) => {
          const { options, notes } = parseItemDetails(item.selected_options);
          return (
            <li key={item.id}>
              <div className="flex items-baseline gap-2 text-sm">
                <span className="font-semibold tabular-nums text-brand-fg">{item.quantity}×</span>
                <span className="text-text-primary">{item.product_name}</span>
                <span className="leader" aria-hidden="true" />
                <span className="tabular-nums text-text-primary">{formatCurrencyARS(item.subtotal)}</span>
              </div>
              {options.length > 0 && (
                <p className="ml-6 text-xs text-text-secondary">{options.map((o) => o.name).join(" · ")}</p>
              )}
              {notes && <p className="ml-6 text-xs font-serif italic text-warning-fg">“{notes}”</p>}
            </li>
          );
        })}
      </ul>

      {order.notes && (
        <p className="mx-5 mt-4 p-3 rounded-2xl bg-warning-soft border border-warning-border text-sm font-serif italic text-warning-fg">
          “{order.notes}”
        </p>
      )}

      <div className="mt-auto pt-4">
        <div className="perforation mx-5 mb-4" />

        <dl className="px-5 space-y-1 text-sm">
          {isDelivery && (
            <div className="flex justify-between text-text-secondary">
              <dt>Envío</dt>
              <dd className="tabular-nums">{deliveryFee > 0 ? formatCurrencyARS(deliveryFee) : "A convenir"}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3 text-text-secondary">
            <dt>Pago</dt>
            <dd className="text-right">
              {/* En mesa el método guardado es provisorio hasta que se cobra */}
              {isDineIn && !isPaid
                ? "Al cerrar la mesa"
                : (PAYMENT_LABELS[order.payment_method] ?? order.payment_method)}
            </dd>
          </div>
          {cash !== null && cash !== undefined && cash > 0 && (
            <>
              <div className="flex justify-between gap-3 text-text-secondary">
                <dt>Abona con</dt>
                <dd className="tabular-nums">{formatCurrencyARS(cash)}</dd>
              </div>
              {change !== null && (
                <div className="flex justify-between gap-3 text-text-secondary">
                  <dt>Vuelto</dt>
                  <dd className="tabular-nums font-semibold text-text-primary">{formatCurrencyARS(change)}</dd>
                </div>
              )}
            </>
          )}
          <div className="flex items-baseline justify-between pt-1">
            <dt className="eyebrow text-text-primary">Total</dt>
            <dd className="font-serif text-3xl tabular-nums text-text-primary">{formatCurrencyARS(order.total)}</dd>
          </div>
        </dl>

        <footer className="mt-4 px-3 pb-3 space-y-2">
          {next && advanceLabel && (
            <button
              type="button"
              onClick={() => onAdvance(order)}
              disabled={advancing || cancelling}
              className="w-full min-h-[48px] px-4 rounded-full bg-brand text-brand-contrast text-sm font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-brand-dark disabled:opacity-60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              {advancing ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              {advanceLabel}
              {!advancing && <ChevronRight className="w-4 h-4" />}
            </button>
          )}

          <div className="flex flex-wrap items-center justify-end gap-1">
            {statusUrl && (
              <a
                href={statusUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mr-auto min-h-[44px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 text-success hover:bg-success-soft transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Avisar por WhatsApp
              </a>
            )}
            <button
              type="button"
              onClick={() => onPrint(order)}
              className="min-h-[44px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 text-text-secondary hover:text-text-primary hover:bg-surface-2 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir
            </button>
            {!canCancel && deleteButton}
          </div>

          {/* Mitades fijas: al confirmar no se corre ningún botón debajo del dedo */}
          {canCancel && (
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={handleCancel}
                disabled={cancelling || advancing || deleting}
                className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 ${
                  confirmingCancel
                    ? "bg-error-solid text-white"
                    : "text-text-secondary hover:text-error hover:bg-error-soft"
                }`}
              >
                {cancelling ? (
                  <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                {confirmingCancel ? "¿Cancelar? Tocá de nuevo" : "Cancelar pedido"}
              </button>
              {deleteButton}
            </div>
          )}
        </footer>
      </div>
    </article>
  );
}
