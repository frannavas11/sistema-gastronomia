import { AutoBillingCard } from "@/components/admin/AutoBillingCard";
import { NoStoreNotice } from "@/components/admin/NoStoreNotice";
import { PAID_PLANS, getBillingConfig } from "@/lib/billing/mercadopago";
import { dayKeyAR, formatCurrencyARS } from "@/lib/format";
import {
  GRACE_DAYS,
  PLAN_LABELS,
  graceEndsAt,
  isStorePlan,
  subscriptionStatus,
} from "@/lib/subscription";
import { getOwnerContext } from "@/lib/supabase/owner";

export const dynamic = "force-dynamic";

const formatDay = (iso: string) => dayKeyAR(iso).split("-").reverse().join("/");

export default async function SubscriptionPage() {
  const { store, supabase, user } = await getOwnerContext();
  if (!store) return <NoStoreNotice />;

  const [subscriptions, payments] = await Promise.all([
    supabase
      .from("store_subscriptions")
      .select("status, plan, amount, payer_email, created_at")
      .eq("store_id", store.id)
      .in("status", ["pending", "authorized", "paused"])
      .order("created_at", { ascending: false }),
    supabase
      .from("subscription_payments")
      .select("mp_invoice_id, amount, created_at")
      .eq("store_id", store.id)
      .order("created_at", { ascending: false })
      .limit(12),
  ]);
  const loadError = subscriptions.error ?? payments.error;
  if (loadError) throw new Error(`No se pudo consultar la suscripción: ${loadError.message}`);

  const rows = subscriptions.data ?? [];
  const current = rows.find((row) => row.status !== "pending") ?? rows[0] ?? null;
  const prices = getBillingConfig()?.prices ?? {};
  const plans = PAID_PLANS.flatMap((plan) => {
    const price = prices[plan];
    return price ? [{ plan, label: PLAN_LABELS[plan], price }] : [];
  });

  const status = subscriptionStatus(store);
  const summary = {
    suspended: "Suspendida: contactá al administrador de la plataforma.",
    expired: "Vencida: la carta y los pedidos web están bloqueados.",
    grace: store.paid_until
      ? `Venció, pero tu carta sigue funcionando hasta el ${formatDay(graceEndsAt(store.paid_until))}.`
      : "",
    expiring: "Está por vencer.",
    active: "Al día.",
  }[status];

  return (
    <div className="space-y-8 max-w-3xl">
      <header>
        <p className="eyebrow text-brand-fg">La casa</p>
        <h1 className="mt-2 font-serif text-4xl sm:text-5xl text-text-primary tracking-tight">Suscripción</h1>
        <p className="mt-2 text-text-secondary">Tu plan, el vencimiento y los pagos.</p>
      </header>

      <dl className="grid gap-px sm:grid-cols-2 bg-border border border-border rounded-3xl overflow-hidden">
        <div className="bg-surface p-5">
          <dt className="eyebrow text-text-tertiary">Plan</dt>
          <dd className="mt-3 font-serif text-3xl text-text-primary">
            {isStorePlan(store.plan) ? PLAN_LABELS[store.plan] : store.plan}
          </dd>
        </div>
        <div className="bg-surface p-5">
          <dt className="eyebrow text-text-tertiary">Vencimiento</dt>
          <dd className="mt-3 font-serif text-3xl text-text-primary tabular-nums">
            {store.paid_until ? formatDay(store.paid_until) : "Sin vencimiento"}
          </dd>
          <dd className="mt-2 text-sm text-text-secondary">{summary}</dd>
        </div>
      </dl>

      <AutoBillingCard
        storeId={store.id}
        plans={plans}
        defaultEmail={current?.payer_email ?? user.email ?? ""}
        current={
          current && {
            status: current.status,
            planLabel: isStorePlan(current.plan) ? PLAN_LABELS[current.plan] : current.plan,
            amount: Number(current.amount),
          }
        }
        canSubscribe={store.is_active && store.paid_until !== null}
        graceDays={GRACE_DAYS}
      />

      {payments.data && payments.data.length > 0 && (
        <section aria-labelledby="payments-title">
          <h2 id="payments-title" className="font-serif text-3xl text-text-primary">
            Pagos acreditados
          </h2>
          <div className="mt-3 rule-double" aria-hidden="true" />
          <ul className="divide-y divide-border">
            {payments.data.map((payment) => (
              <li key={payment.mp_invoice_id} className="py-2.5 flex items-baseline gap-2 text-sm">
                <span className="tabular-nums text-text-primary">{formatDay(payment.created_at)}</span>
                <span className="leader" aria-hidden="true" />
                <span className="tabular-nums text-text-primary">
                  {formatCurrencyARS(Number(payment.amount))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
