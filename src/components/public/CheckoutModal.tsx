"use client";

import { useState, useId, useRef } from "react";
import { useRouter } from "next/navigation";
import { Drawer } from "vaul";
import {
  X,
  Minus,
  Plus,
  Bike,
  Store as StoreIcon,
  Banknote,
  Landmark,
  CreditCard,
  AlertCircle,
  Loader2,
  MessageCircle,
  type LucideIcon,
} from "lucide-react";
import type {
  Store,
  CartItem,
  DeliveryType,
  PaymentMethod,
  CreateOrderResponse,
} from "@/types/store";
import { buildWhatsAppUrl, formatChange } from "@/lib/whatsapp";
import { formatCurrencyARS, parseAmountInput } from "@/lib/format";
import {
  ChoiceGroup,
  Field,
  OrderPlacedView,
  PaymentAliasBox,
  SelectField,
  paymentAliasHint,
  type PlacedOrder,
} from "./checkout/CheckoutParts";
import { minZoneFee, type DeliveryZone } from "@/lib/deliveryZones";

interface CheckoutModalProps {
  store: Store;
  /** Vacío = costo de envío único del local. */
  deliveryZones: DeliveryZone[];
  items: CartItem[];
  subtotal: number;
  isOpen: boolean;
  onClose: () => void;
  onUpdateQuantity: (id: string, quantity: number) => void;
  onRemoveItem: (id: string) => void;
  /** Se llama apenas se registra el pedido (vacía el carrito). */
  onOrderPlaced: () => void;
}

const CUSTOMER_PROFILE_KEY = "gastro_customer_profile";

interface SavedCustomerProfile {
  customerName?: string;
  customerPhone?: string;
  deliveryAddress?: string;
  deliveryType?: DeliveryType;
  deliveryZoneId?: string;
}

function readCustomerProfile(): SavedCustomerProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CUSTOMER_PROFILE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SavedCustomerProfile;
  } catch {
    return null;
  }
}

