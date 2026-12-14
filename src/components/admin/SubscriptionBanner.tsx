import Link from "next/link";
import { AlertTriangle, CalendarClock } from "lucide-react";
import { dayKeyAR } from "@/lib/format";
import { daysUntilExpiry, graceEndsAt, subscriptionStatus, type SubscriptionState } from "@/lib/subscription";

const BLOCKED_TEXT =
  "Tu carta y los pedidos web están bloqueados. El panel sigue funcionando: podés cargar pedidos de mostrador, cobrar mesas y ver tus ventas.";

const formatDay = (iso: string) => dayKeyAR(iso).split("-").reverse().join("/");

/** Aviso de suscripción en el panel del dueño. Al día → no muestra nada. */
export function SubscriptionBanner({
  is_active,
  paid_until,
  canPayOnline,
}: SubscriptionState & { canPayOnline: boolean }) {
  const subscription = { is_active, paid_until };
  const status = subscriptionStatus(subscription);
  if (status === "active") return null;

  const date = paid_until ? formatDay(paid_until) : "";
  const contact = "Contactá al administrador de la plataforma.";
  // Una suspensión manual no se resuelve pagando
  const action = canPayOnline && status !== "suspended" ? null : contact;

  let title: string;
  let body = BLOCKED_TEXT;
  if (status === "suspended") {
    title = "Tu suscripción está suspendida.";
  } else if (status === "expired") {
    title = `Tu suscripción venció el ${date}.`;
  } else if (status === "grace" && paid_until) {
    title = `Tu suscripción venció el ${date}.`;
    body = `Tu carta sigue funcionando hasta el ${formatDay(graceEndsAt(paid_until))}. Si no se renueva, se bloquean la carta y los pedidos web.`;
  } else {
    const days = daysUntilExpiry(subscription) ?? 0;
    title =
      days <= 0
        ? "Tu suscripción vence hoy."
        : `Tu suscripción vence en ${days} ${days === 1 ? "día" : "días"} (${date}).`;
    body =
      "Renovala para que la carta y los pedidos web sigan funcionando.";
  }

  const isBlocked = status === "expired" || status === "suspended";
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
        <span className={isBlocked ? "text-text-primary" : undefined}>{body}</span>{" "}
        {action ?? (
          <Link href="/admin/suscripcion" className="font-semibold underline underline-offset-4">
            Pagar la suscripción
          </Link>
        )}
      </p>
    </div>
  );
}
