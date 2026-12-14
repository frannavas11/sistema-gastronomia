import Link from "next/link";
import { FINANCE_PERIODS, FINANCE_PERIOD_LABELS, type FinancePeriod } from "@/lib/format";

/** Piezas compartidas por Finanzas y Reportes. */

export const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2";

export function pluralize(count: number, singular: string, plural: string): string {
  return `${count.toLocaleString("es-AR")} ${count === 1 ? singular : plural}`;
}

export function formatPercent(value: number): string {
  return `${value.toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`;
}

/** Barra decorativa: el dato siempre está en texto al lado. */
export function Bar({ percent }: { percent: number }) {
  return (
    <div aria-hidden="true" className="mt-1.5 h-2 rounded-full bg-surface-2 overflow-hidden">
      <div
        className="h-full rounded-full bg-brand"
        style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
      />
    </div>
  );
}

export function PeriodNav({ basePath, period }: { basePath: string; period: FinancePeriod }) {
  return (
    <nav aria-label="Período">
      <ul className="grid grid-cols-4 gap-1 rounded-2xl bg-surface-2 p-1 border border-border">
        {FINANCE_PERIODS.map((value) => {
          const active = value === period;
          return (
            <li key={value}>
              <Link
                href={`${basePath}?period=${value}`}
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
  );
}
