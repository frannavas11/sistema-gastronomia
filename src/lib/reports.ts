import type { RankedProduct, Sale } from "@/lib/finances";
import { STORE_TIME_ZONE, dayKeyAR } from "@/lib/format";
import { DAY_NAMES, WEEK_ORDER } from "@/lib/openingHours";

/** Reportes: cálculos puros sobre las ventas de `fetchSales` (mismo criterio que Finanzas). */

/** El eje de horas arranca a las 6 para que la noche y la madrugada queden juntas. */
const DAY_START_HOUR = 6;

const hourFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  hourCycle: "h23",
  timeZone: STORE_TIME_ZONE,
});

const round2 = (value: number) => Math.round(value * 100) / 100;

export interface HourRow {
  hour: number;
  count: number;
  total: number;
}

/** Ventas por hora del día, de la primera a la última hora con ventas (incluye las vacías del medio). */
export function salesByHour(sales: Sale[]): HourRow[] {
  const rows: HourRow[] = Array.from({ length: 24 }, (_, i) => ({
    hour: (i + DAY_START_HOUR) % 24,
    count: 0,
    total: 0,
  }));
  for (const sale of sales) {
    const hour = Number(hourFormatter.format(new Date(sale.soldAt)));
    const row = rows[(hour - DAY_START_HOUR + 24) % 24];
    row.count += 1;
    row.total = round2(row.total + sale.total);
  }
  const first = rows.findIndex((row) => row.count > 0);
  if (first === -1) return [];
  let last = rows.length - 1;
  while (rows[last].count === 0) last -= 1;
  return rows.slice(first, last + 1);
}

export interface WeekdayRow {
  day: number;
  name: string;
  /** Promedios por día: en 30 días no hay la misma cantidad de lunes que de viernes. */
  averageCount: number;
  averageTotal: number;
}

const weekdayOfKey = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay();

/** Promedio de ventas por día de la semana (sólo los días que hubo en el período). */
export function salesByWeekday(sales: Sale[], dayKeys: string[]): WeekdayRow[] {
  const days = Array<number>(7).fill(0);
  const counts = Array<number>(7).fill(0);
  const totals = Array<number>(7).fill(0);
  for (const key of dayKeys) days[weekdayOfKey(key)] += 1;
  for (const sale of sales) {
    const day = weekdayOfKey(dayKeyAR(sale.soldAt));
    counts[day] += 1;
    totals[day] += sale.total;
  }
  return WEEK_ORDER.filter((day) => days[day] > 0).map((day) => ({
    day,
    name: DAY_NAMES[day],
    averageCount: counts[day] / days[day],
    averageTotal: round2(totals[day] / days[day]),
  }));
}

/** Variación porcentual; null si no hay con qué comparar. */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export interface ZoneRow {
  zone: string | null;
  count: number;
  total: number;
  fees: number;
}

/** Envíos por zona. Vacío si ningún pedido del período tiene zona. */
export function salesByZone(sales: Sale[]): ZoneRow[] {
  const zones = new Map<string | null, ZoneRow>();
  for (const sale of sales) {
    if (sale.delivery_type !== "delivery") continue;
    const row = zones.get(sale.delivery_zone) ?? { zone: sale.delivery_zone, count: 0, total: 0, fees: 0 };
    row.count += 1;
    row.total = round2(row.total + sale.total);
    row.fees = round2(row.fees + sale.delivery_fee);
    zones.set(sale.delivery_zone, row);
  }
  if (![...zones.keys()].some((zone) => zone !== null)) return [];
  return [...zones.values()].sort((a, b) => b.count - a.count || b.total - a.total);
}

/** Productos de la carta que no se vendieron en el período. */
export function unsoldProducts<T extends { id: string }>(products: T[], ranking: RankedProduct[]): T[] {
  const sold = new Set(ranking.map((product) => product.productId));
  return products.filter((product) => !sold.has(product.id));
}
