"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { cancelOrder, deleteOrder, updateOrderStatus } from "@/app/admin/actions";
import { NOT_CANCELLED_FILTER } from "@/lib/finances";
import { createClient } from "@/lib/supabase/client";
import { ADMIN_ORDER_SELECT, type AdminOrder } from "@/types/orders";
import type { CategoryWithProducts } from "@/types/store";
import { OrderTicket } from "./OrderTicket";
import { PrintableTicket, type PrintJob } from "./PrintableTicket";
import { CreateManualOrderModal } from "./CreateManualOrderModal";
import { OpenTableCard } from "./OpenTableCard";
import { CloseTableDialog } from "./CloseTableDialog";
import { useOrdersRealtime, type OrderRealtimeRow } from "./useOrdersRealtime";
import { groupOpenTables, nextStatus, panelStatus, type OpenTable } from "./orderUtils";

interface AdminOrdersClientProps {
  storeId: string;
  orders: AdminOrder[];
  limit: number;
  /** Datos mínimos del local para el POS de mostrador y los avisos por WhatsApp. */
  store: { id: string; name: string; delivery_cost: number | null };
  /** Catálogo vendible (activo y disponible) para cargar pedidos manuales. */
  posCatalog: CategoryWithProducts[];
  /** Pedidos de mesa sin cobrar (dine_in, paid_at null, no cancelados), más viejos primero. */
  openTableOrders: AdminOrder[];
}

type TabKey = "tables" | "all" | "pending" | "preparing" | "ready" | "delivered";

// "Mesas abiertas" va primera: en mobile la tira de pestañas scrollea y es lo que más usa la caja.
const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "tables", label: "Mesas abiertas" },
  { key: "all", label: "Todos" },
  { key: "pending", label: "Pendientes" },
  { key: "preparing", label: "En cocina" },
  { key: "ready", label: "Listos / En camino" },
  { key: "delivered", label: "Entregados" },
];

const EMPTY_STATES: Record<TabKey, { title: string; body: string }> = {
  tables: {
    title: "No hay mesas abiertas",
    body: "Cargá una comanda en modalidad Mesa desde el mostrador: la mesa queda acá hasta que la cobres.",
  },
  all: {
    title: "La cocina está tranquila",
    body: "Cuando entre un pedido desde la carta, el mostrador o por teléfono, va a aparecer acá.",
  },
  pending: { title: "Sin pendientes", body: "No hay pedidos esperando para pasar a cocina." },
  preparing: { title: "Nada en cocina", body: "Cuando pases un pedido a cocina, lo vas a ver acá." },
  ready: { title: "Nada listo todavía", body: "Los pedidos listos para retirar o en camino aparecen acá." },
  delivered: { title: "Sin entregas", body: "Los pedidos entregados quedan registrados en esta pestaña." },
};

const SOUND_KEY = "orders-sound";
const HIGHLIGHT_MS = 3000;

type AudioContextCtor = typeof AudioContext;

function createdAtMs(order: AdminOrder): number {
  return order.created_at ? new Date(order.created_at).getTime() : 0;
}

/** Une los últimos pedidos con las mesas abiertas (que pueden ser más viejas que el límite), sin duplicar ids. */
function mergeInitialOrders(orders: AdminOrder[], openTableOrders: AdminOrder[]): AdminOrder[] {
  const seen = new Set(orders.map((o) => o.id));
  const extra = openTableOrders.filter((o) => !seen.has(o.id));
  if (extra.length === 0) return orders;
  return [...orders, ...extra].sort((a, b) => createdAtMs(b) - createdAtMs(a));
}

