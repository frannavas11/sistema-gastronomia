/**
 * Formateadores compartidos. Las fechas usan SIEMPRE la zona horaria de Argentina:
 * el servidor (Vercel) corre en UTC, y sin `timeZone` los horarios salían 3 h corridos
 * y además no coincidían con el render del navegador (error de hidratación).
 */
export const STORE_TIME_ZONE = "America/Argentina/Buenos_Aires";

const currencyFormatter = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 0,
});

export function formatCurrencyARS(amount: number): string {
  return currencyFormatter.format(amount);
}

export function formatTimeAR(date?: string | null): string {
  if (!date) return "--:--";
  return new Date(date).toLocaleTimeString("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: STORE_TIME_ZONE,
  });
}

export function formatDateTimeAR(
  date?: string | null,
  options: Intl.DateTimeFormatOptions = { day: "2-digit", month: "short" },
): string {
  if (!date) return "Sin fecha";
  return new Date(date).toLocaleString("es-AR", {
    ...options,
    hour: "2-digit",
    minute: "2-digit",
    timeZone: STORE_TIME_ZONE,
  });
}

const dayKeyFormatter = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: STORE_TIME_ZONE,
});

/** Día en Argentina ("YYYY-MM-DD") de una fecha. */
export function dayKeyAR(date: string | Date): string {
  return dayKeyFormatter.format(typeof date === "string" ? new Date(date) : date);
}

export type FinancePeriod = "today" | "7d" | "30d" | "month";

export const FINANCE_PERIODS: readonly FinancePeriod[] = ["today", "7d", "30d", "month"];

export const FINANCE_PERIOD_LABELS: Record<FinancePeriod, string> = {
  today: "Hoy",
  "7d": "7 días",
  "30d": "30 días",
  month: "Este mes",
};

export interface PeriodRange {
  /** Inicio inclusivo (00:00 AR del primer día). */
  startIso: string;
  /** Fin exclusivo (00:00 AR de mañana). */
  endIso: string;
  /** Días del período ("YYYY-MM-DD"), del más viejo a hoy. */
  dayKeys: string[];
}

/** Valida el período que llega por URL. Inválido → "today". */
export function parseFinancePeriod(value: unknown): FinancePeriod {
  return FINANCE_PERIODS.find((period) => period === value) ?? "today";
}

/** Suma días de calendario a un "YYYY-MM-DD" (en UTC: no depende de la zona del proceso). */
function addDaysToKey(key: string, days: number): string {
  const date = new Date(`${key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Inicio de un día en Argentina (UTC-3, sin horario de verano), como ISO. */
function startOfDayARIso(key: string): string {
  return new Date(`${key}T00:00:00-03:00`).toISOString();
}

/** Rango del período en hora AR: "7d" y "30d" incluyen hoy; "month" va del día 1 a hoy. */
export function periodRangeAR(period: FinancePeriod, now: Date = new Date()): PeriodRange {
  const today = dayKeyAR(now);
  const lengths: Record<FinancePeriod, number> = {
    today: 1,
    "7d": 7,
    "30d": 30,
    month: Number(today.slice(8)),
  };
  const length = lengths[period];
  const dayKeys = Array.from({ length }, (_, i) => addDaysToKey(today, i - length + 1));
  return {
    startIso: startOfDayARIso(dayKeys[0]),
    endIso: startOfDayARIso(addDaysToKey(today, 1)),
    dayKeys,
  };
}

/** Con qué se compara cada período (siempre hasta la misma hora que ahora). */
export const PREVIOUS_PERIOD_LABELS: Record<FinancePeriod, string> = {
  today: "el mismo día de la semana pasada",
  "7d": "los 7 días anteriores",
  "30d": "los 30 días anteriores",
  month: "el mismo tramo del mes pasado",
};

/**
 * Tramo anterior comparable: dura lo mismo que lo transcurrido del período actual, para no
 * comparar un día a medias contra uno completo. Nunca se superpone con el período actual.
 */
export function previousRangeAR(
  period: FinancePeriod,
  now: Date = new Date(),
): Pick<PeriodRange, "startIso" | "endIso"> {
  const { startIso, dayKeys } = periodRangeAR(period, now);
  let previousStartKey: string;
  if (period === "month") {
    previousStartKey = `${addDaysToKey(dayKeys[0], -1).slice(0, 8)}01`;
  } else {
    // "Hoy" se compara con el mismo día de la semana: un viernes no es como un jueves
    previousStartKey = addDaysToKey(dayKeys[0], period === "today" ? -7 : -dayKeys.length);
  }
  const start = Date.parse(startIso);
  const previousStart = Date.parse(startOfDayARIso(previousStartKey));
  const previousEnd = Math.min(previousStart + (now.getTime() - start), start);
  return {
    startIso: new Date(previousStart).toISOString(),
    endIso: new Date(previousEnd).toISOString(),
  };
}

export const PAYMENT_LABELS: Record<string, string> = {
  cash: "Efectivo",
  transfer: "Transferencia",
  mercadopago: "Mercado Pago",
  card: "Débito / Crédito",
};

export const ORIGIN_LABELS: Record<string, string> = {
  web: "Web",
  counter: "Mostrador",
  phone: "Teléfono",
};

export const DELIVERY_LABELS: Record<string, string> = {
  delivery: "Envío",
  take_away: "Retiro",
  dine_in: "Mesa",
};

/** Normaliza el número/nombre de mesa: trim, espacios colapsados y mayúsculas ("  b  2 " → "B 2"). */
export function normalizeTableNumber(input: string): string {
  return input.trim().replace(/\s+/g, " ").toLocaleUpperCase("es-AR");
}

export const STATUS_LABELS: Record<string, string> = {
  pending: "Pendiente",
  preparing: "En cocina",
  ready: "Listo / En camino",
  delivered: "Entregado",
  confirmed: "Confirmado",
  cancelled: "Cancelado",
};

/**
 * Convierte lo que escribe el usuario en un monto en pesos ("10.000", "10000", "10000,50").
 * Puntos = miles, coma = decimales (formato AR). Vacío o inválido → null.
 */
export function parseAmountInput(raw: string): number | null {
  const clean = raw.trim().replace(/\$/g, "").replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
  if (!clean) return null;
  const value = Number(clean);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/** Normaliza texto para búsquedas locales (sin acentos ni mayúsculas). */
export function normalizeSearch(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
