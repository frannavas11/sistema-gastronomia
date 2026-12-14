"use client";

import { useState } from "react";
import { CalendarCog, CalendarPlus, ExternalLink, KeyRound, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import {
  renewStore,
  resetOwnerPassword,
  setStoreActive,
  updateStoreSubscription,
} from "@/app/superadmin/actions";
import { dayKeyAR, normalizeSearch } from "@/lib/format";
import {
  PLAN_LABELS,
  RENEWAL_DAYS,
  daysUntilExpiry,
  subscriptionStatus,
  type StorePlan,
} from "@/lib/subscription";
import type { StoreCredentials, SuperadminStore } from "@/types/superadmin";
import { ConfirmDialog, EditSubscriptionModal, type ConfirmKind } from "./StoreDialogs";
import { StoreCredentialsCard } from "./StoreCredentialsCard";
import { SuperadminModal } from "./SuperadminModal";
import { INPUT_CLASS, NETWORK_ERROR } from "./styles";

interface StoresTableProps {
  /** null = no se pudieron cargar. */
  stores: SuperadminStore[] | null;
  baseUrl: string;
  /** Hora del servidor: los vencimientos se calculan igual en ambos renders. */
  nowIso: string;
}

type StorePatch = Partial<Pick<SuperadminStore, "is_active" | "plan" | "paid_until">>;

type Dialog =
  | { kind: ConfirmKind; store: SuperadminStore }
  | { kind: "edit"; store: SuperadminStore }
  | { kind: "credentials"; credentials: StoreCredentials };

function formatDay(iso: string): string {
  return dayKeyAR(iso).split("-").reverse().join("/");
}

const TONES = {
  neutral: "bg-surface-2 text-text-secondary border-border",
  success: "bg-success-soft text-success border-success-border",
  warning: "bg-warning-soft text-warning-fg border-warning-border",
  error: "bg-error-soft text-error border-error-border",
} as const;
type Tone = keyof typeof TONES;

/** Vencimiento, independiente de la suspensión manual (que tiene su propio control). */
function expiryInfo(
  paidUntil: string | null,
  now: Date,
): { date: string | null; label: string; tone: Tone } {
  if (paidUntil === null) return { date: null, label: "Sin vencimiento", tone: "neutral" };
  const date = formatDay(paidUntil);
  const status = subscriptionStatus({ is_active: true, paid_until: paidUntil }, now);
  if (status === "expired") return { date, label: "Vencido", tone: "error" };
  if (status === "grace") return { date, label: "Vencido, en gracia", tone: "warning" };
  if (status === "expiring") {
    const days = daysUntilExpiry({ paid_until: paidUntil }, now) ?? 0;
    const label = days <= 0 ? "Vence hoy" : `Vence en ${days} ${days === 1 ? "día" : "días"}`;
    return { date, label, tone: "warning" };
  }
  return { date, label: "Al día", tone: "success" };
}

function Badge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap tabular-nums ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

function StoreIdentity({ store }: { store: SuperadminStore }) {
  return (
    <div className="min-w-0">
      <p className="font-serif text-xl leading-tight text-text-primary break-words">{store.name}</p>
      <a
        href={`/${store.slug}`}
        target="_blank"
        rel="noopener noreferrer"
        className="min-h-[44px] inline-flex items-center gap-1.5 text-sm text-brand-fg hover:underline underline-offset-4 break-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded"
      >
        /{store.slug}
        <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="sr-only">(se abre en otra pestaña)</span>
      </a>
      <p className="text-xs text-text-secondary break-all">{store.owner_email ?? "Sin email"}</p>
    </div>
  );
}

function ExpiryCell({ store, now }: { store: SuperadminStore; now: Date }) {
  const info = expiryInfo(store.paid_until, now);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {info.date && <span className="text-sm text-text-primary tabular-nums">{info.date}</span>}
      <Badge tone={info.tone}>{info.label}</Badge>
      {store.auto_billing && <Badge tone="success">Débito automático</Badge>}
    </div>
  );
}

function OpenBadge({ store }: { store: SuperadminStore }) {
  const isOpen = store.is_open !== false;
  return <Badge tone={isOpen ? "success" : "neutral"}>{isOpen ? "Abierto" : "Cerrado"}</Badge>;
}

interface RowProps {
  store: SuperadminStore;
  pending: boolean;
  onToggle: (store: SuperadminStore) => void;
  onRenew: (store: SuperadminStore) => void;
  onEdit: (store: SuperadminStore) => void;
  onReset: (store: SuperadminStore) => void;
}

