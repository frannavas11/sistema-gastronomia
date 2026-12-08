/**
 * Horarios de apertura automáticos. Módulo puro (servidor y cliente).
 *
 * - hours_mode 'manual': manda `is_open`, como siempre.
 * - hours_mode 'auto': abierto si la hora local (STORE_TIME_ZONE) cae dentro de un turno y no hay una
 *   pausa vigente (`closed_until` en el futuro).
 * Un turno con cierre <= apertura termina al día siguiente (ej. 20:00 a 01:00).
 * Argentina no tiene horario de verano: sumar minutos a un Date da la hora local correcta.
 */
import type { Json } from "@/types/supabase";
// Buenos Aires y Mendoza comparten huso (UTC-3, sin horario de verano)
import { STORE_TIME_ZONE } from "./format";

export const MAX_SHIFTS_PER_DAY = 3;

export type HoursMode = "manual" | "auto";

export interface OpeningShift {
  /** 0 = domingo … 6 = sábado */
  day: number;
  /** "HH:MM" */
  open: string;
  /** "HH:MM"; <= open → termina al día siguiente */
  close: string;
}

/** Estado listo para mostrar (serializable: viaja a componentes cliente). */
export interface OpenStateView {
  isOpen: boolean;
  mode: HoursMode;
  /** Cerrado a mano hasta el próximo turno (sólo en modo automático). */
  paused: boolean;
  /** "hoy a las 20:00", "mañana a las 12:00", "el jueves a las 12:00". */
  nextOpeningLabel: string | null;
  /** Cuándo termina el turno en curso, con el mismo formato. */
  closesLabel: string | null;
}

export interface StoreHoursFields {
  is_open: boolean | null;
  hours_mode: string | null;
  opening_hours: Json | null;
  closed_until: string | null;
}

export const DAY_NAMES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
/** Orden de la semana para mostrar: lunes primero. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const MINUTES_PER_DAY = 1440;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

const partsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: STORE_TIME_ZONE,
  weekday: "short",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function toMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function isShift(value: unknown): value is OpeningShift {
  if (!value || typeof value !== "object") return false;
  const shift = value as Record<string, unknown>;
  return (
    typeof shift.day === "number" &&
    Number.isInteger(shift.day) &&
    shift.day >= 0 &&
    shift.day <= 6 &&
    typeof shift.open === "string" &&
    TIME_RE.test(shift.open) &&
    typeof shift.close === "string" &&
    TIME_RE.test(shift.close) &&
    shift.open !== shift.close
  );
}

/** Lectura tolerante desde la base: ignora lo que no tenga forma de turno. */
export function parseOpeningHours(raw: unknown): OpeningShift[] {
  return Array.isArray(raw) ? raw.filter(isShift) : [];
}

export function parseHoursMode(raw: unknown): HoursMode {
  return raw === "auto" ? "auto" : "manual";
}

