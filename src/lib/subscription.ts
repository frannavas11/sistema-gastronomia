import { dayKeyAR } from "@/lib/format";

/**
 * Regla única de la suscripción de un local (carta, API de pedidos, banner y superadmin).
 * Módulo puro: se puede importar desde componentes cliente.
 */
export const STORE_PLANS = ["trial", "standard", "pro"] as const;
export type StorePlan = (typeof STORE_PLANS)[number];

export const PLAN_LABELS: Record<StorePlan, string> = {
  trial: "Prueba",
  standard: "Estándar",
  pro: "Pro",
};

export interface StoreSubscription {
  is_active: boolean;
  /** Vencimiento (ISO). null = sin vencimiento. */
  paid_until: string | null;
  plan: StorePlan;
}

/** Lo mínimo que necesita la regla de disponibilidad. */
export type SubscriptionState = Pick<StoreSubscription, "is_active" | "paid_until">;

/** "grace": venció, pero la carta sigue funcionando hasta que terminen los días de gracia. */
export type SubscriptionStatus = "active" | "expiring" | "grace" | "expired" | "suspended";

/** Días de aviso antes del vencimiento. */
export const EXPIRING_DAYS = 5;
/** Días que la carta sigue funcionando después del vencimiento (cubre un cobro que falló). */
export const GRACE_DAYS = 5;
/** Días que suma cada renovación manual. */
export const RENEWAL_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export function isStorePlan(value: unknown): value is StorePlan {
  return typeof value === "string" && (STORE_PLANS as readonly string[]).includes(value);
}

function isExpired(paidUntil: string | null, now: Date): boolean {
  return paidUntil !== null && new Date(paidUntil).getTime() < now.getTime();
}

/** Momento en que se bloquea la carta: vencimiento + días de gracia, como ISO. */
export function graceEndsAt(paidUntil: string): string {
  return new Date(new Date(paidUntil).getTime() + GRACE_DAYS * DAY_MS).toISOString();
}

function isGraceOver(paidUntil: string | null, now: Date): boolean {
  return paidUntil !== null && isExpired(graceEndsAt(paidUntil), now);
}

/** ¿El local puede mostrar la carta y recibir pedidos web? */
export function isStoreAvailable(s: SubscriptionState, now: Date = new Date()): boolean {
  return s.is_active !== false && !isGraceOver(s.paid_until, now);
}

/**
 * Días de calendario (hora AR) hasta el vencimiento: 0 = vence hoy, negativo = ya venció,
 * null = sin vencimiento.
 */
export function daysUntilExpiry(
  s: Pick<StoreSubscription, "paid_until">,
  now: Date = new Date(),
): number | null {
  if (s.paid_until === null) return null;
  const due = new Date(s.paid_until);
  if (Number.isNaN(due.getTime())) return null;
  return Math.round((Date.parse(dayKeyAR(due)) - Date.parse(dayKeyAR(now))) / DAY_MS);
}

/** La suspensión manual gana sobre el vencimiento. */
export function subscriptionStatus(
  s: SubscriptionState,
  now: Date = new Date(),
): SubscriptionStatus {
  if (s.is_active === false) return "suspended";
  if (isGraceOver(s.paid_until, now)) return "expired";
  if (isExpired(s.paid_until, now)) return "grace";
  const days = daysUntilExpiry(s, now);
  return days !== null && days <= EXPIRING_DAYS ? "expiring" : "active";
}

/** Vencimiento tras renovar: max(ahora, vencimiento actual) + 30 días, como ISO. */
export function nextPaidUntil(current: string | null, now: Date = new Date()): string {
  const currentMs = current === null ? Number.NaN : new Date(current).getTime();
  const base = Number.isNaN(currentMs) ? now.getTime() : Math.max(now.getTime(), currentMs);
  return new Date(base + RENEWAL_DAYS * DAY_MS).toISOString();
}

/**
 * "YYYY-MM-DD" (input date) → fin de ese día en Argentina, como ISO.
 * Lanza si la fecha no existe: devolver null se confundiría con "sin vencimiento".
 */
export function paidUntilFromDateInput(value: string): string {
  const valid = /^20\d{2}-\d{2}-\d{2}$/.test(value);
  const day = valid ? new Date(`${value}T00:00:00Z`) : null;
  // El ida y vuelta descarta días inexistentes (2026-02-31 se corre a marzo)
  if (!day || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== value) {
    throw new Error("La fecha de vencimiento no es válida.");
  }
  return new Date(`${value}T23:59:59-03:00`).toISOString();
}

/** ISO → "YYYY-MM-DD" en hora AR, para un input date. Sin vencimiento → "". */
export function dateInputFromPaidUntil(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : dayKeyAR(date);
}
