import Link from "next/link";
import { AlertTriangle, Banknote, Download } from "lucide-react";
import { NoStoreNotice } from "@/components/admin/NoStoreNotice";
import { getOwnerContext } from "@/lib/supabase/owner";
import { fetchOpenTables, fetchSales, summarizeSales, type SalesSummary } from "@/lib/finances";
import {
  DELIVERY_LABELS,
  FINANCE_PERIODS,
  FINANCE_PERIOD_LABELS,
  PAYMENT_LABELS,
  formatCurrencyARS,
  parseFinancePeriod,
  periodRangeAR,
} from "@/lib/format";

export const dynamic = "force-dynamic";

interface FinancesPageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2";

const HEADER_BUTTON = `min-h-[44px] px-4 rounded-full border border-border-strong bg-surface text-sm font-semibold text-text-primary hover:bg-surface-2 transition-colors inline-flex items-center justify-center gap-2 ${FOCUS_RING}`;

// La clave del día ya está en hora AR: se formatea en UTC para no correrla
const dayFormatter = new Intl.DateTimeFormat("es-AR", {
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  timeZone: "UTC",
});

function formatDayKey(day: string): string {
  return dayFormatter.format(new Date(`${day}T00:00:00Z`));
}

function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function formatPercent(value: number): string {
  return `${value.toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`;
}

/** Barra decorativa: el dato siempre está en texto al lado. */
function Bar({ percent }: { percent: number }) {
  return (
    <div aria-hidden="true" className="mt-1.5 h-2 rounded-full bg-surface-2 overflow-hidden">
      <div
        className="h-full rounded-full bg-brand"
        style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
      />
    </div>
  );
}

interface BreakdownRow {
  key: string;
  label: string;
  total: number;
  count: number;
  percent: number;
}

/** Agrega las opciones conocidas que no tuvieron ventas en el período ("Sin ventas"). */
function withMissing(rows: BreakdownRow[], labels: Record<string, string>): BreakdownRow[] {
  const present = new Set(rows.map((row) => row.key));
  const missing = Object.entries(labels)
    .filter(([key]) => !present.has(key))
    .map(([key, label]) => ({ key, label, total: 0, count: 0, percent: 0 }));
  return [...rows, ...missing];
}