/** Turnos como intervalos en minutos de la semana (0 = domingo 00:00). `end` puede pasar de la semana. */
function toIntervals(shifts: OpeningShift[]) {
  return shifts.map((shift) => {
    const start = shift.day * MINUTES_PER_DAY + toMinutes(shift.open);
    const length = (toMinutes(shift.close) - toMinutes(shift.open) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
    return { start, end: start + length, day: shift.day };
  });
}

/**
 * Validación estricta para guardar. Devuelve los turnos ordenados o lanza un Error con un
 * mensaje para el dueño del local.
 */
export function validateOpeningHours(raw: unknown): OpeningShift[] {
  if (!Array.isArray(raw)) throw new Error("Formato de horarios inválido.");
  if (raw.length > 7 * MAX_SHIFTS_PER_DAY) throw new Error("Hay demasiados turnos cargados.");

  const shifts: OpeningShift[] = [];
  for (const value of raw) {
    if (!isShift(value)) {
      throw new Error("Revisá los horarios: cada turno necesita una hora de apertura y otra de cierre distintas.");
    }
    shifts.push({ day: value.day, open: value.open, close: value.close });
  }

  for (let day = 0; day < 7; day++) {
    if (shifts.filter((s) => s.day === day).length > MAX_SHIFTS_PER_DAY) {
      throw new Error(`El ${DAY_NAMES[day]} admite como máximo ${MAX_SHIFTS_PER_DAY} turnos.`);
    }
  }

  // Superposición, incluidos los turnos que pasan la medianoche y el sábado → domingo
  const intervals = toIntervals(shifts).sort((a, b) => a.start - b.start);
  for (let i = 0; i < intervals.length; i++) {
    const current = intervals[i];
    const next = intervals[(i + 1) % intervals.length];
    const nextStart = i + 1 < intervals.length ? next.start : next.start + MINUTES_PER_WEEK;
    if (intervals.length > 1 && current.end > nextStart) {
      throw new Error(`Los turnos del ${DAY_NAMES[current.day]} se superponen con el siguiente.`);
    }
  }

  return shifts.sort((a, b) => a.day - b.day || toMinutes(a.open) - toMinutes(b.open));
}

interface LocalParts {
  weekMinute: number;
  /** Día calendario local, para contar "hoy" / "mañana". */
  dayNumber: number;
  time: string;
}

function localParts(date: Date): LocalParts {
  const parts = Object.fromEntries(
    partsFormatter.formatToParts(date).map((part) => [part.type, part.value]),
  );
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  return {
    weekMinute: WEEKDAY_INDEX[parts.weekday] * MINUTES_PER_DAY + minutes,
    dayNumber: Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / 86_400_000,
    time: `${parts.hour}:${parts.minute}`,
  };
}

function floorToMinute(date: Date): number {
  return date.getTime() - (date.getTime() % 60_000);
}

/** "hoy a las 20:00", "mañana a las 12:00" o "el jueves a las 12:00" (relativo a `now`). */
export function describeMoment(target: Date, now: Date): string {
  const t = localParts(target);
  const diff = t.dayNumber - localParts(now).dayNumber;
  const when =
    diff <= 0 ? "hoy" : diff === 1 ? "mañana" : `el ${DAY_NAMES[Math.floor(t.weekMinute / MINUTES_PER_DAY)]}`;
  return `${when} a las ${t.time}`;
}

/** Fin del turno en curso, o null si ahora está fuera de horario. */
function currentShiftEnd(shifts: OpeningShift[], now: Date): Date | null {
  const minute = localParts(now).weekMinute;
  for (const { start, end } of toIntervals(shifts)) {
    for (const w of [minute, minute + MINUTES_PER_WEEK]) {
      if (w >= start && w < end) return new Date(floorToMinute(now) + (end - w) * 60_000);
    }
  }
  return null;
}

/** Próxima apertura estrictamente posterior a `now`, o null si no hay turnos. */
export function nextOpeningAfter(shifts: OpeningShift[], now: Date): Date | null {
  if (shifts.length === 0) return null;
  const minute = localParts(now).weekMinute;
  const deltas = toIntervals(shifts).map(
    ({ start }) => ((start - minute) % MINUTES_PER_WEEK + MINUTES_PER_WEEK) % MINUTES_PER_WEEK || MINUTES_PER_WEEK,
  );
  return new Date(floorToMinute(now) + Math.min(...deltas) * 60_000);
}

/** Estado efectivo del local. Única regla de "¿recibe pedidos ahora?" según el horario. */
export function getOpenState(store: StoreHoursFields, now: Date = new Date()): OpenStateView {
  const mode = parseHoursMode(store.hours_mode);
  if (mode === "manual") {
    return {
      isOpen: store.is_open !== false,
      mode,
      paused: false,
      nextOpeningLabel: null,
      closesLabel: null,
    };
  }

  const shifts = parseOpeningHours(store.opening_hours);
  const pausedUntil = store.closed_until ? new Date(store.closed_until) : null;
  if (pausedUntil && pausedUntil.getTime() > now.getTime()) {
    return {
      isOpen: false,
      mode,
      paused: true,
      nextOpeningLabel: describeMoment(pausedUntil, now),
      closesLabel: null,
    };
  }

  const shiftEnd = currentShiftEnd(shifts, now);
  if (shiftEnd) {
    return { isOpen: true, mode, paused: false, nextOpeningLabel: null, closesLabel: describeMoment(shiftEnd, now) };
  }

  const next = nextOpeningAfter(shifts, now);
  return {
    isOpen: false,
    mode,
    paused: false,
    nextOpeningLabel: next ? describeMoment(next, now) : null,
    closesLabel: null,
  };
}
