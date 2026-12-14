"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { GRACE_DAYS, RENEWAL_DAYS, dateInputFromPaidUntil, type StorePlan } from "@/lib/subscription";
import type { SuperadminStore } from "@/types/superadmin";
import { SubscriptionFields } from "./SubscriptionFields";
import { SuperadminModal } from "./SuperadminModal";
import { DANGER_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from "./styles";

export type ConfirmKind = "suspend" | "renew" | "reset";

const CONFIRM_COPY: Record<
  ConfirmKind,
  { eyebrow: string; body: string; action: string; danger: boolean }
> = {
  suspend: {
    eyebrow: "Suspender local",
    body: "La carta y los pedidos web quedan bloqueados hasta que lo reactives. El dueño sigue entrando a su panel.",
    action: "Suspender",
    danger: true,
  },
  renew: {
    eyebrow: "Renovar suscripción",
    body: `Hoy este local no tiene vencimiento. Al renovarlo pasa a tener fecha: vence en ${RENEWAL_DAYS} días y, si está suspendido, se reactiva.`,
    action: `Renovar +${RENEWAL_DAYS}`,
    danger: false,
  },
  reset: {
    eyebrow: "Resetear contraseña",
    body: "La contraseña actual del dueño deja de funcionar y se genera una nueva, que se muestra una sola vez.",
    action: "Resetear contraseña",
    danger: true,
  },
};

interface ConfirmDialogProps {
  kind: ConfirmKind;
  store: SuperadminStore;
  busy: boolean;
  onClose: () => void;
  onConfirm: (kind: ConfirmKind, store: SuperadminStore) => void;
}

export function ConfirmDialog({ kind, store, busy, onClose, onConfirm }: ConfirmDialogProps) {
  const copy = CONFIRM_COPY[kind];
  return (
    <SuperadminModal eyebrow={copy.eyebrow} title={store.name} busy={busy} onClose={onClose}>
      <p className="text-sm text-text-secondary">{copy.body}</p>
      {kind === "suspend" && store.auto_billing && (
        <p className="text-sm text-warning-fg">
          También se cancela su débito automático. Si lo reactivás, el dueño tiene que autorizarlo de nuevo.
        </p>
      )}
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          data-autofocus=""
          className={SECONDARY_BUTTON}
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => onConfirm(kind, store)}
          disabled={busy}
          className={copy.danger ? DANGER_BUTTON : PRIMARY_BUTTON}
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          {copy.action}
        </button>
      </div>
    </SuperadminModal>
  );
}

interface EditSubscriptionModalProps {
  store: SuperadminStore;
  /** "YYYY-MM-DD" en hora AR. */
  today: string;
  busy: boolean;
  onClose: () => void;
  onSave: (
    store: SuperadminStore,
    payload: { plan: StorePlan; paidUntil: string | null },
  ) => void;
}

export function EditSubscriptionModal({
  store,
  today,
  busy,
  onClose,
  onSave,
}: EditSubscriptionModalProps) {
  const [plan, setPlan] = useState(store.plan);
  const [paidUntil, setPaidUntil] = useState(() => dateInputFromPaidUntil(store.paid_until));
  const inPast = paidUntil !== "" && paidUntil < today;

  return (
    <SuperadminModal eyebrow="Editar suscripción" title={store.name} busy={busy} onClose={onClose}>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) onSave(store, { plan, paidUntil: paidUntil || null });
        }}
      >
        <SubscriptionFields
          plan={plan}
          onPlanChange={setPlan}
          paidUntil={paidUntil}
          onPaidUntilChange={setPaidUntil}
          disabled={busy}
          autoFocusPlan
        />
        <p role="status" className="text-xs text-warning-fg empty:hidden">
          {inPast && `Esa fecha ya pasó: la carta y los pedidos web se bloquean ${GRACE_DAYS} días después de ese día.`}
        </p>
        {!store.is_active && (
          <p className="text-xs text-text-secondary">
            El local está suspendido: cambiar la fecha no lo reactiva.
          </p>
        )}
        <button type="submit" disabled={busy} className={`${PRIMARY_BUTTON} w-full min-h-[48px]`}>
          {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          {busy ? "Guardando…" : "Guardar"}
        </button>
      </form>
    </SuperadminModal>
  );
}
