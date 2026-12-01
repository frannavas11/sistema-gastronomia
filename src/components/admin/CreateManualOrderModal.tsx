"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Search,
  Plus,
  Minus,
  Trash2,
  Check,
  ChevronLeft,
  Loader2,
  SlidersHorizontal,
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
import type { AdminOrder } from "@/types/orders";
import type {
  CategoryWithProducts,
  DeliveryType,
  ProductOptionItem,
  ProductWithOptions,
  SelectedOptionItem,
} from "@/types/store";

type ManualOrigin = "counter" | "phone";
type ManualPayment = "cash" | "transfer" | "card";

interface PosStore {
  id: string;
  name: string;
  delivery_cost: number | null;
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

const ITEM_NOTES_MAX = 150;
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

/** Botonera segmentada con estilo del panel. */
function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; icon: LucideIcon }>;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="block text-xs font-medium text-text-secondary mb-1.5">{label}</legend>
      <div
        className={`grid gap-1 rounded-xl bg-surface-2 p-1 border border-border ${
          options.length === 3 ? "grid-cols-3" : "grid-cols-2"
        }`}
      >
        {options.map((opt) => {
          const active = opt.value === value;
          const Icon = opt.icon;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(opt.value)}
              className={`min-h-[44px] px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                active
                  ? "bg-surface text-brand-fg shadow-xs font-semibold"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{opt.label}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Panel interno para configurar un producto con grupos de opciones. */
function ProductConfigurator({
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
  const groups = useMemo(() => visibleGroups(product), [product]);

  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [selection, setSelection] = useState<Record<string, ProductOptionItem[]>>(() => {
    const map: Record<string, ProductOptionItem[]> = {};
    for (const g of groups) {
      map[g.id] = g.is_required && g.items.length === 1 ? [g.items[0]] : [];
    }
    return map;
  });

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  const missing = groups.filter((g) => g.is_required && (selection[g.id]?.length ?? 0) === 0);
  const unitPrice =
    product.base_price +
    Object.values(selection)
      .flat()
      .reduce((sum, item) => sum + (item.price ?? 0), 0);

  const toggle = (groupId: string, item: ProductOptionItem, max: number | null) => {
    setSelection((prev) => {
      const current = prev[groupId] ?? [];
      if (current.some((i) => i.id === item.id)) {
        return { ...prev, [groupId]: current.filter((i) => i.id !== item.id) };
      }
      if (max === 1) return { ...prev, [groupId]: [item] };
      if (max !== null && current.length >= max) return prev;
      return { ...prev, [groupId]: [...current, item] };
    });
  };

  const handleAdd = () => {
    if (missing.length > 0) return;
    const options: SelectedOptionItem[] = groups.flatMap((g) =>
      (selection[g.id] ?? []).map((item) => ({
        id: item.id,
        name: item.name,
        price: item.price ?? 0,
        group_id: g.id,
        group_name: g.name,
      })),
    );
    onAdd({ options, quantity, notes: notes.trim() });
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
        {groups.map((group) => {
          const isSingle = group.max_selectable === 1;
          const selected = selection[group.id] ?? [];
          const isMissing = group.is_required && selected.length === 0;
          const atMax =
            !isSingle && group.max_selectable !== null && selected.length >= group.max_selectable;
          const rule = isSingle
            ? "Elegí 1"
            : group.max_selectable
              ? `Hasta ${group.max_selectable}`
              : "Elegí las que quieras";

          return (
            <fieldset key={group.id}>
              <div className="flex items-baseline justify-between gap-3">
                <legend className="font-serif text-lg text-text-primary">{group.name}</legend>
                <span
                  className={`eyebrow shrink-0 px-2 py-0.5 rounded-full ${
                    isMissing
                      ? "bg-brand-light text-brand-fg"
                      : group.is_required
                        ? "bg-success-soft text-success"
                        : "text-text-tertiary"
                  }`}
                >
                  {group.is_required ? (isMissing ? "Obligatorio" : "Listo") : "Opcional"}
                </span>
              </div>
              <p className="text-xs text-text-tertiary mt-0.5">{rule}</p>

              <div className="mt-2 divide-y divide-border border-y border-border">
                {group.items.map((item) => {
                  const isSelected = selected.some((i) => i.id === item.id);
                  const disabled = atMax && !isSelected;
                  return (
                    <label
                      key={item.id}
                      className={`flex items-center gap-3 min-h-[48px] py-2 select-none group/opt ${
                        disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
                      }`}
                    >
                      <input
                        type={isSingle && group.is_required ? "radio" : "checkbox"}
                        name={`pos-group-${group.id}`}
                        checked={isSelected}
                        disabled={disabled}
                        onChange={() => toggle(group.id, item, group.max_selectable)}
                        className="peer sr-only"
                      />
                      <span
                        className={`w-5 h-5 shrink-0 flex items-center justify-center border-[1.5px] transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-brand ring-offset-2 ${
                          isSingle ? "rounded-full" : "rounded-md"
                        } ${
                          isSelected
                            ? "border-brand bg-brand text-brand-contrast"
                            : "border-border-strong group-hover/opt:border-text-tertiary"
                        }`}
                      >
                        {isSelected &&
                          (isSingle ? (
                            <span className="w-2 h-2 rounded-full bg-current" />
                          ) : (
                            <Check className="w-3.5 h-3.5" strokeWidth={3} />
                          ))}
                      </span>
                      <span
                        className={`flex-1 text-sm ${
                          isSelected ? "text-text-primary font-medium" : "text-text-secondary"
                        }`}
                      >
                        {item.name}
                      </span>
                      <span className="text-sm tabular-nums text-text-secondary">
                        {item.price ? `+${formatCurrencyARS(item.price)}` : "—"}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}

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
          {missing.length > 0 && (
            <p className="text-xs text-brand-fg mb-2 text-center">
              Falta elegir: {missing.map((g) => g.name).join(", ")}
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
              disabled={missing.length > 0}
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
  const deliveryFee = isDelivery ? Number(store.delivery_cost ?? 0) : 0;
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
    cash: cashTooLow ? `El monto tiene que ser igual o mayor al total (${formatCurrencyARS(total)}).` : null,
  };
  const hasErrors = Boolean(errors.table || errors.phone || errors.address || errors.cash);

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
          {/* Catálogo */}
          <section aria-label="Catálogo" className="lg:overflow-y-auto lg:border-r lg:border-border">
            <div className="sticky top-0 z-[1] bg-surface px-4 sm:px-6 pt-4 pb-3 space-y-3 border-b border-border/60">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary pointer-events-none" />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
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
                        onClick={() => setCategoryId(cat.id)}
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
                    const hasOptions = visibleGroups(product).length > 0;
                    const inCart = qtyByProduct.get(product.id) ?? 0;
                    return (
                      <li key={product.id}>
                        <button
                          type="button"
                          onClick={() => handleProductTap(product)}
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
                        {deliveryFee > 0 ? formatCurrencyARS(deliveryFee) : "A convenir"}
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
                <Segmented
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
                    placeholder="11 1234 5678"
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

                {!isDineIn && (
                  <>
                    <Segmented label="Origen" value={origin} options={ORIGIN_OPTIONS} onChange={setOrigin} />
                    <Segmented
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
          <ProductConfigurator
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
