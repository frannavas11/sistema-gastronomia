"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Plus,
  Minus,
  Trash2,
  Loader2,
  Store as StoreIcon,
  Phone,
  Bike,
  Banknote,
  Landmark,
  CreditCard,
  ShoppingBag,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { createManualOrder } from "@/app/admin/actions";
import { formatChange } from "@/lib/whatsapp";
import {
  formatCurrencyARS,
  normalizeSearch,
  normalizeTableNumber,
  parseAmountInput,
} from "@/lib/format";
import { PosSegmented } from "./pos/PosSegmented";
import { PosProductConfigurator } from "./pos/PosProductConfigurator";
import { PosCatalogPanel } from "./pos/PosCatalogPanel";
import type { AdminOrder } from "@/types/orders";
import type { DeliveryZone } from "@/lib/deliveryZones";
import type {
  CategoryWithProducts,
  DeliveryType,
  ProductWithOptions,
  SelectedOptionItem,
} from "@/types/store";

type ManualOrigin = "counter" | "phone";
type ManualPayment = "cash" | "transfer" | "card";

interface PosStore {
  id: string;
  name: string;
  delivery_cost: number | null;
  /** Vacío = costo de envío único. */
  delivery_zones: DeliveryZone[];
}

interface CreateManualOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  store: PosStore;
  catalog: CategoryWithProducts[];
  onCreated: (order: AdminOrder) => void;
  /**
   * Abre el POS para sumar consumo a una mesa. Si al abrir el borrador no es de esta mesa,
   * se fuerza la modalidad Mesa, se precarga el número y se vacía el carrito anterior.
   */
  initialTableNumber?: string;
}

interface PosLine {
  key: string;
  product: ProductWithOptions;
  quantity: number;
  options: SelectedOptionItem[];
  notes: string;
  /** Precio unitario de referencia (base + opciones). El servidor recalcula. */
  unitPrice: number;
}

const ORDER_NOTES_MAX = 500;
const MAX_QTY = 99;
const TABLE_NUMBER_MAX = 20;

const ORIGIN_OPTIONS: Array<{ value: ManualOrigin; label: string; icon: LucideIcon }> = [
  { value: "counter", label: "Mostrador", icon: StoreIcon },
  { value: "phone", label: "Teléfono", icon: Phone },
];

const DELIVERY_OPTIONS: Array<{ value: DeliveryType; label: string; icon: LucideIcon }> = [
  { value: "dine_in", label: "Mesa", icon: UtensilsCrossed },
  { value: "take_away", label: "Retiro", icon: ShoppingBag },
  { value: "delivery", label: "Envío", icon: Bike },
];

const PAYMENT_OPTIONS: Array<{ value: ManualPayment; label: string; icon: LucideIcon }> = [
  { value: "cash", label: "Efectivo", icon: Banknote },
  { value: "transfer", label: "Transferencia", icon: Landmark },
  { value: "card", label: "Débito / Crédito", icon: CreditCard },
];

const INPUT_CLASS =
  "w-full min-h-[44px] px-3.5 py-2.5 bg-background border rounded-xl text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-brand focus:bg-surface transition-colors";

function lineKey(productId: string, options: SelectedOptionItem[], notes: string) {
  const ids = options.map((o) => o.id).sort().join(",");
  return `${productId}|${ids}|${notes.trim()}`;
}

function visibleGroups(product: ProductWithOptions) {
  return product.option_groups.filter((g) => g.items.length > 0);
}

