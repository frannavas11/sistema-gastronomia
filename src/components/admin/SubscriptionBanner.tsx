import { AlertTriangle, CalendarClock } from "lucide-react";
import { dayKeyAR } from "@/lib/format";
import { daysUntilExpiry, subscriptionStatus, type SubscriptionState } from "@/lib/subscription";

const BLOCKED_TEXT =
  "Tu carta y los pedidos web están bloqueados. El panel sigue funcionando: podés cargar pedidos de mostrador, cobrar mesas y ver tus ventas. Para reactivarla, contactá al administrador de la plataforma.";

/** Aviso de suscripción en el panel del dueño. Al día → no muestra nada. */
export function SubscriptionBanner({ is_active, paid_until }: SubscriptionState) {
  const subscription = { is_active, paid_until };
  const status = subscriptionStatus(subscription);
  if (status === "active") return null;

  const date = paid_until ? dayKeyAR(paid_until).split("-").reverse().join("/") : "";

  let title: string;
  let body = BLOCKED_TEXT;
  if (status === "suspended") {
    title = "Tu suscripción está suspendida.";
  } else if (status === "expired") {
    title = `Tu suscripción venció el ${date}.`;
  } else {
    const days = daysUntilExpiry(subscription) ?? 0;
    title =
      days <= 0
        ? "Tu suscripción vence hoy."
        : `Tu suscripción vence en ${days} ${days === 1 ? "día" : "días"} (${date}).`;
    body =
      "Si no se renueva, la carta y los pedidos web quedan bloqueados. Contactá al administrador de la plataforma.";
  }

  const isBlocked = status !== "expiring";
  const Icon = isBlocked ? AlertTriangle : CalendarClock;

  return (
    <div
      role="status"
      className={`mb-6 flex items-start gap-3 p-4 rounded-2xl border text-sm ${
        isBlocked
          ? "bg-error-soft border-error-border text-error"
          : "bg-warning-soft border-warning-border text-warning-fg"
      }`}
    >
      <Icon className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
      <p className="tabular-nums">
        <span className="font-semibold">{title}</span>{" "}
        <span className={isBlocked ? "text-text-primary" : undefined}>{body}</span>
      </p>
    </div>
  );
}
