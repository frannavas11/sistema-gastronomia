import Link from "next/link";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { CashRegisterClient } from "@/components/admin/CashRegisterClient";
import { NoStoreNotice } from "@/components/admin/NoStoreNotice";
import { describeDifference, formatCash, type CashSession } from "@/lib/cashRegister";
import { formatDateTimeAR } from "@/lib/format";
import { getOwnerContext } from "@/lib/supabase/owner";

export const dynamic = "force-dynamic";

const HISTORY_LIMIT = 30;

type OwnerClient = Awaited<ReturnType<typeof getOwnerContext>>["supabase"];

/** Caja abierta con sus totales y movimientos (con la sesión del dueño: respeta RLS). */
async function fetchOpenRegister(supabase: OwnerClient, storeId: string) {
  const { data: session, error } = await supabase
    .from("cash_sessions")
    .select("id, opened_at, opening_amount")
    .eq("store_id", storeId)
    .is("closed_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!session) return null;

  const [summary, movements] = await Promise.all([
    supabase.rpc("cash_session_summary", { p_store_id: storeId, p_session_id: session.id }),
    supabase
      .from("cash_movements")
      .select("id, kind, amount, reason, created_at")
      .eq("store_id", storeId)
      .eq("session_id", session.id)
      .order("created_at", { ascending: false }),
  ]);
  if (summary.error) throw new Error(summary.error.message);
  if (movements.error) throw new Error(movements.error.message);
  const totals = summary.data[0];
  if (!totals) throw new Error("La caja no devolvió totales");
  return { session, summary: totals, movements: movements.data };
}

async function fetchHistory(supabase: OwnerClient, storeId: string): Promise<CashSession[]> {
  const { data, error } = await supabase
    .from("cash_sessions")
    .select("*")
    .eq("store_id", storeId)
    .not("closed_at", "is", null)
    .order("opened_at", { ascending: false })
    .limit(HISTORY_LIMIT);
  if (error) throw new Error(error.message);
  return data;
}

function HistoryItem({ session }: { session: CashSession }) {
  const difference = Number(session.difference ?? 0);
  const rows = [
    { label: "Inicial", value: session.opening_amount },
    { label: `Ventas en efectivo (${session.cash_orders ?? 0})`, value: session.cash_sales ?? 0 },
    { label: "Ingresos", value: session.movements_in ?? 0 },
    { label: "Retiros", value: -(session.movements_out ?? 0) },
    { label: "Esperado", value: session.expected_amount ?? 0 },
    { label: "Contado", value: session.counted_amount ?? 0 },
  ];
  return (
    <li>
      <details className="py-3">
        <summary className="min-h-[44px] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 cursor-pointer text-sm rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
          <span className="text-text-primary tabular-nums">
            {formatDateTimeAR(session.opened_at)} → {formatDateTimeAR(session.closed_at)}
          </span>
          <span
            className={`font-semibold tabular-nums ${
              difference === 0 ? "text-success" : difference > 0 ? "text-warning-fg" : "text-error"
            }`}
          >
            {describeDifference(difference)}
          </span>
        </summary>
        <dl className="mt-2 space-y-1 text-sm">
          {rows.map((row) => (
            <div key={row.label} className="flex items-baseline gap-2">
              <dt className="text-text-secondary">{row.label}</dt>
              <span className="leader" aria-hidden="true" />
              <dd className="tabular-nums text-text-primary">{formatCash(row.value || 0)}</dd>
            </div>
          ))}
        </dl>
        {session.note && (
          <p className="mt-2 text-sm text-text-secondary break-words">Nota: {session.note}</p>
        )}
      </details>
    </li>
  );
}

export default async function CashRegisterPage() {
  const { store, supabase } = await getOwnerContext();
  if (!store) return <NoStoreNotice />;

  // Un error de consulta se muestra: nunca se convierte en "caja cerrada" ni en $0
  const [open, history] = await Promise.all([
    fetchOpenRegister(supabase, store.id).catch((err: unknown) => {
      console.error("[caja]", err);
      return undefined;
    }),
    fetchHistory(supabase, store.id).catch((err: unknown) => {
      console.error("[caja]", err);
      return undefined;
    }),
  ]);

  return (
    <div className="space-y-8 max-w-3xl">
      <header>
        <Link
          href="/admin/finances"
          className="inline-flex items-center gap-1.5 min-h-[44px] text-sm text-text-secondary hover:text-text-primary transition-colors rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Finanzas
        </Link>
        <h1 className="mt-2 font-serif text-4xl sm:text-5xl text-text-primary tracking-tight">
          Cierre de caja
        </h1>
        <p className="mt-2 text-text-secondary">
          Opcional. Abrí la caja al empezar el turno y al final compará el efectivo contado con el esperado.
        </p>
      </header>

      {open === undefined ? (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-2xl bg-error-soft border border-error-border text-sm text-error"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <p>No se pudo consultar la caja. Recargá la página en unos minutos.</p>
        </div>
      ) : (
        <CashRegisterClient key={open?.session.id ?? "closed"} storeId={store.id} open={open} />
      )}

      <section aria-labelledby="history-title">
        <h2 id="history-title" className="font-serif text-3xl text-text-primary">
          Cierres anteriores
        </h2>
        <div className="mt-3 rule-double" aria-hidden="true" />
        {history === undefined ? (
          <p role="alert" className="py-6 text-sm text-error">
            No se pudieron consultar los cierres anteriores.
          </p>
        ) : history.length === 0 ? (
          <p className="py-6 font-serif italic text-text-secondary">Todavía no cerraste ninguna caja.</p>
        ) : (
          <ul className="divide-y divide-border">
            {history.map((session) => (
              <HistoryItem key={session.id} session={session} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