export function CreateManualOrderModal({
  isOpen,
  onClose,
  store,
  catalog,
  onCreated,
  initialTableNumber,
}: CreateManualOrderModalProps) {
  const titleId = useId();
  const ids = {
    table: useId(),
    name: useId(),
    phone: useId(),
    address: useId(),
    zone: useId(),
    cash: useId(),
    notes: useId(),
  };
  const searchRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLInputElement>(null);

  // Catálogo
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState<string>("all");
  const [configuring, setConfiguring] = useState<ProductWithOptions | null>(null);

  // Carrito
  const [lines, setLines] = useState<PosLine[]>([]);

  // Datos del pedido
  const [origin, setOrigin] = useState<ManualOrigin>("counter");
  const [deliveryType, setDeliveryType] = useState<DeliveryType>("take_away");
  const [tableInput, setTableInput] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryZoneId, setDeliveryZoneId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<ManualPayment>("cash");
  const [cashInput, setCashInput] = useState("");
  const [notes, setNotes] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const submittingRef = useRef(false);

  // Apertura desde una mesa: se ajusta el borrador durante el render (patrón de React para
  // derivar estado de props) en cada apertura. Si el borrador ya es de esa mesa, se conserva.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    const requestedTable = isOpen && initialTableNumber ? normalizeTableNumber(initialTableNumber) : "";
    const sameDraft =
      deliveryType === "dine_in" && normalizeTableNumber(tableInput) === requestedTable;
    if (requestedTable && !sameDraft) {
      setDeliveryType("dine_in");
      setTableInput(requestedTable);
      setLines([]);
      setNotes("");
      setConfiguring(null);
      setShowErrors(false);
    }
  }

  // Escape (cierra primero el panel de opciones), bloqueo de scroll, foco inicial y restauración
  const configuringRef = useRef(configuring);
  useEffect(() => {
    configuringRef.current = configuring;
  }, [configuring]);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const raf = requestAnimationFrame(() => searchRef.current?.focus());

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (configuringRef.current) setConfiguring(null);
      else if (!submittingRef.current) onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [isOpen]);

  // Al volver del panel de opciones, el foco regresa al buscador
  const wasConfiguring = useRef(false);
  useEffect(() => {
    if (wasConfiguring.current && !configuring) searchRef.current?.focus();
    wasConfiguring.current = Boolean(configuring);
  }, [configuring]);

  const normalizedQuery = normalizeSearch(query);
  const products = useMemo(() => {
    const source =
      categoryId === "all" ? catalog : catalog.filter((cat) => cat.id === categoryId);
    const all = source.flatMap((cat) => cat.products);
    if (!normalizedQuery) return all;
    return all.filter((p) => normalizeSearch(p.name).includes(normalizedQuery));
  }, [catalog, categoryId, normalizedQuery]);

  const qtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of lines) map.set(line.product.id, (map.get(line.product.id) ?? 0) + line.quantity);
    return map;
  }, [lines]);

  // Totales de referencia (el servidor recalcula con precios de la DB)
  const isDelivery = deliveryType === "delivery";
  const isDineIn = deliveryType === "dine_in";
  const tableNumber = normalizeTableNumber(tableInput);
  const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  const hasZones = store.delivery_zones.length > 0;
  const selectedZone = store.delivery_zones.find((z) => z.id === deliveryZoneId) ?? null;
  const deliveryFee = isDelivery
    ? hasZones
      ? (selectedZone?.fee ?? 0)
      : Number(store.delivery_cost ?? 0)
    : 0;
  const total = subtotal + deliveryFee;

  // En mesa el pago se define al cobrar: no hay forma de pago ni "abona con"
  const isCash = !isDineIn && paymentMethod === "cash";
  const cashAmount = isCash ? parseAmountInput(cashInput) : null;
  const cashTooLow = isCash && cashInput.trim() !== "" && (cashAmount === null || cashAmount < total);
  const change = cashAmount !== null && !cashTooLow ? formatChange(total, cashAmount) : null;

  const phoneDigitsCount = customerPhone.replace(/\D/g, "").length;
  const errors = {
    table: isDineIn && !tableNumber ? "Ingresá el número de mesa." : null,
    phone:
      isDelivery && customerPhone.trim() && phoneDigitsCount < 8
        ? "Ingresá un teléfono válido (mín. 8 dígitos) o dejalo vacío."
        : null,
    address:
      isDelivery && deliveryAddress.trim().length < 3
        ? "La dirección es obligatoria para envíos."
        : null,
    zone: isDelivery && hasZones && !selectedZone ? "Elegí la zona de envío." : null,
    cash: cashTooLow ? `El monto tiene que ser igual o mayor al total (${formatCurrencyARS(total)}).` : null,
  };
  const hasErrors = Boolean(errors.table || errors.phone || errors.address || errors.zone || errors.cash);

  const handleDeliveryTypeChange = (value: DeliveryType) => {
    setDeliveryType(value);
    if (value === "dine_in") requestAnimationFrame(() => tableRef.current?.focus());
  };

  const addLine = (
    product: ProductWithOptions,
    options: SelectedOptionItem[],
    quantity: number,
    itemNotes: string,
  ) => {
    const key = lineKey(product.id, options, itemNotes);
    const unitPrice = product.base_price + options.reduce((s, o) => s + (o.price ?? 0), 0);
    setLines((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        return prev.map((l) =>
          l.key === key ? { ...l, quantity: Math.min(MAX_QTY, l.quantity + quantity) } : l,
        );
      }
      return [...prev, { key, product, quantity, options, notes: itemNotes, unitPrice }];
    });
  };

  const handleProductTap = (product: ProductWithOptions) => {
    if (visibleGroups(product).length > 0) {
      setConfiguring(product);
      return;
    }
    addLine(product, [], 1, "");
  };

  const changeQty = (key: string, delta: number) => {
    setLines((prev) =>
      prev.flatMap((l) => {
        if (l.key !== key) return [l];
        const quantity = l.quantity + delta;
        if (quantity <= 0) return [];
        return [{ ...l, quantity: Math.min(MAX_QTY, quantity) }];
      }),
    );
  };

  const removeLine = (key: string) => setLines((prev) => prev.filter((l) => l.key !== key));

  const resetAll = () => {
    setQuery("");
    setCategoryId("all");
    setConfiguring(null);
    setLines([]);
    setOrigin("counter");
    setDeliveryType("take_away");
    setTableInput("");
    setCustomerName("");
    setCustomerPhone("");
    setDeliveryAddress("");
    setDeliveryZoneId("");
    setPaymentMethod("cash");
    setCashInput("");
    setNotes("");
    setShowErrors(false);
  };

  const handleSubmit = async () => {
    if (submittingRef.current || lines.length === 0) return;
    if (hasErrors) {
      setShowErrors(true);
      if (errors.table) tableRef.current?.focus();
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      // Cada modalidad manda sólo sus campos (el servidor igual ignora lo que no corresponde)
      const res = await createManualOrder({
        storeId: store.id,
        origin: isDineIn ? "counter" : origin,
        deliveryType,
        tableNumber: isDineIn ? tableNumber : undefined,
        customerName: isDineIn ? undefined : customerName.trim() || undefined,
        customerPhone: isDelivery ? customerPhone.trim() || undefined : undefined,
        deliveryAddress: isDelivery ? deliveryAddress.trim() : null,
        deliveryZoneId: isDelivery && selectedZone ? selectedZone.id : null,
        paymentMethod: isDineIn ? "cash" : paymentMethod,
        cashAmount: isCash ? cashAmount : null,
        notes: notes.trim() || null,
        items: lines.map((l) => ({
          product_id: l.product.id,
          quantity: l.quantity,
          selected_options: l.options.map(({ id, group_id }) => ({ id, group_id })),
          notes: l.notes || null,
        })),
      });

      if (res.success) {
        toast.success(
          isDineIn ? `Comanda #${res.order.id} sumada a Mesa ${tableNumber}` : `Pedido #${res.order.id} cargado`,
        );
        onCreated(res.order);
        resetAll();
        onClose();
      } else {
        toast.error(res.error || "No se pudo cargar el pedido.");
      }
    } catch {
      toast.error("No hay conexión con el servidor. Intentá de nuevo.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (!isOpen || typeof document === "undefined") return null;

  const confirmDisabled = lines.length === 0 || submitting;
  const itemCount = lines.reduce((s, l) => s + l.quantity, 0);

  const confirmButton = (
    <button
      type="button"
      onClick={handleSubmit}
      disabled={confirmDisabled}
      className="w-full min-h-[52px] px-5 rounded-full bg-brand text-brand-contrast font-semibold text-sm flex items-center justify-between hover:bg-brand-dark disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
    >
      {submitting ? (
        <span className="mx-auto inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Cargando pedido…
        </span>
      ) : (
        <>
          <span className="truncate">
            {isDineIn ? (tableNumber ? `Sumar a Mesa ${tableNumber}` : "Sumar a la mesa") : "Confirmar pedido"}
          </span>
          <span className="font-serif text-base tabular-nums">{formatCurrencyARS(total)}</span>
        </>
      )}
    </button>
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-sm flex items-stretch lg:items-center justify-center lg:p-6 animate-fade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full h-dvh lg:h-[90vh] lg:max-w-6xl bg-surface lg:border lg:border-border lg:rounded-3xl shadow-xl text-text-primary flex flex-col overflow-hidden"
      >
        {/* Cabecera */}
        <header className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-border">
          <div className="min-w-0">
            <p className="eyebrow text-brand-fg">Mostrador</p>
            <h2 id={titleId} className="font-serif text-xl sm:text-2xl text-text-primary truncate">
              Nuevo pedido
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Cerrar"
            className="min-h-[44px] min-w-[44px] rounded-full text-text-secondary hover:text-text-primary hover:bg-surface-2 transition-colors flex items-center justify-center disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* Cuerpo: una columna con scroll en mobile, dos columnas independientes en desktop */}
        <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden lg:grid lg:grid-cols-[minmax(0,1fr)_420px] lg:grid-rows-[minmax(0,1fr)]">
          <PosCatalogPanel
            catalog={catalog}
            products={products}
            query={query}
            onQueryChange={setQuery}
            categoryId={categoryId}
            onCategoryChange={setCategoryId}
            qtyByProduct={qtyByProduct}
            onProductTap={handleProductTap}
            searchRef={searchRef}
          />

          {/* Resumen + datos */}
          <section aria-label="Resumen del pedido" className="lg:flex lg:flex-col lg:min-h-0 border-t border-border lg:border-t-0 bg-background/40">
            <div className="lg:flex-1 lg:overflow-y-auto px-4 sm:px-6 py-5 space-y-6">
              {/* Líneas */}
              <div className="rounded-2xl border border-border bg-surface px-4 py-3">
                <div className="flex items-baseline justify-between">
                  <p className="eyebrow text-text-tertiary">Pedido</p>
                  <p className="text-xs text-text-tertiary tabular-nums">
                    {itemCount} {itemCount === 1 ? "ítem" : "ítems"}
                  </p>
                </div>

                {lines.length === 0 ? (
                  <p className="py-6 text-center font-serif italic text-text-secondary">
                    Tocá un producto para sumarlo.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-dashed divide-border-strong/70">
                    {lines.map((line) => (
                      <li key={line.key} className="py-3">
                        <div className="flex items-baseline gap-2">
                          <span className="text-sm font-medium text-text-primary">{line.product.name}</span>
                          <span className="leader" aria-hidden="true" />
                          <span className="text-sm font-semibold tabular-nums">
                            {formatCurrencyARS(line.unitPrice * line.quantity)}
                          </span>
                        </div>
                        {line.options.length > 0 && (
                          <p className="text-xs text-text-secondary mt-0.5">
                            {line.options.map((o) => o.name).join(" · ")}
                          </p>
                        )}
                        {line.notes && (
                          <p className="text-xs font-serif italic text-warning-fg mt-0.5">“{line.notes}”</p>
                        )}
                        <div className="mt-1.5 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => changeQty(line.key, -1)}
                            aria-label={line.quantity > 1 ? "Restar uno" : `Quitar ${line.product.name}`}
                            className="w-11 h-11 rounded-full border border-border flex items-center justify-center text-text-secondary hover:text-text-primary hover:border-border-strong transition-colors"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-8 text-center text-sm font-semibold tabular-nums">{line.quantity}</span>
                          <button
                            type="button"
                            onClick={() => changeQty(line.key, 1)}
                            disabled={line.quantity >= MAX_QTY}
                            aria-label="Sumar uno"
                            className="w-11 h-11 rounded-full border border-border flex items-center justify-center text-text-secondary hover:text-text-primary hover:border-border-strong disabled:opacity-30 transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <span className="ml-1 text-xs text-text-tertiary tabular-nums">
                            × {formatCurrencyARS(line.unitPrice)}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeLine(line.key)}
                            aria-label={`Quitar ${line.product.name}`}
                            className="ml-auto w-11 h-11 rounded-full flex items-center justify-center text-text-tertiary hover:text-error hover:bg-error-soft transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="perforation my-3" />
                <dl className="space-y-1 text-sm">
                  <div className="flex justify-between text-text-secondary">
                    <dt>Subtotal</dt>
                    <dd className="tabular-nums">{formatCurrencyARS(subtotal)}</dd>
                  </div>
                  {isDelivery && (
                    <div className="flex justify-between text-text-secondary">
                      <dt>Envío</dt>
                      <dd className="tabular-nums">
                        {hasZones && !selectedZone
                          ? "Elegí la zona"
                          : deliveryFee > 0
                            ? formatCurrencyARS(deliveryFee)
                            : hasZones
                              ? "Gratis"
                              : "A convenir"}
                      </dd>
                    </div>
                  )}
                  <div className="flex items-baseline justify-between pt-1">
                    <dt className="eyebrow text-text-primary">Total</dt>
                    <dd className="font-serif text-2xl tabular-nums text-text-primary">
                      {formatCurrencyARS(total)}
                    </dd>
                  </div>
                </dl>
                <p className="mt-1 text-[11px] text-text-tertiary">El total final lo calcula el sistema.</p>
              </div>

              {/* Datos */}
              <div className="space-y-4">
                <PosSegmented
                  label="Modalidad"
                  value={deliveryType}
                  options={DELIVERY_OPTIONS}
                  onChange={handleDeliveryTypeChange}
                />

                {isDineIn && (
                  <div className="rounded-2xl border border-brand/30 bg-brand-light/60 p-3">
                    <label htmlFor={ids.table} className="block text-xs font-semibold text-brand-fg mb-1">
                      N° de mesa
                    </label>
                    <input
                      ref={tableRef}
                      id={ids.table}
                      type="text"
                      maxLength={TABLE_NUMBER_MAX}
                      autoComplete="off"
                      required
                      value={tableInput}
                      onChange={(e) => setTableInput(e.target.value)}
                      placeholder="30, Barra 2…"
                      aria-invalid={showErrors && errors.table ? true : undefined}
                      aria-describedby={`${ids.table}-hint`}
                      className={`${INPUT_CLASS} min-h-[52px] font-serif text-2xl uppercase ${
                        showErrors && errors.table ? "border-error" : "border-border"
                      }`}
                    />
                    <p id={`${ids.table}-hint`} aria-live="polite" className="mt-1 text-xs">
                      {showErrors && errors.table ? (
                        <span className="text-error">{errors.table}</span>
                      ) : tableNumber ? (
                        <span className="text-text-secondary">
                          Se cargará como <strong className="font-semibold text-text-primary">Mesa {tableNumber}</strong>
                        </span>
                      ) : null}
                    </p>
                  </div>
                )}

                {!isDineIn && (
                <div>
                  <label htmlFor={ids.name} className="block text-xs font-medium text-text-secondary mb-1">
                    {isDelivery ? "Nombre (opcional)" : "Nombre o referencia (opcional)"}
                  </label>
                  <input
                    id={ids.name}
                    type="text"
                    maxLength={80}
                    autoComplete="off"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Cliente Mostrador"
                    className={`${INPUT_CLASS} border-border`}
                  />
                </div>
                )}

                {isDelivery && (
                <div>
                  <label htmlFor={ids.phone} className="block text-xs font-medium text-text-secondary mb-1">
                    Teléfono (opcional)
                  </label>
                  <input
                    id={ids.phone}
                    type="tel"
                    inputMode="tel"
                    maxLength={30}
                    autoComplete="off"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="261 123 4567"
                    aria-invalid={showErrors && errors.phone ? true : undefined}
                    className={`${INPUT_CLASS} tabular-nums ${
                      showErrors && errors.phone ? "border-error" : "border-border"
                    }`}
                  />
                  {showErrors && errors.phone && <p className="text-[11px] text-error mt-1">{errors.phone}</p>}
                </div>
                )}

                {isDelivery && (
                  <div>
                    <label htmlFor={ids.address} className="block text-xs font-medium text-text-secondary mb-1">
                      Dirección de entrega
                    </label>
                    <input
                      id={ids.address}
                      type="text"
                      maxLength={200}
                      autoComplete="off"
                      required
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="Calle, número, piso/depto"
                      aria-invalid={showErrors && errors.address ? true : undefined}
                      className={`${INPUT_CLASS} ${
                        showErrors && errors.address ? "border-error" : "border-border"
                      }`}
                    />
                    {showErrors && errors.address && (
                      <p className="text-[11px] text-error mt-1">{errors.address}</p>
                    )}
                  </div>
                )}

                {isDelivery && hasZones && (
                  <div>
                    <label htmlFor={ids.zone} className="block text-xs font-medium text-text-secondary mb-1">
                      Zona de envío
                    </label>
                    <select
                      id={ids.zone}
                      required
                      value={deliveryZoneId}
                      onChange={(e) => setDeliveryZoneId(e.target.value)}
                      aria-invalid={showErrors && errors.zone ? true : undefined}
                      aria-describedby={showErrors && errors.zone ? `${ids.zone}-error` : undefined}
                      className={`${INPUT_CLASS} ${showErrors && errors.zone ? "border-error" : "border-border"}`}
                    >
                      <option value="" disabled>
                        Elegí la zona…
                      </option>
                      {store.delivery_zones.map((zone) => (
                        <option key={zone.id} value={zone.id}>
                          {zone.name} · {zone.fee > 0 ? formatCurrencyARS(zone.fee) : "gratis"}
                        </option>
                      ))}
                    </select>
                    {showErrors && errors.zone && (
                      <p id={`${ids.zone}-error`} className="text-[11px] text-error mt-1">
                        {errors.zone}
                      </p>
                    )}
                  </div>
                )}

                {!isDineIn && (
                  <>
                    <PosSegmented label="Origen" value={origin} options={ORIGIN_OPTIONS} onChange={setOrigin} />
                    <PosSegmented
                      label="Pago"
                      value={paymentMethod}
                      options={PAYMENT_OPTIONS}
                      onChange={setPaymentMethod}
                    />
                  </>
                )}

                {isCash && (
                  <div>
                    <label htmlFor={ids.cash} className="block text-xs font-medium text-text-secondary mb-1">
                      Abona con $ (opcional)
                    </label>
                    <input
                      id={ids.cash}
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={12}
                      value={cashInput}
                      onChange={(e) => setCashInput(e.target.value.replace(/[^\d.,]/g, ""))}
                      placeholder="10000"
                      aria-invalid={errors.cash ? true : undefined}
                      aria-describedby={`${ids.cash}-hint`}
                      className={`${INPUT_CLASS} tabular-nums ${errors.cash ? "border-error" : "border-border"}`}
                    />
                    <p id={`${ids.cash}-hint`} aria-live="polite" className="mt-1 text-xs tabular-nums">
                      {errors.cash ? (
                        <span className="text-error">{errors.cash}</span>
                      ) : change !== null ? (
                        <span className="text-success">
                          Vuelto: <strong className="font-semibold">{formatCurrencyARS(change)}</strong>
                        </span>
                      ) : null}
                    </p>
                  </div>
                )}

                <div>
                  <label htmlFor={ids.notes} className="block text-xs font-medium text-text-secondary mb-1">
                    Aclaraciones
                  </label>
                  <textarea
                    id={ids.notes}
                    rows={2}
                    maxLength={ORDER_NOTES_MAX}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Timbre 2B, entregar en mesa 4…"
                    className={`${INPUT_CLASS} border-border resize-none`}
                  />
                  <span className="block text-right text-[11px] text-text-tertiary tabular-nums">
                    {notes.length}/{ORDER_NOTES_MAX}
                  </span>
                </div>
              </div>
            </div>

            {/* Confirmar (desktop: al pie de la columna derecha) */}
            <div className="hidden lg:block shrink-0 border-t border-border bg-surface p-4">{confirmButton}</div>
          </section>
        </div>

        {/* Footer sticky mobile */}
        <div className="lg:hidden shrink-0 border-t border-border bg-surface px-4 pt-3 safe-bottom">
          {confirmButton}
        </div>

        {configuring && (
          <PosProductConfigurator
            key={configuring.id}
            product={configuring}
            onCancel={() => setConfiguring(null)}
            onAdd={({ options, quantity, notes: itemNotes }) => {
              addLine(configuring, options, quantity, itemNotes);
              setConfiguring(null);
            }}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}
