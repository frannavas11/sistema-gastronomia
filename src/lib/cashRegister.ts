import { formatCurrencyARS } from "@/lib/format";
import type { Tables } from "@/types/supabase";

/**
 * Caja del local (opcional). Los totales los calcula la base (`cash_session_summary`),
 * tanto para la caja abierta como para el cierre.
 */
export const MAX_MOVEMENT_REASON_LENGTH = 100;
export const MAX_CASH_NOTE_LENGTH = 300;

export type CashMovementKind = "in" | "out";
export type CashSession = Tables<"cash_sessions">;
export type CashMovement = Pick<
  Tables<"cash_movements">,
  "id" | "kind" | "amount" | "reason" | "created_at"
>;

export interface CashSummary {
  cash_sales: number;
  cash_orders: number;
  movements_in: number;
  movements_out: number;
}

/** Suma en centavos para no arrastrar errores de punto flotante. */
export function expectedCash(openingAmount: number, summary: CashSummary): number {
  const cents = (value: number) => Math.round(value * 100);
  return (
    (cents(openingAmount) +
      cents(summary.cash_sales) +
      cents(summary.movements_in) -
      cents(summary.movements_out)) /
    100
  );
}

/** En el arqueo los centavos importan: se muestran sólo si los hay. */
export function formatCash(amount: number): string {
  if (Number.isInteger(amount)) return formatCurrencyARS(amount);
  return amount.toLocaleString("es-AR", {
    style: "currency",
    currency: "ARS",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** "Sobran $500", "Faltan $500" o "Cierra justo". */
export function describeDifference(difference: number): string {
  const rounded = Math.round(difference * 100) / 100;
  if (rounded === 0) return "Cierra justo";
  return rounded > 0 ? `Sobran ${formatCash(rounded)}` : `Faltan ${formatCash(-rounded)}`;
}
