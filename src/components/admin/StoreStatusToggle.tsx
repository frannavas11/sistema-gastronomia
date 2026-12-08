"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { setStorePause, toggleStoreOpenStatus } from "@/app/admin/actions";
import type { OpenStateView } from "@/lib/openingHours";

interface StoreStatusToggleProps {
  storeId: string;
  initialState: OpenStateView;
}

/**
 * Cartel de la puerta del local.
 * - Manual: interruptor maestro abierto / cerrado.
 * - Automático: abre y cierra según los horarios; el interruptor sólo cierra hasta el
 *   próximo turno (o levanta esa pausa). Fuera de horario no se puede abrir desde acá.
 */
export function StoreStatusToggle({ storeId, initialState }: StoreStatusToggleProps) {
  const [state, setState] = useState(initialState);
  const [loading, setLoading] = useState(false);
  const { isOpen, mode, paused } = state;
  const isAuto = mode === "auto";
  /** Automático, fuera de horario y sin pausa: no hay nada que accionar. */
  const lockedBySchedule = isAuto && !isOpen && !paused;

  const handleToggle = async () => {
    if (lockedBySchedule) return;
    setLoading(true);
    try {
      if (isAuto) {
        const result = await setStorePause(storeId, isOpen);
        if (!result.success) {
          toast.error("No se pudo cambiar el estado", { description: result.error });
          return;
        }
        setState(result.state);
        if (result.state.paused) {
          toast.info("Local cerrado hasta el próximo turno", {
            description: `Vuelve a abrir solo ${result.state.nextOpeningLabel}.`,
          });
        } else {
          toast.success(result.state.isOpen ? "Local abierto" : "Pausa levantada", {
            description: result.state.isOpen
              ? "Ya podés recibir pedidos."
              : `Abre ${result.state.nextOpeningLabel ?? "en el próximo turno"}.`,
          });
        }
        return;
      }

      const next = !isOpen;
      setState((prev) => ({ ...prev, isOpen: next })); // optimista
      const result = await toggleStoreOpenStatus(storeId, next);
      if (!result.success) {
        setState((prev) => ({ ...prev, isOpen: !next }));
        toast.error("No se pudo cambiar el estado", { description: result.error });
      } else if (next) {
        toast.success("Local abierto", { description: "Ya podés recibir pedidos." });
      } else {
        toast.info("Local cerrado", { description: "La carta queda visible pero sin recibir pedidos." });
      }
    } catch {
      if (!isAuto) setState((prev) => ({ ...prev, isOpen: !prev.isOpen }));
      toast.error("No hay conexión con el servidor. Intentá de nuevo.");
    } finally {
      setLoading(false);
    }
  };

  const description = !isAuto
    ? isOpen
      ? "Tu carta está recibiendo pedidos ahora mismo."
      : "Los clientes pueden ver la carta, pero no enviar pedidos."
    : isOpen
      ? `Horario automático: cierra ${state.closesLabel}.`
      : paused
        ? `Lo cerraste hasta el próximo turno: vuelve a abrir solo ${state.nextOpeningLabel}.`
        : state.nextOpeningLabel
          ? `Horario automático: abre ${state.nextOpeningLabel}.`
          : "Horario automático sin turnos cargados.";

  const switchLabel = !isAuto
    ? isOpen
      ? "Cerrar el local"
      : "Abrir el local"
    : isOpen
      ? "Cerrar hasta el próximo turno"
      : "Volver a abrir";

  return (
    <section
      className={`relative overflow-hidden rounded-3xl border p-6 sm:p-7 transition-colors ${
        isOpen ? "bg-success-soft border-success-border" : "bg-surface border-border"
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div>
          <p className={`eyebrow ${isOpen ? "text-success" : "text-text-tertiary"}`}>Estado del local</p>
          <p className="mt-1 font-serif text-4xl sm:text-5xl leading-none text-text-primary">
            {isOpen ? "Abierto" : "Cerrado"}
            <span className={`font-serif italic ${isOpen ? "text-success" : "text-text-tertiary"}`}>.</span>
          </p>
          <p className="mt-2 text-sm text-text-secondary max-w-md" aria-live="polite">
            {description}
          </p>
          {isAuto && (
            <Link
              href="/admin/settings#horarios"
              className="mt-2 inline-block text-xs font-semibold text-brand-fg underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded"
            >
              Cambiar horarios
            </Link>
          )}
        </div>

        {lockedBySchedule ? null : (
          <button
            type="button"
            role="switch"
            aria-checked={isOpen}
            onClick={handleToggle}
            disabled={loading}
            aria-label={switchLabel}
            title={isAuto ? switchLabel : undefined}
            className={`relative inline-flex h-14 w-28 shrink-0 items-center rounded-full p-1.5 transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-brand/30 disabled:opacity-60 ${
              isOpen ? "bg-success-solid" : "bg-border-strong"
            }`}
          >
            <span
              className={`eyebrow absolute text-white/90 transition-opacity ${
                isOpen ? "left-4 opacity-100" : "left-4 opacity-0"
              }`}
            >
              On
            </span>
            <span
              className={`eyebrow absolute right-4 text-text-secondary transition-opacity ${
                isOpen ? "opacity-0" : "opacity-100"
              }`}
            >
              Off
            </span>
            <span
              className={`relative z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white shadow-md transition-transform duration-200 ease-out ${
                isOpen ? "translate-x-14" : "translate-x-0"
              }`}
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin text-text-secondary" />}
            </span>
          </button>
        )}
      </div>
    </section>
  );
}