function ActiveSwitch({ store, pending, onToggle }: Pick<RowProps, "store" | "pending" | "onToggle">) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={store.is_active}
      aria-label={`Servicio activo de ${store.name}`}
      onClick={() => onToggle(store)}
      disabled={pending}
      className="min-h-[44px] inline-flex items-center gap-2.5 rounded-full text-sm font-medium disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
    >
      <span
        aria-hidden="true"
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors duration-200 ${
          store.is_active ? "bg-success-solid" : "bg-border-strong"
        }`}
      >
        <span
          className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-out ${
            store.is_active ? "translate-x-5" : "translate-x-0"
          }`}
        />
      </span>
      <span className={store.is_active ? "text-text-primary" : "text-error"}>
        {store.is_active ? "Activo" : "Suspendido"}
      </span>
      {pending && <Loader2 className="w-4 h-4 animate-spin text-text-tertiary" aria-hidden="true" />}
    </button>
  );
}

function StoreActions({ store, pending, onRenew, onEdit, onReset }: RowProps) {
  const actions = [
    { label: `Renovar +${RENEWAL_DAYS}`, icon: CalendarPlus, run: onRenew },
    { label: "Editar suscripción", icon: CalendarCog, run: onEdit },
    { label: "Resetear contraseña", icon: KeyRound, run: onReset },
  ];
  return (
    <div className="flex flex-wrap lg:flex-col lg:items-start gap-x-1 -mx-3">
      {actions.map(({ label, icon: Icon, run }) => (
        <button
          key={label}
          type="button"
          onClick={() => run(store)}
          disabled={pending}
          aria-label={`${label}: ${store.name}`}
          className="min-h-[44px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap text-text-secondary hover:text-text-primary hover:bg-surface-2 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}

export function StoresTable({ stores, baseUrl, nowIso }: StoresTableProps) {
  const now = new Date(nowIso);

  // Resultado de las acciones hasta que llegan los datos revalidados, que siempre mandan
  const [patches, setPatches] = useState<Record<string, StorePatch>>({});
  const [syncedStores, setSyncedStores] = useState(stores);
  if (stores !== syncedStores) {
    setSyncedStores(stores);
    setPatches({});
  }

  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [query, setQuery] = useState("");

  const list = (stores ?? []).map((store) => ({ ...store, ...patches[store.id] }));
  const search = normalizeSearch(query);
  const visible = search
    ? list.filter((s) => normalizeSearch(`${s.name} ${s.slug} ${s.owner_email ?? ""}`).includes(search))
    : list;

  /** Ejecuta una action marcando el local como pendiente. Devuelve null si falló. */
  async function run<T extends { success: true }>(
    storeId: string,
    action: () => Promise<T | { success: false; error: string }>,
  ): Promise<T | null> {
    setPending((prev) => new Set(prev).add(storeId));
    try {
      const res = await action();
      if (res.success) return res;
      toast.error(res.error);
    } catch {
      toast.error(NETWORK_ERROR);
    } finally {
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(storeId);
        return next;
      });
    }
    return null;
  }

  const patch = (storeId: string, values: StorePatch) =>
    setPatches((prev) => ({ ...prev, [storeId]: { ...prev[storeId], ...values } }));

  const changeActive = async (store: SuperadminStore, isActive: boolean) => {
    const res = await run(store.id, () => setStoreActive(store.id, isActive));
    if (!res) return false;
    patch(store.id, { is_active: res.is_active });
    if (res.warning) toast.warning(res.warning, { duration: Infinity });
    else toast.success(res.is_active ? `${store.name} está activo.` : `${store.name} quedó suspendido.`);
    return true;
  };

  const renew = async (store: SuperadminStore) => {
    const res = await run(store.id, () => renewStore(store.id));
    if (!res) return false;
    patch(store.id, { is_active: res.is_active, paid_until: res.paid_until });
    toast.success(
      res.paid_until
        ? `${store.name} renovado y activo hasta el ${formatDay(res.paid_until)}.`
        : `${store.name} renovado.`,
    );
    return true;
  };

  const handleConfirm = async (kind: ConfirmKind, store: SuperadminStore) => {
    if (kind === "reset") {
      const res = await run(store.id, () => resetOwnerPassword(store.id));
      if (res) setDialog({ kind: "credentials", credentials: res.credentials });
      return;
    }
    const ok = kind === "suspend" ? await changeActive(store, false) : await renew(store);
    if (ok) setDialog(null);
  };

  const handleSave = async (
    store: SuperadminStore,
    payload: { plan: StorePlan; paidUntil: string | null },
  ) => {
    const res = await run(store.id, () => updateStoreSubscription(store.id, payload));
    if (!res) return;
    patch(store.id, { plan: res.plan, paid_until: res.paid_until });
    toast.success("Suscripción actualizada.");
    setDialog(null);
  };

  const rowProps = (store: SuperadminStore): RowProps => ({
    store,
    pending: pending.has(store.id),
    onToggle: (s) => (s.is_active ? setDialog({ kind: "suspend", store: s }) : void changeActive(s, true)),
    onRenew: (s) => (s.paid_until === null ? setDialog({ kind: "renew", store: s }) : void renew(s)),
    onEdit: (s) => setDialog({ kind: "edit", store: s }),
    onReset: (s) => setDialog({ kind: "reset", store: s }),
  });

  return (
    <div className="space-y-4">
      {stores === null ? (
        <p
          role="alert"
          className="p-4 rounded-2xl bg-error-soft border border-error-border text-sm text-error"
        >
          No se pudieron cargar los locales. Si hay credenciales en pantalla, guardalas antes de recargar.
        </p>
      ) : list.length === 0 ? (
        <p className="py-16 text-center border-y border-border font-serif italic text-lg text-text-secondary">
          Todavía no hay locales. Creá el primero con el formulario.
        </p>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative w-full sm:max-w-xs">
              <Search
                className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por nombre, slug o email"
                aria-label="Buscar locales"
                className={`${INPUT_CLASS} pl-10`}
              />
            </div>
            <p className="text-sm font-serif italic text-text-tertiary tabular-nums" aria-live="polite">
              {visible.length} {visible.length === 1 ? "local" : "locales"}
            </p>
          </div>

          {visible.length === 0 ? (
            <p className="py-12 text-center font-serif italic text-text-secondary">
              Ningún local coincide con la búsqueda.
            </p>
          ) : (
            <>
              {/* Mobile: tarjetas */}
              <ul className="lg:hidden space-y-4">
                {visible.map((store) => (
                  <li key={store.id} className="rounded-3xl border border-border bg-surface p-5">
                    <StoreIdentity store={store} />
                    <div className="perforation my-4" aria-hidden="true" />
                    <dl className="space-y-2.5 text-sm">
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-text-secondary">Plan</dt>
                        <dd className="text-text-primary">{PLAN_LABELS[store.plan]}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-text-secondary">Vencimiento</dt>
                        <dd>
                          <ExpiryCell store={store} now={now} />
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-text-secondary">Local</dt>
                        <dd>
                          <OpenBadge store={store} />
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-text-secondary">Servicio</dt>
                        <dd>
                          <ActiveSwitch {...rowProps(store)} />
                        </dd>
                      </div>
                    </dl>
                    <div className="perforation my-3" aria-hidden="true" />
                    <StoreActions {...rowProps(store)} />
                  </li>
                ))}
              </ul>

              {/* Desktop: tabla */}
              <div className="hidden lg:block rounded-3xl border border-border bg-surface overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">Locales de la plataforma</caption>
                  <thead>
                    <tr className="border-b border-border">
                      {["Local", "Plan", "Vencimiento", "Estado", "Servicio", "Acciones"].map((title) => (
                        <th key={title} scope="col" className="eyebrow text-text-tertiary px-4 py-4">
                          {title}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visible.map((store) => (
                      <tr key={store.id}>
                        <th scope="row" className="px-4 py-4 font-normal max-w-[18rem]">
                          <StoreIdentity store={store} />
                        </th>
                        <td className="px-4 py-4 text-text-primary">{PLAN_LABELS[store.plan]}</td>
                        <td className="px-4 py-4">
                          <ExpiryCell store={store} now={now} />
                        </td>
                        <td className="px-4 py-4">
                          <OpenBadge store={store} />
                        </td>
                        <td className="px-4 py-4">
                          <ActiveSwitch {...rowProps(store)} />
                        </td>
                        <td className="px-4 py-3">
                          <StoreActions {...rowProps(store)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}

      {(dialog?.kind === "suspend" || dialog?.kind === "renew" || dialog?.kind === "reset") && (
        <ConfirmDialog
          kind={dialog.kind}
          store={dialog.store}
          busy={pending.has(dialog.store.id)}
          onClose={() => setDialog(null)}
          onConfirm={handleConfirm}
        />
      )}

      {dialog?.kind === "edit" && (
        <EditSubscriptionModal
          store={dialog.store}
          today={dayKeyAR(now)}
          busy={pending.has(dialog.store.id)}
          onClose={() => setDialog(null)}
          onSave={handleSave}
        />
      )}

      {dialog?.kind === "credentials" && (
        <SuperadminModal
          eyebrow="Contraseña nueva"
          title={dialog.credentials.storeName}
          dismissOnOverlay={false}
          onClose={() => setDialog(null)}
        >
          <StoreCredentialsCard embedded credentials={dialog.credentials} baseUrl={baseUrl} />
        </SuperadminModal>
      )}
    </div>
  );
}
