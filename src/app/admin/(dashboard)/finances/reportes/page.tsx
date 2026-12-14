import Link from "next/link";
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp } from "lucide-react";
import { Bar, FOCUS_RING, PeriodNav, formatPercent, pluralize } from "@/components/admin/FinanceParts";
import { NoStoreNotice } from "@/components/admin/NoStoreNotice";
import { fetchSales, rankProducts, summarizeSales, type RankedProduct } from "@/lib/finances";
import {
  PREVIOUS_PERIOD_LABELS,
  formatCurrencyARS,
  parseFinancePeriod,
  periodRangeAR,
  previousRangeAR,
} from "@/lib/format";
import {
  percentChange,
  salesByHour,
  salesByWeekday,
  salesByZone,
  unsoldProducts,
} from "@/lib/reports";
import { getOwnerContext } from "@/lib/supabase/owner";

export const dynamic = "force-dynamic";

interface ReportsPageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

interface MenuProduct {
  id: string;
  name: string;
  is_available: boolean | null;
  created_at: string | null;
}

type Totals = { total: number; count: number; averageTicket: number };

const formatAverage = (value: number) => value.toLocaleString("es-AR", { maximumFractionDigits: 1 });

function Section({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="font-serif text-3xl text-text-primary">
        {title}
      </h2>
      {note && <p className="mt-1 text-xs text-text-secondary">{note}</p>}
      <div className="mt-3 rule-double" aria-hidden="true" />
      {children}
    </section>
  );
}

function Change({ value }: { value: number | null }) {
  if (value === null) return <span className="text-text-tertiary">Sin datos para comparar</span>;
  if (value === 0) return <span className="text-text-secondary">Igual que antes</span>;
  const up = value > 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span className={`inline-flex items-center gap-1 font-semibold ${up ? "text-success" : "text-error"}`}>
      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
      {up ? "+" : "−"}
      {formatPercent(Math.abs(value))}
    </span>
  );
}

/** Totales del período contra el tramo anterior (null: no se pudo consultar). */
function Comparison({
  current,
  previous,
  previousLabel,
}: {
  current: Totals;
  previous: Totals | null;
  previousLabel: string;
}) {
  const kpis = [
    { label: "Total facturado", key: "total", format: formatCurrencyARS },
    { label: "Pedidos", key: "count", format: (n: number) => n.toLocaleString("es-AR") },
    { label: "Ticket promedio", key: "averageTicket", format: formatCurrencyARS },
  ] as const;
  return (
    <div className="space-y-2">
      <div className="grid gap-px sm:grid-cols-3 bg-border border border-border rounded-3xl overflow-hidden">
        {kpis.map(({ label, key, format }) => (
          <dl key={key} className="bg-surface p-5 min-w-0">
            <dt className="eyebrow text-text-tertiary">{label}</dt>
            <dd className="mt-3 font-serif text-3xl leading-none text-text-primary tabular-nums tracking-tight break-words">
              {format(current[key])}
            </dd>
            {previous && (
              <dd className="mt-3 text-xs tabular-nums flex flex-wrap gap-x-2 gap-y-1">
                <Change value={percentChange(current[key], previous[key])} />
                {previous[key] > 0 && <span className="text-text-secondary">antes {format(previous[key])}</span>}
              </dd>
            )}
          </dl>
        ))}
      </div>
      {previous ? (
        <p className="text-xs text-text-secondary">
          Comparado con {previousLabel}, hasta esta misma hora.
        </p>
      ) : (
        <p role="alert" className="text-xs text-error">
          No se pudo consultar el período anterior para comparar.
        </p>
      )}
    </div>
  );
}

