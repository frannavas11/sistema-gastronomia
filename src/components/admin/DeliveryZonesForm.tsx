"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { saveDeliveryZones } from "@/app/admin/actions";
import {
  MAX_DELIVERY_ZONES,
  MAX_ZONE_NAME_LENGTH,
  validateDeliveryZones,
  type DeliveryZone,
} from "@/lib/deliveryZones";

interface DeliveryZonesFormProps {
  storeId: string;
  initialZones: DeliveryZone[];
}

/** Fila editable: `key` estable para React; `id` sólo si la zona ya existe en la base. */
type Row = { key: string; id: string | null; name: string; fee: string };

const toRows = (zones: DeliveryZone[]): Row[] =>
  zones.map((z) => ({ key: z.id, id: z.id, name: z.name, fee: String(z.fee) }));

const inputClass =
  "min-h-[44px] px-3.5 bg-background border border-border rounded-xl text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-brand focus:bg-surface";

/** Zonas de envío por barrio: opcionales; sin zonas el local usa el costo de envío único. */
export function DeliveryZonesForm({ storeId, initialZones }: DeliveryZonesFormProps) {
  const [rows, setRows] = useState<Row[]>(() => toRows(initialZones));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const touch = () => {
    setSaved(false);
    setError(null);
  };

  const updateRow = (key: string, patch: Partial<Row>) => {
    setRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    touch();
  };

  const addRow = () => {
    setRows((prev) => [...prev, { key: crypto.randomUUID?.() ?? String(Date.now()), id: null, name: "", fee: "" }]);
    touch();
  };

  const removeRow = (key: string) => {
    setRows((prev) => prev.filter((row) => row.key !== key));
    touch();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    touch();

    // Filas totalmente vacías se ignoran (agregaste una y no la usaste)
    const filled = rows.filter((row) => row.name.trim() || row.fee.trim());
    const zones = filled.map((row) => ({ id: row.id, name: row.name, fee: Number(row.fee || 0) }));
    try {
      validateDeliveryZones(zones);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revisá las zonas.");
      return;
    }

    setLoading(true);
    try {
      const res = await saveDeliveryZones({ storeId, zones });
      if (res.success) {
        setRows(toRows(res.zones));
        setSaved(true);
        toast.success(
          res.zones.length > 0 ? "Zonas de envío guardadas." : "Sin zonas: se usa el costo de envío único.",
        );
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
      id="zonas"
      onSubmit={handleSubmit}
      className="scroll-mt-24 bg-surface border border-border rounded-3xl p-6 sm:p-8 space-y-6 text-text-primary animate-rise"
    >
      <div>
        <h2 className="font-serif text-2xl text-text-primary">Zonas de envío</h2>
        <p className="text-xs text-text-secondary">
          Opcional. Cargá barrios o zonas con su costo y el cliente elige la suya al pedir. Sin zonas
          se usa el costo de envío estándar de arriba.
        </p>
      </div>

      {rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((row, index) => (
            <li key={row.key} className="flex items-center gap-2">
              <input
                type="text"
                value={row.name}
                maxLength={MAX_ZONE_NAME_LENGTH}
                placeholder="Ej. Centro…"
                aria-label={`Nombre de la zona ${index + 1}`}
                onChange={(e) => updateRow(row.key, { name: e.target.value })}
                className={`${inputClass} flex-1 min-w-0`}
              />
              <div className="relative w-32 shrink-0">
                <span className="absolute inset-y-0 left-3 flex items-center text-sm text-text-tertiary pointer-events-none">
                  $
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  value={row.fee}
                  placeholder="0"
                  aria-label={`Costo de envío de la zona ${index + 1}`}
                  onChange={(e) => updateRow(row.key, { fee: e.target.value })}
                  className={`${inputClass} w-full pl-7 tabular-nums`}
                />
              </div>
              <button
                type="button"
                onClick={() => removeRow(row.key)}
                aria-label={`Quitar la zona ${row.name || index + 1}`}
                className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-surface-2 active:scale-[0.97] transition-[color,background-color,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {rows.length < MAX_DELIVERY_ZONES && (
        <button
          type="button"
          onClick={addRow}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full border border-border bg-surface text-xs font-semibold text-text-primary hover:border-border-strong active:scale-[0.97] transition-[border-color,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          {rows.length === 0 ? "Agregar la primera zona" : "Agregar zona"}
        </button>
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
          {loading ? "Guardando…" : "Guardar zonas"}
        </button>
      </div>
    </form>
  );
}