function saveCustomerProfile(profile: SavedCustomerProfile) {
  try {
    window.localStorage.setItem(CUSTOMER_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Storage bloqueado: no afecta el pedido.
  }
}

const DELIVERY_OPTIONS: Array<{ value: DeliveryType; label: string; icon: LucideIcon }> = [
  { value: "delivery", label: "Envío", icon: Bike },
  { value: "take_away", label: "Retiro", icon: StoreIcon },
];

const PAYMENT_OPTIONS: Array<{ value: PaymentMethod; label: string; icon: LucideIcon }> = [
  { value: "cash", label: "Efectivo", icon: Banknote },
  { value: "transfer", label: "Transferencia", icon: Landmark },
  { value: "mercadopago", label: "Mercado Pago", icon: CreditCard },
];

export function CheckoutModal({
  store,
  deliveryZones,
  items,
  subtotal,
  isOpen,
  onClose,
  onUpdateQuantity,
  onRemoveItem,
  onOrderPlaced,
}: CheckoutModalProps) {
  const router = useRouter();
  const ids = {
    name: useId(),
    phone: useId(),
    address: useId(),
    zone: useId(),
    notes: useId(),
    cash: useId(),
  };

  const [deliveryType, setDeliveryType] = useState<DeliveryType>(() => {
    const saved = readCustomerProfile()?.deliveryType;
    return saved === "delivery" || saved === "take_away" ? saved : "delivery";
  });
  const [customerName, setCustomerName] = useState(() => readCustomerProfile()?.customerName ?? "");
  const [customerPhone, setCustomerPhone] = useState(
    () => readCustomerProfile()?.customerPhone ?? "",
  );
  const [deliveryAddress, setDeliveryAddress] = useState(
    () => readCustomerProfile()?.deliveryAddress ?? "",
  );
  /** La zona guardada sólo vale si el local todavía la tiene. */
  const [deliveryZoneId, setDeliveryZoneId] = useState(() => {
    const saved = readCustomerProfile()?.deliveryZoneId;
    return deliveryZones.some((z) => z.id === saved) ? (saved as string) : "";
  });
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [generalNotes, setGeneralNotes] = useState("");
  const [cashInput, setCashInput] = useState("");

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [placedOrder, setPlacedOrder] = useState<PlacedOrder | null>(null);
  /** Intento en curso: el mismo pedido reusa el id, uno distinto genera otro. */
  const requestRef = useRef<{ key: string; id: string | null } | null>(null);

  const isDelivery = deliveryType === "delivery";
  const hasZones = deliveryZones.length > 0;
  const selectedZone = deliveryZones.find((z) => z.id === deliveryZoneId) ?? null;
  const cheapestZoneFee = minZoneFee(deliveryZones);
  // Estimado para mostrar: el servidor recalcula el envío con la zona y los datos vigentes
  const deliveryFee = isDelivery
    ? hasZones
      ? (selectedZone?.fee ?? 0)
      : store.delivery_cost || 0
    : 0;
  const total = subtotal + deliveryFee;
  const minOrder = store.min_order_amount || 0;
  const missingForMin = minOrder > 0 ? minOrder - subtotal : 0;
  const isStoreClosed = store.is_open === false;
  const isCash = paymentMethod === "cash";
  const cashAmount = isCash ? parseAmountInput(cashInput) : null;
  const change = cashAmount !== null ? formatChange(total, cashAmount) : null;
  /** Transferencia y Mercado Pago se pagan al mismo alias/CBU del local. */
  const aliasHint = paymentAliasHint(paymentMethod);

  const validate = () => {
    const next: Record<string, string> = {};
    if (customerName.trim().length < 2) next.name = "Ingresá tu nombre y apellido.";
    if (customerPhone.replace(/\D/g, "").length < 8) next.phone = "Ingresá un teléfono válido (mín. 8 dígitos).";
    if (isDelivery && deliveryAddress.trim().length < 3) next.address = "Ingresá la dirección de entrega.";
    if (isDelivery && hasZones && !selectedZone) next.zone = "Elegí tu barrio o zona.";
    if (isCash && cashInput.trim() && (cashAmount === null || cashAmount < total)) {
      next.cash = `El monto tiene que ser igual o mayor al total (${formatCurrencyARS(total)}).`;
    }
    setErrors(next);
    // Llevar al usuario al primer campo a corregir
    const firstInvalid = (["name", "phone", "address", "zone", "cash"] as const).find((key) => next[key]);
    if (firstInvalid) document.getElementById(ids[firstInvalid])?.focus();
    return !firstInvalid;
  };

  const handleClose = () => {
    setPlacedOrder(null);
    setSubmitError(null);
    setErrors({});
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !validate()) return;

    setIsSubmitting(true);
    setSubmitError(null);

    const order = {
      store_id: store.id,
      customer_name: customerName.trim(),
      customer_phone: customerPhone.trim(),
      delivery_type: deliveryType,
      delivery_address: isDelivery ? deliveryAddress.trim() : null,
      delivery_zone_id: isDelivery && selectedZone ? selectedZone.id : null,
      payment_method: paymentMethod,
      cash_amount: cashAmount,
      notes: generalNotes.trim() || null,
    };

    const body = {
      ...order,
      items: items.map((item) => ({
        product_id: item.product_id,
        quantity: item.quantity,
        notes: item.notes || null,
        selected_options: item.selected_options.map(({ id, group_id }) => ({ id, group_id })),
      })),
    };
    const key = JSON.stringify(body);
    if (requestRef.current?.key !== key) {
      // randomUUID sólo existe en contextos seguros (https o localhost)
      requestRef.current = { key, id: crypto.randomUUID?.() ?? null };
    }

    let response: Response;
    try {
      response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...body,
          client_request_id: requestRef.current.id,
          expected_total: total,
        }),
      });
    } catch {
      setSubmitError("No hay conexión con el servidor. Verificá tu internet e intentá de nuevo.");
      setIsSubmitting(false);
      return;
    }

    const result = (await response.json().catch(() => null)) as
      | CreateOrderResponse
      | { error?: string }
      | null;

    if (!response.ok || !result || !("success" in result)) {
      // Antes cualquier rechazo del servidor (producto agotado, local cerrado, mínimo)
      // se mostraba como "Error de conexión": ahora se muestra el motivo real.
      setSubmitError(
        (result && "error" in result && result.error) ||
          "No pudimos registrar tu pedido. Intentá nuevamente.",
      );
      // Precio, stock o estado del local pudieron cambiar: se trae la carta vigente
      if (response.status >= 400 && response.status < 500) router.refresh();
      setIsSubmitting(false);
      return;
    }

    // El mensaje de WhatsApp usa los totales recalculados por el servidor
    // (antes se leían de campos inexistentes y siempre caía en los del navegador).
    const whatsappUrl = buildWhatsAppUrl({
      ...order,
      orderId: result.orderId,
      delivery_zone: isDelivery ? (selectedZone?.name ?? null) : null,
      store: { name: store.name, phone_whatsapp: store.phone_whatsapp },
      items,
      subtotal: result.subtotal,
      delivery_fee: result.deliveryFee,
      total: result.total,
    });

    saveCustomerProfile({
      customerName: order.customer_name,
      customerPhone: order.customer_phone,
      deliveryAddress: isDelivery ? (order.delivery_address ?? "") : deliveryAddress.trim(),
      deliveryType,
      deliveryZoneId: selectedZone?.id ?? deliveryZoneId,
    });

    // Sin window.open automático: después de un await, iOS y los navegadores de Instagram o
    // Facebook lo bloquean. El botón de la pantalla de éxito abre WhatsApp en todos.
    setPlacedOrder({ orderId: result.orderId, whatsappUrl, total: result.total });
    requestRef.current = null;
    // Se vacía ya: si el celular cierra la pestaña al ir a WhatsApp, no se vuelve a pedir lo mismo
    onOrderPlaced();
    setIsSubmitting(false);
  };

  return (
    <Drawer.Root open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50" />
        <Drawer.Content className="fixed bottom-0 inset-x-0 z-50 max-w-xl mx-auto max-h-[94vh] flex flex-col rounded-t-[2rem] bg-surface shadow-2xl overflow-hidden focus:outline-none">
          <div className="mx-auto mt-3 w-10 h-1.5 rounded-full bg-border-strong shrink-0" />

          <div className="flex items-start justify-between px-6 pt-4 pb-3 shrink-0">
            <div>
              <p className="eyebrow text-brand-fg">{store.name}</p>
              <Drawer.Title className="font-serif text-3xl text-text-primary">
                {placedOrder ? "¡Pedido registrado!" : "La cuenta"}
              </Drawer.Title>
              <Drawer.Description className="sr-only">
                Revisá tu pedido y completá tus datos para enviarlo por WhatsApp.
              </Drawer.Description>
            </div>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Cerrar"
              className="w-10 h-10 rounded-full flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-surface-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {placedOrder ? (
            <OrderPlacedView
              placedOrder={placedOrder}
              paymentAlias={aliasHint ? (store.payment_alias ?? null) : null}
              paymentMethod={paymentMethod}
              onClose={handleClose}
            />
          ) : (
            <>
              <form
                id="checkout-form"
                onSubmit={handleSubmit}
                noValidate
                className="flex-1 overflow-y-auto px-6 pb-6 space-y-8"
              >
                {/* Ticket con los ítems */}
                <section className="rounded-3xl border border-border bg-background px-5 py-4">
                  {items.length === 0 ? (
                    <p className="py-6 text-center font-serif italic text-text-secondary">
                      Tu pedido está vacío.
                    </p>
                  ) : (
                    <ul className="divide-y divide-dashed divide-border-strong/70">
                      {items.map((item) => (
                        <li key={item.id} className="py-3.5">
                          <div className="flex items-baseline gap-2">
                            <span className="font-serif text-lg text-text-primary">{item.product_name}</span>
                            <span className="leader" aria-hidden="true" />
                            <span className="text-sm font-semibold tabular-nums">
                              {formatCurrencyARS(item.subtotal)}
                            </span>
                          </div>
                          {item.selected_options.length > 0 && (
                            <p className="text-xs text-text-secondary mt-0.5">
                              {item.selected_options.map((o) => o.name).join(" · ")}
                            </p>
                          )}
                          {item.notes && (
                            <p className="text-xs font-serif italic text-warning-fg mt-0.5">
                              “{item.notes}”
                            </p>
                          )}
                          <div className="mt-2 flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                item.quantity > 1
                                  ? onUpdateQuantity(item.id, item.quantity - 1)
                                  : onRemoveItem(item.id)
                              }
                              aria-label={item.quantity > 1 ? "Restar uno" : `Quitar ${item.product_name}`}
                              className="w-10 h-10 rounded-full border border-border flex items-center justify-center text-text-secondary hover:text-text-primary hover:border-border-strong active:scale-[0.97] transition-[border-color,color,transform] duration-150 ease-out"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-7 text-center text-sm font-semibold tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateQuantity(item.id, item.quantity + 1)}
                              aria-label="Sumar uno"
                              className="w-10 h-10 rounded-full border border-border flex items-center justify-center text-text-secondary hover:text-text-primary hover:border-border-strong active:scale-[0.97] transition-[border-color,color,transform] duration-150 ease-out"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                            <span className="ml-2 text-xs text-text-tertiary tabular-nums">
                              × {formatCurrencyARS(item.unit_price)}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="perforation my-3" />
                  <dl className="space-y-1.5 text-sm">
                    <div className="flex justify-between text-text-secondary">
                      <dt>Subtotal</dt>
                      <dd className="tabular-nums">{formatCurrencyARS(subtotal)}</dd>
                    </div>
                    <div className="flex justify-between text-text-secondary">
                      <dt>{isDelivery ? "Envío" : "Retiro en el local"}</dt>
                      <dd className="tabular-nums">
                        {!isDelivery
                          ? "Gratis"
                          : hasZones
                            ? selectedZone
                              ? selectedZone.fee > 0
                                ? formatCurrencyARS(selectedZone.fee)
                                : "Gratis"
                              : "Elegí tu zona"
                            : deliveryFee > 0
                              ? formatCurrencyARS(deliveryFee)
                              : store.delivery_cost === 0
                                ? "Gratis"
                                : "A convenir"}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between pt-2">
                      <dt className="eyebrow text-text-primary">Total</dt>
                      <dd className="font-serif text-3xl tabular-nums text-text-primary">
                        {formatCurrencyARS(total)}
                      </dd>
                    </div>
                  </dl>
                </section>

                <ChoiceGroup
                  label="¿Cómo lo recibís?"
                  value={deliveryType}
                  options={DELIVERY_OPTIONS}
                  onChange={setDeliveryType}
                  hint={(v) =>
                    v === "delivery"
                      ? cheapestZoneFee !== null
                        ? cheapestZoneFee > 0
                          ? `Desde ${formatCurrencyARS(cheapestZoneFee)}`
                          : "Según zona"
                        : (store.delivery_cost ?? 0) > 0
                        ? formatCurrencyARS(store.delivery_cost!)
                        : store.delivery_cost === 0
                          ? "Gratis"
                          : "A convenir"
                      : "Sin costo"
                  }
                />

                <fieldset className="space-y-3">
                  <legend className="eyebrow text-text-tertiary mb-2.5">Tus datos</legend>
                  <Field
                    id={ids.name}
                    name="name"
                    label="Nombre y apellido"
                    autoComplete="name"
                    maxLength={80}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Juan Pérez"
                    error={errors.name}
                  />
                  <Field
                    id={ids.phone}
                    name="tel"
                    label="WhatsApp / teléfono"
                    type="tel"
                    autoComplete="tel"
                    inputMode="tel"
                    maxLength={30}
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="261 123 4567"
                    error={errors.phone}
                  />
                  {isDelivery && (
                    <Field
                      id={ids.address}
                      name="street-address"
                      label="Dirección de entrega"
                      autoComplete="street-address"
                      maxLength={200}
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="Calle, número, piso/depto"
                      error={errors.address}
                    />
                  )}
                  {isDelivery && hasZones && (
                    <SelectField
                      id={ids.zone}
                      name="delivery_zone"
                      label="Barrio / zona"
                      value={deliveryZoneId}
                      onChange={(e) => {
                        setDeliveryZoneId(e.target.value);
                        if (errors.zone) {
                          setErrors((prev) => {
                            const next = { ...prev };
                            delete next.zone;
                            return next;
                          });
                        }
                      }}
                      error={errors.zone}
                    >
                      <option value="" disabled>
                        Elegí tu barrio…
                      </option>
                      {deliveryZones.map((zone) => (
                        <option key={zone.id} value={zone.id}>
                          {zone.name} · {zone.fee > 0 ? formatCurrencyARS(zone.fee) : "envío gratis"}
                        </option>
                      ))}
                    </SelectField>
                  )}
                </fieldset>

                <ChoiceGroup
                  label="Forma de pago"
                  value={paymentMethod}
                  options={PAYMENT_OPTIONS}
                  onChange={setPaymentMethod}
                />

                {aliasHint && store.payment_alias && (
                  <div className="-mt-4">
                    <PaymentAliasBox alias={store.payment_alias} />
                    <p className="mt-1.5 text-[11px] text-text-tertiary px-1">{aliasHint}</p>
                  </div>
                )}

                {isCash && (
                  <div className="-mt-4">
                    <Field
                      id={ids.cash}
                      name="cash_amount"
                      label="¿Con cuánto abonás? (para llevar vuelto)"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={12}
                      value={cashInput}
                      onChange={(e) => {
                        setCashInput(e.target.value.replace(/[^\d.,]/g, ""));
                        if (errors.cash) {
                          setErrors((prev) => {
                            const next = { ...prev };
                            delete next.cash;
                            return next;
                          });
                        }
                      }}
                      placeholder={`Ej. ${formatCurrencyARS(Math.ceil(total / 1000) * 1000 || 10000)}`}
                      error={errors.cash}
                    />
                    {change !== null && !errors.cash && (
                      <p className="mt-1.5 text-xs text-success tabular-nums" aria-live="polite">
                        Vuelto: <strong className="font-semibold">{formatCurrencyARS(change)}</strong>
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <label htmlFor={ids.notes} className="eyebrow text-text-tertiary">
                    Aclaraciones
                  </label>
                  <textarea
                    id={ids.notes}
                    name="notes"
                    rows={2}
                    maxLength={500}
                    value={generalNotes}
                    onChange={(e) => setGeneralNotes(e.target.value)}
                    placeholder="Timbre 2B, sin cebolla…"
                    className="mt-2.5 w-full px-4 py-3 rounded-2xl border border-border bg-background text-sm text-text-primary placeholder:text-text-tertiary placeholder:italic focus:outline-none focus:ring-2 focus:ring-brand focus:bg-surface resize-none transition-colors"
                  />
                </div>

                {submitError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 p-4 rounded-2xl bg-error-soft border border-error-border text-error text-sm"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <p>{submitError}</p>
                  </div>
                )}
              </form>

              <div className="shrink-0 p-4 border-t border-border bg-surface safe-bottom">
                {(isStoreClosed || missingForMin > 0) && (
                  <p className="text-xs text-center text-brand-fg mb-3">
                    {isStoreClosed
                      ? store.next_opening_label
                        ? `El local está cerrado: abre ${store.next_opening_label}.`
                        : "El local está cerrado: no recibe pedidos en este momento."
                      : `Te faltan ${formatCurrencyARS(missingForMin)} para el pedido mínimo.`}
                  </p>
                )}
                <button
                  type="submit"
                  form="checkout-form"
                  disabled={isSubmitting || items.length === 0 || missingForMin > 0 || isStoreClosed}
                  className="w-full min-h-[56px] px-6 rounded-full bg-brand text-brand-contrast font-semibold flex items-center justify-between shadow-lg shadow-black/10 hover:bg-brand-dark active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed transition-[background-color,transform,opacity] duration-200 ease-out focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30"
                >
                  {isSubmitting ? (
                    <span className="flex items-center gap-2 mx-auto">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Registrando pedido…
                    </span>
                  ) : (
                    <>
                      <span className="flex items-center gap-2">
                        <MessageCircle className="w-4 h-4" />
                        Pedir por WhatsApp
                      </span>
                      <span className="font-serif text-lg tabular-nums">{formatCurrencyARS(total)}</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