function readSoundPref(): boolean {
  try {
    return window.localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

function writeSoundPref(enabled: boolean) {
  try {
    window.localStorage.setItem(SOUND_KEY, enabled ? "on" : "off");
  } catch {
    // Storage bloqueado: la preferencia vale sólo para esta sesión.
  }
}

export function AdminOrdersClient({
  storeId,
  orders: initialOrders,
  limit,
  store,
  posCatalog,
  openTableOrders,
}: AdminOrdersClientProps) {
  const [orders, setOrders] = useState<AdminOrder[]>(() =>
    mergeInitialOrders(initialOrders, openTableOrders),
  );
  const [tab, setTab] = useState<TabKey>("all");
  const [isPosOpen, setIsPosOpen] = useState(false);
  /** Mesa a la que se suma consumo desde el POS (undefined = pedido de mostrador normal). */
  const [posTable, setPosTable] = useState<string | undefined>(undefined);
  /** Mesa con el diálogo de cobro abierto. */
  const [closingTable, setClosingTable] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<Set<number>>(() => new Set());
  const [advancing, setAdvancing] = useState<Set<number>>(() => new Set());
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const ordersRef = useRef(orders);
  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);

  /** Pedidos modificados mientras corre una resincronización: su versión local es la más nueva. */
  const touchedRef = useRef(new Set<number>());
  const touch = useCallback((ids: Iterable<number>) => {
    for (const id of ids) touchedRef.current.add(id);
  }, []);

  // ─── Sonido (Web Audio) ────────────────────────────────────────────────────
  const audioCtxRef = useRef<AudioContext | null>(null);
  const soundRef = useRef(soundEnabled);
  useEffect(() => {
    soundRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    // La preferencia se lee en el cliente para no romper la hidratación
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSoundEnabled(readSoundPref());
  }, []);

  /** Crea o reanuda el AudioContext. Debe llamarse dentro de un gesto del usuario (autoplay). */
  const ensureAudio = useCallback(() => {
    if (typeof window === "undefined") return null;
    if (!audioCtxRef.current) {
      const Ctor: AudioContextCtor | undefined =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
      if (!Ctor) return null;
      audioCtxRef.current = new Ctor();
    }
    if (audioCtxRef.current.state === "suspended") {
      void audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  useEffect(() => {
    const unlock = () => ensureAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, [ensureAudio]);

  useEffect(
    () => () => {
      void audioCtxRef.current?.close().catch(() => {});
    },
    [],
  );

  const playChime = useCallback(() => {
    const ctx = audioCtxRef.current;
    if (!ctx || ctx.state !== "running") return;
    const tones = [880, 1320];
    const duration = 0.12;
    const start = ctx.currentTime + 0.02;
    tones.forEach((freq, i) => {
      const t0 = start + i * (duration + 0.04);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.08, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.02);
    });
  }, []);

  const toggleSound = () => {
    const next = !soundEnabled;
    ensureAudio();
    setSoundEnabled(next);
    writeSoundPref(next);
    if (next) {
      // Pequeña confirmación audible (el contexto se acaba de desbloquear con este click)
      setTimeout(playChime, 60);
    }
  };

  // ─── Highlight temporal ────────────────────────────────────────────────────
  const highlightTimers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = highlightTimers.current;
    return () => timers.forEach((t) => clearTimeout(t));
  }, []);

  const highlight = useCallback((id: number) => {
    setHighlighted((prev) => new Set(prev).add(id));
    const timers = highlightTimers.current;
    const existing = timers.get(id);
    if (existing) clearTimeout(existing);
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        setHighlighted((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }, HIGHLIGHT_MS),
    );
  }, []);

  const prependOrder = useCallback((order: AdminOrder) => {
    touch([order.id]);
    setOrders((prev) => (prev.some((o) => o.id === order.id) ? prev : [order, ...prev]));
  }, [touch]);

  // ─── Realtime ──────────────────────────────────────────────────────────────
  const supabaseRef = useRef<ReturnType<typeof createClient> | null>(null);

  const fetchOrder = useCallback(async (id: number): Promise<AdminOrder | null> => {
    if (!supabaseRef.current) supabaseRef.current = createClient();
    const { data, error } = await supabaseRef.current
      .from("orders")
      .select(ADMIN_ORDER_SELECT)
      .eq("id", id)
      .eq("store_id", storeId)
      .maybeSingle();
    if (error || !data) return null;
    return data as AdminOrder;
  }, [storeId]);

  const resyncRunning = useRef(false);
  const resyncQueued = useRef(false);

  /** Reemplaza la lista por la de la base: recupera lo que se perdió sin conexión (altas, cobros, bajas). */
  const resync = useCallback(async () => {
    if (resyncRunning.current) {
      resyncQueued.current = true;
      return;
    }
    resyncRunning.current = true;
    try {
      do {
        resyncQueued.current = false;
        touchedRef.current.clear();
        if (!supabaseRef.current) supabaseRef.current = createClient();
        const supabase = supabaseRef.current;
        const [recent, openTablesResult] = await Promise.all([
          supabase
            .from("orders")
            .select(ADMIN_ORDER_SELECT)
            .eq("store_id", storeId)
            .order("created_at", { ascending: false })
            .limit(limit),
          supabase
            .from("orders")
            .select(ADMIN_ORDER_SELECT)
            .eq("store_id", storeId)
            .eq("delivery_type", "dine_in")
            .is("paid_at", null)
            .or(NOT_CANCELLED_FILTER)
            .order("created_at", { ascending: true }),
        ]);
        // Sin conexión se conserva lo que hay: se reintenta en la próxima señal
        if (recent.error || openTablesResult.error) continue;

        const fresh = mergeInitialOrders(
          recent.data as AdminOrder[],
          openTablesResult.data as AdminOrder[],
        );
        const touched = new Set(touchedRef.current);
        const known = new Set(ordersRef.current.map((o) => o.id));
        const newest = Math.max(0, ...known);
        // Ids crecientes: más nuevo que todo lo visto = entró mientras no había conexión
        const missed = fresh.filter((o) => o.id > newest && !touched.has(o.id));

        setOrders((prev) => {
          const local = new Map(prev.filter((o) => touched.has(o.id)).map((o) => [o.id, o]));
          const merged: AdminOrder[] = [];
          for (const order of fresh) {
            if (!touched.has(order.id)) {
              merged.push(order);
              continue;
            }
            const mine = local.get(order.id);
            if (mine) merged.push(mine); // si no está, se borró acá
            local.delete(order.id);
          }
          return [...local.values(), ...merged].sort((a, b) => createdAtMs(b) - createdAtMs(a));
        });

        if (missed.length > 0) {
          missed.forEach((o) => highlight(o.id));
          toast(
            missed.length === 1
              ? `Nuevo pedido #${missed[0].id}`
              : `Entraron ${missed.length} pedidos nuevos`,
          );
          if (soundRef.current) playChime();
        }
      } while (resyncQueued.current);
    } finally {
      resyncRunning.current = false;
    }
  }, [storeId, limit, highlight, playChime]);

  const handleInsert = useCallback(
    async ({ id }: { id: number }) => {
      if (ordersRef.current.some((o) => o.id === id)) return;

      let order = await fetchOrder(id);
      // Los ítems se insertan después de la cabecera: si todavía no están, un reintento
      if (order && order.order_items.length === 0) {
        await new Promise((r) => setTimeout(r, 800));
        order = (await fetchOrder(id)) ?? order;
      }
      if (!order) {
        // No se pudo traer: se recupera con la lista completa en vez de perderlo
        void resync();
        return;
      }
      if (ordersRef.current.some((o) => o.id === id)) return;

      // Las comandas de mesa se suman solas a su mesa (la agrupación es derivada)
      prependOrder(order);
      highlight(order.id);
      toast(
        order.delivery_type === "dine_in" && order.table_number
          ? `Nueva comanda #${order.id} · Mesa ${order.table_number}`
          : `Nuevo pedido #${order.id}`,
      );
      if (soundRef.current) playChime();
    },
    [fetchOrder, prependOrder, highlight, playChime, resync],
  );

  const handleUpdate = useCallback((row: OrderRealtimeRow) => {
    touch([row.id]);
    // Sincroniza estado de cocina y cobro: una mesa cobrada desde otra caja desaparece de "Mesas abiertas"
    setOrders((prev) =>
      prev.map((o) =>
        o.id === row.id
          ? {
              ...o,
              status: row.status !== undefined ? row.status : o.status,
              cash_amount: row.cash_amount !== undefined ? row.cash_amount : o.cash_amount,
              paid_at: row.paid_at !== undefined ? row.paid_at : o.paid_at,
              payment_method:
                row.payment_method !== undefined && row.payment_method !== null
                  ? row.payment_method
                  : o.payment_method,
            }
          : o,
      ),
    );
    // Si la mesa del diálogo de cobro se cobró en otro lado, se cierra el diálogo
    if (row.paid_at && row.table_number) {
      setClosingTable((current) => (current === row.table_number ? null : current));
    }
  }, [touch]);

  const isOffline = useOrdersRealtime({
    storeId,
    onInsert: handleInsert,
    onUpdate: handleUpdate,
    onResync: resync,
  });

  // ─── Acciones ──────────────────────────────────────────────────────────────
  const handleDelete = async (orderId: number) => {
    try {
      const res = await deleteOrder(storeId, orderId);
      if (res.success) {
        touch([orderId]);
        setOrders((prev) => prev.filter((o) => o.id !== orderId));
        toast.success(`Pedido #${orderId} eliminado.`);
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error("No hay conexión con el servidor. Intentá de nuevo.");
    }
  };

  const handleCancel = async (orderId: number) => {
    try {
      const res = await cancelOrder(storeId, orderId);
      if (res.success) {
        touch([orderId]);
        setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: res.status } : o)));
        toast.success(`Pedido #${orderId} cancelado.`);
      } else {
        toast.error(res.error || "No se pudo cancelar el pedido.");
      }
    } catch {
      toast.error("No hay conexión con el servidor. Intentá de nuevo.");
    }
  };

  const handleAdvance = async (order: AdminOrder) => {
    const next = nextStatus(panelStatus(order.status));
    if (!next || advancing.has(order.id)) return;
    const previous = order.status;

    touch([order.id]);
    setAdvancing((prev) => new Set(prev).add(order.id));
    setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status: next } : o)));

    let ok = false;
    let errorMsg = "No se pudo actualizar el estado del pedido.";
    try {
      const res = await updateOrderStatus(storeId, order.id, next);
      ok = res.success;
      if (!res.success) errorMsg = res.error || errorMsg;
    } catch {
      errorMsg = "No hay conexión con el servidor. Intentá de nuevo.";
    }

    touch([order.id]);
    if (!ok) {
      // Sólo si sigue en el estado optimista: pudo cancelarse desde otra caja mientras tanto
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id && o.status === next ? { ...o, status: previous } : o)),
      );
      toast.error(errorMsg);
    }
    setAdvancing((prev) => {
      const nextSet = new Set(prev);
      nextSet.delete(order.id);
      return nextSet;
    });
  };

  // ─── Mesas ─────────────────────────────────────────────────────────────────
  const openTables = useMemo(() => groupOpenTables(orders), [orders]);
  const closingGroup = closingTable
    ? (openTables.find((t) => t.tableNumber === closingTable) ?? null)
    : null;

  const openPos = (tableNumber?: string) => {
    setPosTable(tableNumber);
    setIsPosOpen(true);
  };

  const handleTableClosed = ({
    closedIds,
    paidAt,
    paymentMethod,
  }: {
    closedIds: number[];
    paidAt: string;
    paymentMethod: string;
  }) => {
    const ids = new Set(closedIds);
    touch(ids);
    setOrders((prev) =>
      prev.map((o) =>
        ids.has(o.id) ? { ...o, paid_at: paidAt, payment_method: paymentMethod, status: "delivered" } : o,
      ),
    );
  };

  // ─── Impresión ─────────────────────────────────────────────────────────────
  const printOrder = useCallback((order: AdminOrder) => setPrintJob({ kind: "order", order }), []);
  const printTableBill = useCallback(
    (table: OpenTable) =>
      setPrintJob({
        kind: "table-bill",
        tableNumber: table.tableNumber,
        orders: table.orders,
        printedAt: new Date().toISOString(),
      }),
    [],
  );

  useEffect(() => {
    if (!printJob) return;
    const clear = () => setPrintJob(null);
    window.addEventListener("afterprint", clear, { once: true });
    const raf = requestAnimationFrame(() => {
      window.print();
      // Fallback para navegadores que no disparan afterprint (o donde print() no bloquea):
      // el ticket queda oculto fuera de @media print y se limpia en la próxima interacción.
      window.addEventListener("pointerdown", clear, { once: true });
    });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("afterprint", clear);
      window.removeEventListener("pointerdown", clear);
    };
  }, [printJob]);

  // ─── Filtros ───────────────────────────────────────────────────────────────
  const counts = useMemo(() => {
    const c: Record<TabKey, number> = {
      // Mesas distintas, no comandas
      tables: openTables.length,
      all: orders.length,
      pending: 0,
      preparing: 0,
      ready: 0,
      delivered: 0,
    };
    for (const o of orders) {
      const s = panelStatus(o.status);
      if (s !== "cancelled") c[s] += 1;
    }
    return c;
  }, [orders, openTables]);

  const visibleOrders = useMemo(
    () =>
      tab === "tables"
        ? []
        : tab === "all"
          ? orders
          : orders.filter((o) => panelStatus(o.status) === tab),
    [orders, tab],
  );

  const isEmpty = tab === "tables" ? openTables.length === 0 : visibleOrders.length === 0;
  const empty = EMPTY_STATES[tab];

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 animate-rise">
        <div>
          <p className="eyebrow text-brand-fg">Comandas</p>
          <h1 className="mt-2 font-serif text-4xl sm:text-5xl text-text-primary tracking-tight">Pedidos</h1>
          <p className="mt-2 text-text-secondary">
            Cada pedido que entra desde la carta, el mostrador o por teléfono, con su detalle completo.
          </p>
          <p className="mt-1 font-serif italic text-sm text-text-tertiary">
            {orders.length} {orders.length === 1 ? "pedido" : "pedidos"}
            {initialOrders.length >= limit && ` (últimos ${limit})`}
          </p>
          {isOffline && (
            <p role="status" className="mt-2 text-sm text-warning-fg">
              Sin conexión en vivo: reintentando. Los pedidos nuevos pueden demorar en aparecer.
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleSound}
            aria-pressed={soundEnabled}
            aria-label={soundEnabled ? "Silenciar aviso de pedidos nuevos" : "Activar sonido de pedidos nuevos"}
            title={soundEnabled ? "Sonido activado" : "Sonido silenciado"}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-2 transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={() => openPos()}
            className="flex-1 sm:flex-none min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-brand-contrast bg-brand hover:bg-brand-dark transition-colors shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo pedido (Mostrador)</span>
          </button>
        </div>
      </header>

      <div
        role="tablist"
        aria-label="Filtrar pedidos por estado"
        className="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-1"
        onKeyDown={(e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          const idx = TABS.findIndex((t) => t.key === tab);
          const nextIdx = (idx + (e.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length;
          setTab(TABS[nextIdx].key);
          document.getElementById(`orders-tab-${TABS[nextIdx].key}`)?.focus();
        }}
      >
        {TABS.map((t) => {
          const active = t.key === tab;
          return (
            <button
              key={t.key}
              id={`orders-tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls="orders-panel"
              tabIndex={active ? 0 : -1}
              onClick={() => setTab(t.key)}
              className={`shrink-0 min-h-[44px] px-4 rounded-full border text-sm font-medium whitespace-nowrap inline-flex items-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                active
                  ? "bg-brand border-brand text-brand-contrast"
                  : "bg-surface border-border text-text-secondary hover:text-text-primary hover:border-border-strong"
              }`}
            >
              {t.label}
              <span
                className={`min-w-[22px] h-[22px] px-1.5 rounded-full text-[11px] font-bold tabular-nums inline-flex items-center justify-center ${
                  active ? "bg-surface/20 text-brand-contrast" : "bg-surface-2 text-text-tertiary"
                }`}
              >
                {counts[t.key]}
              </span>
            </button>
          );
        })}
      </div>

      <div id="orders-panel" role="tabpanel" aria-labelledby={`orders-tab-${tab}`}>
        {isEmpty ? (
          <div className="py-20 text-center border-y border-border">
            <p className="font-serif text-3xl text-text-primary">{empty.title}</p>
            <p className="mt-2 font-serif italic text-text-secondary">{empty.body}</p>
          </div>
        ) : tab === "tables" ? (
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {openTables.map((table) => (
              <OpenTableCard
                key={table.tableNumber}
                table={table}
                highlighted={table.orders.some((o) => highlighted.has(o.id))}
                onAddItems={openPos}
                onPrintBill={printTableBill}
                onCloseTable={setClosingTable}
              />
            ))}
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {visibleOrders.map((order) => (
              <OrderTicket
                key={order.id}
                order={order}
                storeName={store.name}
                highlighted={highlighted.has(order.id)}
                advancing={advancing.has(order.id)}
                onAdvance={handleAdvance}
                onPrint={printOrder}
                onCancel={handleCancel}
                onDelete={handleDelete}
              />
            ))}
          </div>
        )}
      </div>

      <CreateManualOrderModal
        isOpen={isPosOpen}
        onClose={() => setIsPosOpen(false)}
        store={store}
        catalog={posCatalog}
        initialTableNumber={posTable}
        onCreated={(order) => {
          prependOrder(order);
          highlight(order.id);
          const isTable = order.delivery_type === "dine_in";
          setTab((t) => (t === "all" || t === "pending" || (isTable && t === "tables") ? t : "all"));
        }}
      />

      {closingGroup && (
        <CloseTableDialog
          key={closingGroup.tableNumber}
          storeId={storeId}
          tableNumber={closingGroup.tableNumber}
          total={closingGroup.total}
          orderIds={closingGroup.orders.map((o) => o.id)}
          onStale={resync}
          onClose={() => setClosingTable(null)}
          onClosed={handleTableClosed}
        />
      )}

      {printJob && <PrintableTicket {...printJob} storeName={store.name} />}
    </div>
  );
}