function Breakdown({
  id,
  title,
  note,
  rows,
}: {
  id: string;
  title: string;
  note: string;
  rows: BreakdownRow[];
}) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="font-serif text-3xl text-text-primary">
        {title}
      </h2>
      <p className="mt-1 text-xs text-text-secondary">{note}</p>
      <div className="mt-3 rule-double" aria-hidden="true" />
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.key} className="py-3">
            <div className="flex items-baseline gap-2 text-sm">
              <span className={row.count > 0 ? "text-text-primary" : "text-text-tertiary"}>{row.label}</span>
              <span className="leader" aria-hidden="true" />
              {row.count > 0 ? (
                <span className="font-serif text-lg tabular-nums text-text-primary">
                  {formatCurrencyARS(row.total)}
                </span>
              ) : (
                <span className="text-text-tertiary">Sin ventas</span>
              )}
            </div>
            {row.count > 0 && (
              <>
                <p className="text-xs text-text-secondary tabular-nums">
                  {pluralize(row.count, "pedido", "pedidos")} · {formatPercent(row.percent)}
                </p>
                <Bar percent={row.percent} />
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Kpis({ summary }: { summary: SalesSummary }) {
  const kpis = [
    { label: "Total facturado", value: formatCurrencyARS(summary.total) },
    { label: "Pedidos", value: summary.count.toLocaleString("es-AR") },
    { label: "Ticket promedio", value: formatCurrencyARS(summary.averageTicket) },
  ];
  const breakdown = [
    { label: "Productos netos", value: summary.netProducts },
    { label: "Envíos", value: summary.deliveryFees },
  ];

  return (
    <div className="grid gap-px sm:grid-cols-2 xl:grid-cols-4 bg-border border border-border rounded-3xl overflow-hidden">
      {kpis.map((kpi) => (
        <dl key={kpi.label} className="bg-surface p-5 min-w-0">
          <dt className="eyebrow text-text-tertiary">{kpi.label}</dt>
          <dd className="mt-3 font-serif text-3xl leading-none text-text-primary tabular-nums tracking-tight break-words">
            {kpi.value}
          </dd>
        </dl>
      ))}
      <dl className="bg-surface p-5 min-w-0 flex flex-col justify-center gap-2">
        {breakdown.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-3 text-sm">
            <dt className="text-text-secondary">{row.label}</dt>
            <dd className="font-serif text-lg tabular-nums text-text-primary">
              {formatCurrencyARS(row.value)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function SalesDetail({ summary }: { summary: SalesSummary }) {
  const bestDay = Math.max(0, ...summary.byDay.map((day) => day.total));

  return (
    <>
      <section aria-labelledby="by-day-title">
        <h2 id="by-day-title" className="font-serif text-3xl text-text-primary">
          Ventas por día
        </h2>
        <div className="mt-3 rule-double" aria-hidden="true" />
        <ul className="divide-y divide-border">
          {summary.byDay.map((day) => (
            <li key={day.day} className="py-2.5">
              <div className="flex items-baseline gap-2 text-sm">
                <span
                  className={`tabular-nums whitespace-nowrap ${
                    day.count > 0 ? "text-text-primary" : "text-text-tertiary"
                  }`}
                >
                  {formatDayKey(day.day)}
                </span>
                <span className="leader" aria-hidden="true" />
                {day.count > 0 ? (
                  <>
                    <span className="text-xs text-text-secondary tabular-nums whitespace-nowrap">
                      {pluralize(day.count, "pedido", "pedidos")}
                    </span>
                    <span className="font-serif text-lg tabular-nums text-text-primary">
                      {formatCurrencyARS(day.total)}
                    </span>
                  </>
                ) : (
                  <span className="text-text-tertiary">Sin ventas</span>
                )}
              </div>
              {day.count > 0 && <Bar percent={bestDay > 0 ? (day.total / bestDay) * 100 : 0} />}
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <Breakdown
          id="by-payment-title"
          title="Por forma de pago"
          note="Porcentaje sobre el monto facturado."
          rows={withMissing(
            summary.byPayment.map(({ method, ...row }) => ({ key: method, ...row })),
            PAYMENT_LABELS,
          )}
        />
        <Breakdown
          id="by-delivery-title"
          title="Por modalidad"
          note="Porcentaje sobre la cantidad de pedidos."
          rows={withMissing(
            summary.byDelivery.map(({ type, ...row }) => ({ key: type, ...row })),
            DELIVERY_LABELS,
          )}
        />
      </div>

      <section aria-labelledby="top-title">
        <h2 id="top-title" className="font-serif text-3xl text-text-primary">
          Los 5 más vendidos
        </h2>
        <div className="mt-3 rule-double" aria-hidden="true" />
        {summary.topProducts.length === 0 ? (
          <p className="py-6 font-serif italic text-text-secondary">
            Los pedidos del período no tienen productos cargados.
          </p>
        ) : (
          <ol className="divide-y divide-border">
            {summary.topProducts.map((product, index) => (
              <li key={index} className="flex items-baseline gap-3 py-3 text-sm">
                <span
                  className="font-serif text-2xl text-text-tertiary tabular-nums w-6 shrink-0"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-text-primary break-words">{product.name}</p>
                  <p className="text-xs text-text-secondary tabular-nums">
                    {pluralize(product.units, "unidad", "unidades")}
                  </p>
                </div>
                <span className="leader" aria-hidden="true" />
                <span className="font-serif text-lg tabular-nums text-text-primary">
                  {formatCurrencyARS(product.total)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

export default async function FinancesPage({ searchParams }: FinancesPageProps) {
  const { store, supabase } = await getOwnerContext();
  if (!store) return <NoStoreNotice />;

  const period = parseFinancePeriod((await searchParams).period);
  const range = periodRangeAR(period);

  // Un error de consulta se muestra: nunca se convierte en $0
  const logError = (err: unknown) => {
    console.error("[finances]", err);
    return null;
  };
  const [sales, openTables] = await Promise.all([
    fetchSales(supabase, store.id, range).catch(logError),
    fetchOpenTables(supabase, store.id).catch(logError),
  ]);
  const summary = sales ? summarizeSales(sales, range) : null;

  return (
    <div className="space-y-8">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="eyebrow text-brand-fg">La caja</p>
          <h1 className="mt-2 font-serif text-4xl sm:text-5xl text-text-primary tracking-tight">Finanzas</h1>
          <p className="mt-2 text-text-secondary">Cuánto vendiste, cómo te pagaron y qué salió más.</p>
        </div>
        <div className="shrink-0 flex flex-wrap gap-2">
          <Link href="/admin/finances/caja" className={HEADER_BUTTON}>
            <Banknote className="w-4 h-4" aria-hidden="true" />
            Cierre de caja
          </Link>
          {/* <a> y no Link: es una descarga. Sin `download`: si falla, se ve el error */}
          <a href={`/admin/finances/export?period=${period}`} className={HEADER_BUTTON}>
            <Download className="w-4 h-4" aria-hidden="true" />
            Exportar CSV
          </a>
        </div>
      </header>

      <nav aria-label="Período">
        <ul className="grid grid-cols-4 gap-1 rounded-2xl bg-surface-2 p-1 border border-border">
          {FINANCE_PERIODS.map((value) => {
            const active = value === period;
            return (
              <li key={value}>
                <Link
                  href={`/admin/finances?period=${value}`}
                  aria-current={active ? "page" : undefined}
                  className={`min-h-[44px] px-1 rounded-xl text-sm flex items-center justify-center text-center whitespace-nowrap transition-colors ${FOCUS_RING} ${
                    active
                      ? "bg-surface text-brand-fg font-semibold shadow-xs"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  {FINANCE_PERIOD_LABELS[value]}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {summary ? (
        <Kpis summary={summary} />
      ) : (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-2xl bg-error-soft border border-error-border text-sm text-error"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            <span className="font-semibold">No se pudieron consultar las ventas.</span> Recargá la página
            en unos minutos. Tus pedidos no se perdieron.
          </p>
        </div>
      )}

      <div className="space-y-2 text-sm text-text-secondary">
        {openTables === null ? (
          <p role="alert" className="text-error">
            No se pudieron consultar las mesas sin cobrar.
          </p>
        ) : openTables.count > 0 ? (
          <p className="p-3 rounded-2xl bg-warning-soft border border-warning-border text-warning-fg tabular-nums">
            {pluralize(openTables.count, "comanda", "comandas")} de mesa sin cobrar ·{" "}
            {formatCurrencyARS(openTables.total)}. No se suman a los totales hasta que las cobres.
          </p>
        ) : null}
        <p>
          En envío y retiro se cuenta el pedido registrado (no hay marca de cobro). Las mesas se cuentan
          el día en que se cobran. Los cancelados no suman.
        </p>
      </div>

      {summary &&
        (summary.count === 0 ? (
          <div className="py-16 text-center border-y border-border">
            <p className="font-serif text-3xl text-text-primary">Sin ventas en este período</p>
            <p className="mt-2 font-serif italic text-text-secondary">
              Cuando entren pedidos o cobres una mesa, los vas a ver acá.
            </p>
          </div>
        ) : (
          <SalesDetail summary={summary} />
        ))}
    </div>
  );
}