/** Filas con barra: la barra representa los pedidos y el monto va como dato secundario. */
function BarList({ rows }: { rows: { key: string | number; label: string; value: number; main: string; detail: string }[] }) {
  const max = Math.max(0, ...rows.map((row) => row.value));
  return (
    <ul className="divide-y divide-border">
      {rows.map((row) => (
        <li key={row.key} className="py-2.5">
          <div className="flex items-baseline gap-2 text-sm">
            <span className={`min-w-0 break-words ${row.value > 0 ? "text-text-primary" : "text-text-tertiary"}`}>
              {row.label}
            </span>
            <span className="leader" aria-hidden="true" />
            {row.value > 0 ? (
              <span className="text-right tabular-nums">
                <span className="text-text-primary font-semibold whitespace-nowrap">{row.main}</span>{" "}
                <span className="text-xs text-text-secondary whitespace-nowrap">{row.detail}</span>
              </span>
            ) : (
              <span className="text-text-tertiary whitespace-nowrap">Sin ventas</span>
            )}
          </div>
          {row.value > 0 && <Bar percent={(row.value / max) * 100} />}
        </li>
      ))}
    </ul>
  );
}

function ProductRanking({ ranking }: { ranking: RankedProduct[] }) {
  if (ranking.length === 0) {
    return (
      <p className="py-6 font-serif italic text-text-secondary">
        Los pedidos del período no tienen productos cargados.
      </p>
    );
  }
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs text-text-secondary border-b border-border">
          <th scope="col" className="py-2 pr-3 font-medium">
            Producto
          </th>
          <th scope="col" className="py-2 px-3 font-medium text-right">
            Unidades
          </th>
          <th scope="col" className="py-2 pl-3 font-medium text-right">
            Facturado
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {ranking.map((product, index) => (
          <tr key={product.productId ?? `name:${product.name}`}>
            <th scope="row" className="py-2.5 pr-3 font-normal text-left text-text-primary break-words">
              <span className="text-text-tertiary tabular-nums">{index + 1}.</span> {product.name}
              {product.productId === null && (
                <span className="block text-xs text-text-tertiary">Ya no está en la carta</span>
              )}
            </th>
            <td className="py-2.5 px-3 text-right tabular-nums text-text-primary">
              {product.units.toLocaleString("es-AR")}
            </td>
            <td className="py-2.5 pl-3 text-right tabular-nums text-text-primary whitespace-nowrap">
              {formatCurrencyARS(product.total)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function ReportsPage({ searchParams }: ReportsPageProps) {
  const { store, supabase } = await getOwnerContext();
  if (!store) return <NoStoreNotice />;

  const period = parseFinancePeriod((await searchParams).period);
  const now = new Date();
  const range = periodRangeAR(period, now);

  // Un error de consulta se muestra: nunca se convierte en $0
  const logError = (err: unknown) => {
    console.error("[reportes]", err);
    return null;
  };
  const [sales, previousSales, productsResult] = await Promise.all([
    fetchSales(supabase, store.id, range).catch(logError),
    fetchSales(supabase, store.id, previousRangeAR(period, now)).catch(logError),
    supabase
      .from("products")
      .select("id, name, is_available, created_at")
      .eq("store_id", store.id)
      .or("is_active.is.null,is_active.eq.true")
      .order("name"),
  ]);
  if (productsResult.error) logError(productsResult.error);

  return (
    <div className="space-y-8">
      <header>
        <Link
          href={`/admin/finances?period=${period}`}
          className={`inline-flex items-center gap-1.5 min-h-[44px] text-sm text-text-secondary hover:text-text-primary transition-colors rounded-full ${FOCUS_RING}`}
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Finanzas
        </Link>
        <h1 className="mt-2 font-serif text-4xl sm:text-5xl text-text-primary tracking-tight">Reportes</h1>
        <p className="mt-2 text-text-secondary">Cuándo se vende más y qué conviene tener en la carta.</p>
      </header>

      <PeriodNav basePath="/admin/finances/reportes" period={period} />

      {sales ? (
        <ReportsDetail
          sales={sales}
          previousSales={previousSales}
          products={productsResult.error ? null : productsResult.data}
          dayKeys={range.dayKeys}
          rangeStartIso={range.startIso}
          previousLabel={PREVIOUS_PERIOD_LABELS[period]}
        />
      ) : (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-2xl bg-error-soft border border-error-border text-sm text-error"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            <span className="font-semibold">No se pudieron consultar las ventas.</span> Recargá la página en
            unos minutos. Tus pedidos no se perdieron.
          </p>
        </div>
      )}
    </div>
  );
}

type Sales = Awaited<ReturnType<typeof fetchSales>>;

function ReportsDetail({
  sales,
  previousSales,
  products,
  dayKeys,
  rangeStartIso,
  previousLabel,
}: {
  sales: Sales;
  previousSales: Sales | null;
  /** null: no se pudo consultar la carta. */
  products: MenuProduct[] | null;
  dayKeys: string[];
  rangeStartIso: string;
  previousLabel: string;
}) {
  const comparison = (
    <Comparison
      current={summarizeSales(sales, { dayKeys })}
      previous={previousSales && summarizeSales(previousSales, { dayKeys: [] })}
      previousLabel={previousLabel}
    />
  );

  if (sales.length === 0) {
    return (
      <>
        {comparison}
        <div className="py-16 text-center border-y border-border">
          <p className="font-serif text-3xl text-text-primary">Sin ventas en este período</p>
          <p className="mt-2 font-serif italic text-text-secondary">Probá con un período más largo.</p>
        </div>
      </>
    );
  }

  const ranking = rankProducts(sales);
  const unsold = products && unsoldProducts(products, ranking);
  const zones = salesByZone(sales);

  return (
    <>
      {comparison}

      <div className="grid gap-8 lg:grid-cols-2">
        <Section
          id="by-hour-title"
          title="Por hora"
          note="Suma del período. Las mesas cuentan a la hora en que se cobran."
        >
          <BarList
            rows={salesByHour(sales).map((row) => ({
              key: row.hour,
              label: `${String(row.hour).padStart(2, "0")} a ${String((row.hour + 1) % 24).padStart(2, "0")} h`,
              value: row.count,
              main: pluralize(row.count, "pedido", "pedidos"),
              detail: formatCurrencyARS(row.total),
            }))}
          />
        </Section>

        {/* Con un solo día no hay nada que comparar */}
        {dayKeys.length > 1 && (
          <Section
            id="by-weekday-title"
            title="Por día de la semana"
            note="Promedio por día. El día de hoy cuenta aunque no haya terminado."
          >
            <BarList
              rows={salesByWeekday(sales, dayKeys).map((row) => ({
                key: row.day,
                label: row.name.charAt(0).toUpperCase() + row.name.slice(1),
                value: row.averageCount,
                main: `${formatAverage(row.averageCount)} ${row.averageCount === 1 ? "pedido" : "pedidos"}`,
                detail: formatCurrencyARS(row.averageTotal),
              }))}
            />
          </Section>
        )}
      </div>

      {zones.length > 0 && (
        <Section id="by-zone-title" title="Por zona de envío" note="Sólo pedidos a domicilio.">
          <BarList
            rows={zones.map((row) => ({
              key: row.zone ?? "",
              label: row.zone ?? "Sin zona",
              value: row.count,
              main: pluralize(row.count, "pedido", "pedidos"),
              detail: `${formatCurrencyARS(row.total)} · envíos ${formatCurrencyARS(row.fees)}`,
            }))}
          />
        </Section>
      )}

      <Section id="ranking-title" title="Todos los productos vendidos" note="De más a menos unidades.">
        <ProductRanking ranking={ranking} />
      </Section>

      <Section
        id="unsold-title"
        title="Los que no se vendieron"
        note="Productos de tu carta sin ninguna venta en el período."
      >
        {unsold === null ? (
          <p role="alert" className="py-6 text-sm text-error">
            No se pudo consultar la carta.
          </p>
        ) : unsold.length === 0 ? (
          <p className="py-6 font-serif italic text-text-secondary">Se vendió de todo.</p>
        ) : (
          <ul className="divide-y divide-border">
            {unsold.map((product) => {
              const tags = [
                product.is_available === false && "Agotado",
                product.created_at && Date.parse(product.created_at) >= Date.parse(rangeStartIso) && "Nuevo",
              ].filter(Boolean);
              return (
                <li key={product.id} className="py-2.5 flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 break-words text-text-primary">{product.name}</span>
                  {tags.length > 0 && (
                    <span className="shrink-0 text-xs text-text-secondary">{tags.join(" · ")}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </>
  );
}
