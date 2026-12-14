"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { cancelAutoBilling, refreshAutoBilling, startAutoBilling } from "@/app/admin/actions";
import { formatCurrencyARS } from "@/lib/format";

const PRIMARY_CLASS =
  "min-h-[44px] px-6 rounded-full bg-brand text-brand-contrast text-sm font-semibold hover:bg-brand-dark disabled:opacity-60 active:scale-[0.97] transition-[background-color,transform,opacity] duration-150 ease-out motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30 inline-flex items-center justify-center gap-2";
const SECONDARY_CLASS =
  "min-h-[44px] px-4 rounded-full border border-border bg-surface text-sm font-semibold text-text-primary hover:border-border-strong disabled:opacity-60 active:scale-[0.97] transition-[border-color,transform,opacity] duration-150 ease-out motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand inline-flex items-center justify-center gap-2";
const CARD_CLASS = "bg-surface border border-border rounded-3xl p-6 sm:p-8 space-y-5";
const OFFLINE = "No hay conexión con el servidor. Intentá de nuevo.";

type PaidPlan = "standard" | "pro";
type Busy = "start" | "cancel" | "refresh" | null;

interface AutoBillingCardProps {
  storeId: string;
  /** Planes con precio cargado. Vacío = débito automático apagado. */
  plans: { plan: PaidPlan; label: string; price: number }[];
  defaultEmail: string;
  current: { status: string; planLabel: string; amount: number } | null;
  canSubscribe: boolean;
  graceDays: number;
}

