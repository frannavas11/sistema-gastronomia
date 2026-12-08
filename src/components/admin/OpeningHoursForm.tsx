"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { updateOpeningHours } from "@/app/admin/actions";
import {
  DAY_NAMES,
  MAX_SHIFTS_PER_DAY,
  WEEK_ORDER,
  validateOpeningHours,
  type HoursMode,
  type OpeningShift,
} from "@/lib/openingHours";

interface OpeningHoursFormProps {
  storeId: string;
  initialMode: HoursMode;
  initialShifts: OpeningShift[];
}

type Shift = { open: string; close: string };
type Week = Record<number, Shift[]>;

const DEFAULT_SHIFTS: Shift[] = [{ open: "12:00", close: "15:00" }];
const EVENING_SHIFT: Shift = { open: "20:00", close: "23:30" };

function toWeek(shifts: OpeningShift[]): Week {
  const week: Week = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  for (const { day, open, close } of shifts) week[day].push({ open, close });
  return week;
}

function fromWeek(week: Week): OpeningShift[] {
  return WEEK_ORDER.flatMap((day) => week[day].map((shift) => ({ day, ...shift })));
}

const MODES: Array<{ value: HoursMode; label: string; hint: string }> = [
  { value: "manual", label: "Manual", hint: "Abrís y cerrás vos desde el inicio del panel." },
  { value: "auto", label: "Automático", hint: "La carta abre y cierra sola con estos horarios." },
];

const timeInputClass =
  "min-h-[44px] px-3 bg-background border border-border rounded-xl text-sm text-text-primary tabular-nums focus:outline-none focus:ring-2 focus:ring-brand focus:bg-surface";

