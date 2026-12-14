import "server-only";

import { Invoice, MercadoPagoConfig, PreApproval } from "mercadopago";
import type { StorePlan } from "@/lib/subscription";

/** Planes que se pueden pagar (la prueba no se cobra). */
export type PaidPlan = Exclude<StorePlan, "trial">;
export const PAID_PLANS: readonly PaidPlan[] = ["standard", "pro"];

const PRICE_ENV: Record<PaidPlan, string> = {
  standard: "MP_PRICE_STANDARD",
  pro: "MP_PRICE_PRO",
};

function parsePrice(raw: string | undefined): number | null {
  const value = Number(raw?.trim() || Number.NaN);
  return Number.isFinite(value) && value > 0 && value <= 99_999_999 ? Math.round(value * 100) / 100 : null;
}

export interface BillingConfig {
  accessToken: string;
  webhookSecret: string;
  /** Precio mensual en pesos. Sin precio cargado, el plan no se ofrece. */
  prices: Partial<Record<PaidPlan, number>>;
}

/** null = cobro automático apagado (faltan credenciales): todo sigue con renovación manual. */
export function getBillingConfig(): BillingConfig | null {
  const accessToken = process.env.MP_ACCESS_TOKEN?.trim();
  const webhookSecret = process.env.MP_WEBHOOK_SECRET?.trim();
  if (!accessToken || !webhookSecret) return null;
  const prices: BillingConfig["prices"] = {};
  for (const plan of PAID_PLANS) {
    const price = parsePrice(process.env[PRICE_ENV[plan]]);
    if (price !== null) prices[plan] = price;
  }
  return { accessToken, webhookSecret, prices };
}

/** ¿Se puede ofrecer el débito automático? (credenciales y al menos un precio). */
export function isBillingEnabled(): boolean {
  const config = getBillingConfig();
  return config !== null && Object.keys(config.prices).length > 0;
}

/** Clientes del SDK oficial. Mercado Pago espera respuesta del webhook en menos de 22 s. */
export function mercadoPagoClients(config: BillingConfig) {
  const client = new MercadoPagoConfig({
    accessToken: config.accessToken,
    options: { timeout: 6000, maxRetries: 1 },
  });
  return { preApproval: new PreApproval(client), invoice: new Invoice(client) };
}