/** Débito automático con Mercado Pago: alta, estado y baja. Los precios salen del servidor. */
export function AutoBillingCard({
  storeId,
  plans,
  defaultEmail,
  current,
  canSubscribe,
  graceDays,
}: AutoBillingCardProps) {
  const router = useRouter();
  const emailId = useId();
  const errorId = useId();
  const [plan, setPlan] = useState<PaidPlan | null>(plans[0]?.plan ?? null);
  const [email, setEmail] = useState(defaultEmail);
  const [busy, setBusy] = useState<Busy>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPending = current?.status === "pending";
  const isLive = current !== null && !isPending;

  // Al volver de Mercado Pago el aviso puede tardar: se consulta una vez el estado real
  const checked = useRef(false);
  useEffect(() => {
    if (!isPending || checked.current) return;
    checked.current = true;
    refreshAutoBilling(storeId)
      .then((res) => {
        if (res.success) router.refresh();
      })
      .catch(() => {});
  }, [isPending, storeId, router]);

  async function run<T extends object>(
    kind: Busy,
    action: () => Promise<({ success: true } & T) | { success: false; error: string }>,
    onSuccess: (result: T) => void,
  ) {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try {
      const res = await action();
      if (res.success) onSuccess(res);
      else setError(res.error);
    } catch {
      setError(OFFLINE);
    } finally {
      setBusy(null);
    }
  }

  const refresh = () =>
    run("refresh", () => refreshAutoBilling(storeId), () => {
      router.refresh();
      toast.success("Estado actualizado.");
    });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!plan) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setError("Ingresá el email de tu cuenta de Mercado Pago.");
      return;
    }
    void run(
      "start",
      () => startAutoBilling({ storeId, plan, payerEmail: email }),
      (res) => window.location.assign(res.checkoutUrl),
    );
  };

  const errorBox = error && (
    <p id={errorId} role="alert" className="p-3.5 rounded-xl bg-error-soft border border-error-border text-xs text-error">
      {error}
    </p>
  );
  const refreshButton = (
    <button type="button" onClick={refresh} disabled={busy !== null} className={SECONDARY_CLASS}>
      <RefreshCw
        className={`w-4 h-4 ${busy === "refresh" ? "animate-spin motion-reduce:animate-none" : ""}`}
        aria-hidden="true"
      />
      {isLive ? "Actualizar estado" : "Ya pagué, actualizar"}
    </button>
  );

  if (isLive) {
    const paused = current.status === "paused";
    return (
      <section className={CARD_CLASS}>
        <div>
          <h2 className="font-serif text-2xl text-text-primary">
            {paused ? "Débito automático en pausa" : "Débito automático activado"}
          </h2>
          <p className="mt-1 text-sm text-text-secondary tabular-nums">
            Plan {current.planLabel} · {formatCurrencyARS(current.amount)} por mes con Mercado Pago.
          </p>
          {paused && (
            <p className="mt-2 text-sm text-warning-fg">
              Mercado Pago no pudo cobrar. Revisá el medio de pago desde tu cuenta de Mercado Pago, en
              Suscripciones.
            </p>
          )}
        </div>
        {errorBox}
        {confirming ? (
          <div className="space-y-3">
            <p role="status" className="text-sm text-text-primary">
              No se te cobra más. Tu carta sigue funcionando hasta el vencimiento.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  run("cancel", () => cancelAutoBilling(storeId), () => {
                    setConfirming(false);
                    toast.success("Débito automático cancelado.");
                  })
                }
                className={SECONDARY_CLASS}
              >
                {busy === "cancel" && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                Sí, cancelar el débito
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setConfirming(false)}
                className={SECONDARY_CLASS}
              >
                Volver
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-3">
            {refreshButton}
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => setConfirming(true)}
              className={SECONDARY_CLASS}
            >
              Cancelar débito
            </button>
          </div>
        )}
      </section>
    );
  }

  if (plans.length === 0 || !canSubscribe) {
    return (
      <section className={CARD_CLASS}>
        <h2 className="font-serif text-2xl text-text-primary">Cómo se renueva</h2>
        <p className="text-sm text-text-secondary">
          La renovación la hace el administrador de la plataforma. Si tenés dudas, escribile.
        </p>
      </section>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className={CARD_CLASS}>
      <div>
        <h2 className="font-serif text-2xl text-text-primary">Activar el débito automático</h2>
        <p className="mt-1 text-sm text-text-secondary">
          Se autoriza en Mercado Pago. Cada cobro suma un mes a tu vencimiento, sin perder los días que ya
          tenés. Si un cobro falla, tu carta sigue {graceDays} días más después de vencer. Lo cancelás cuando
          quieras.
        </p>
      </div>

      {isPending && (
        <p className="p-3.5 rounded-xl bg-warning-soft border border-warning-border text-xs text-warning-fg">
          Tenés una autorización sin terminar. Continuá en Mercado Pago o, si ya la confirmaste, actualizá el
          estado.
        </p>
      )}

      <fieldset>
        <legend className="block text-xs font-medium text-text-secondary mb-1.5">Plan</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {plans.map((option) => (
            <label
              key={option.plan}
              className={`min-h-[56px] px-4 rounded-xl border flex items-center gap-3 cursor-pointer text-sm focus-within:ring-2 focus-within:ring-brand ${
                plan === option.plan ? "border-brand bg-brand-tint" : "border-border bg-background"
              }`}
            >
              <input
                type="radio"
                name="plan"
                value={option.plan}
                checked={plan === option.plan}
                onChange={() => setPlan(option.plan)}
                className="accent-brand"
              />
              <span className="font-semibold text-text-primary">{option.label}</span>
              <span className="ml-auto tabular-nums text-text-primary">
                {formatCurrencyARS(option.price)}/mes
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor={emailId} className="block text-xs font-medium text-text-secondary mb-1">
          Email de tu cuenta de Mercado Pago
        </label>
        <input
          id={emailId}
          name="payer_email"
          type="email"
          autoComplete="email"
          spellCheck={false}
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-describedby={error ? `${emailId}-hint ${errorId}` : `${emailId}-hint`}
          className="w-full min-h-[44px] px-3.5 bg-background border border-border rounded-xl text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-brand focus:bg-surface"
        />
        <p id={`${emailId}-hint`} className="mt-1 text-xs text-text-secondary">
          Tiene que ser el mismo con el que vas a pagar: si no coincide, Mercado Pago rechaza el cobro.
        </p>
      </div>

      {errorBox}

      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy !== null} className={PRIMARY_CLASS}>
          {busy === "start" ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
          )}
          {busy === "start" ? "Preparando…" : "Continuar en Mercado Pago"}
        </button>
        {isPending && refreshButton}
      </div>
    </form>
  );
}