/** Horarios de apertura: opcionales; en modo manual el local funciona como siempre. */
export function OpeningHoursForm({ storeId, initialMode, initialShifts }: OpeningHoursFormProps) {
  const [mode, setMode] = useState<HoursMode>(initialMode);
  const [week, setWeek] = useState<Week>(() => toWeek(initialShifts));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const updateDay = (day: number, shifts: Shift[]) => {
    setWeek((prev) => ({ ...prev, [day]: shifts }));
    setSaved(false);
    setError(null);
  };

  const copyMondayToAll = () => {
    const monday = week[1];
    setWeek(() => Object.fromEntries(WEEK_ORDER.map((day) => [day, monday.map((s) => ({ ...s }))])) as Week);
    setSaved(false);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaved(false);

    const shifts = fromWeek(week);
    try {
      validateOpeningHours(shifts);
      if (mode === "auto" && shifts.length === 0) {
        throw new Error("Para el horario automático cargá al menos un turno.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revisá los horarios.");
      return;
    }

    setLoading(true);
    try {
      const res = await updateOpeningHours({ storeId, mode, shifts });
      if (res.success) {
        setSaved(true);
        toast.success(mode === "auto" ? "Horario automático activado." : "Horarios guardados.");
      } else {
        setError(res.error);
        toast.error(res.error);
      }
    } catch {
      const msg = "No hay conexión con el servidor. Intentá de nuevo.";
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form
      id="horarios"
      onSubmit={handleSubmit}
      className="scroll-mt-24 bg-surface border border-border rounded-3xl p-6 sm:p-8 space-y-6 text-text-primary animate-rise"
    >
      <div>
        <h2 className="font-serif text-2xl text-text-primary">Horarios</h2>
        <p className="text-xs text-text-secondary">
          Opcional. Con el horario automático no hace falta acordarse de abrir y cerrar la carta.
        </p>
      </div>

      <fieldset>
        <legend className="sr-only">Cómo se abre y cierra el local</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {MODES.map((option) => {
            const active = option.value === mode;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setMode(option.value);
                  setSaved(false);
                  setError(null);
                }}
                className={`text-left rounded-2xl border px-4 py-3 active:scale-[0.97] transition-[border-color,background-color,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                  active ? "border-brand bg-brand-light" : "border-border hover:border-border-strong"
                }`}
              >
                <span className="block text-sm font-semibold text-text-primary">{option.label}</span>
                <span className="block text-xs text-text-secondary mt-0.5">{option.hint}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {mode === "auto" && (
        <div className="space-y-3">
          <ul className="divide-y divide-border rounded-2xl border border-border">
            {WEEK_ORDER.map((day) => {
              const shifts = week[day];
              const isOpenDay = shifts.length > 0;
              const dayName = DAY_NAMES[day];
              return (
                <li key={day} className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-start gap-3">
                  <label className="sm:w-36 shrink-0 flex items-center gap-2.5 min-h-[44px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isOpenDay}
                      onChange={(e) => updateDay(day, e.target.checked ? DEFAULT_SHIFTS.map((s) => ({ ...s })) : [])}
                      className="w-4 h-4 accent-brand"
                    />
                    <span className="text-sm font-medium first-letter:uppercase">{dayName}</span>
                  </label>

                  {isOpenDay ? (
                    <div className="flex-1 space-y-2">
                      {shifts.map((shift, index) => (
                        <div key={index} className="flex flex-wrap items-center gap-2">
                          <input
                            type="time"
                            value={shift.open}
                            aria-label={`Apertura del ${dayName}, turno ${index + 1}`}
                            onChange={(e) =>
                              updateDay(day, shifts.map((s, i) => (i === index ? { ...s, open: e.target.value } : s)))
                            }
                            className={timeInputClass}
                          />
                          <span className="text-xs text-text-tertiary">a</span>
                          <input
                            type="time"
                            value={shift.close}
                            aria-label={`Cierre del ${dayName}, turno ${index + 1}`}
                            onChange={(e) =>
                              updateDay(day, shifts.map((s, i) => (i === index ? { ...s, close: e.target.value } : s)))
                            }
                            className={timeInputClass}
                          />
                          {shift.open && shift.close && shift.close <= shift.open && shift.close !== shift.open && (
                            <span className="text-[11px] text-text-tertiary">termina al día siguiente</span>
                          )}
                          <button
                            type="button"
                            onClick={() => updateDay(day, shifts.filter((_, i) => i !== index))}
                            aria-label={`Quitar turno ${index + 1} del ${dayName}`}
                            className="w-10 h-10 rounded-full flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-surface-2 active:scale-[0.97] transition-[color,background-color,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                          >
                            <X className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                      {shifts.length < MAX_SHIFTS_PER_DAY && (
                        <button
                          type="button"
                          onClick={() =>
                            updateDay(day, [...shifts, shifts.length === 1 ? { ...EVENING_SHIFT } : { open: "", close: "" }])
                          }
                          className="inline-flex items-center gap-1.5 min-h-[36px] text-xs font-semibold text-brand-fg hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          Agregar turno
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="flex-1 min-h-[44px] flex items-center text-sm text-text-tertiary italic">Cerrado</p>
                  )}
                </li>
              );
            })}
          </ul>

          <button
            type="button"
            onClick={copyMondayToAll}
            disabled={week[1].length === 0}
            className="min-h-[40px] px-4 rounded-full border border-border bg-surface text-xs font-semibold text-text-primary hover:border-border-strong disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.97] transition-[border-color,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Usar el horario del lunes para toda la semana
          </button>
          <p className="text-[11px] text-text-secondary">
            Desde el inicio del panel podés cerrar hasta el próximo turno (un feriado, si se terminó la
            mercadería) y la carta vuelve a abrir sola.
          </p>
        </div>
      )}

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-error-soft border border-error-border text-xs text-error">
          {error}
        </div>
      )}

      <div className="flex items-center justify-end gap-3">
        {saved && (
          <span className="inline-flex items-center gap-1.5 text-xs text-success" aria-live="polite">
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            Guardado
          </span>
        )}
        <button
          type="submit"
          disabled={loading}
          className="min-h-[44px] px-6 rounded-full bg-brand text-brand-contrast text-sm font-semibold hover:bg-brand-dark disabled:opacity-60 active:scale-[0.97] transition-[background-color,transform,opacity] duration-150 ease-out focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30 inline-flex items-center gap-2"
        >
          {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          {loading ? "Guardando…" : "Guardar horarios"}
        </button>
      </div>
    </form>
  );
}
