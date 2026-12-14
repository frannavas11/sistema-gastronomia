"use server";

import { PAID_PLANS, type PaidPlan } from "@/lib/billing/mercadopago";
import { cancelStoreBilling, refreshStoreBilling, startStoreBilling } from "@/lib/billing/subscriptions";
import { getSiteUrl } from "@/lib/siteUrl";
import { ownerAction } from "./_shared";

const BILLING_PATHS = ["/admin/suscripcion"];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Devuelve el link de Mercado Pago donde el dueño autoriza el débito. El precio sale del servidor. */
export async function startAutoBilling(payload: { storeId: string; plan: PaidPlan; payerEmail: string }) {
  return ownerAction(payload.storeId, BILLING_PATHS, async ({ db }) => {
    if (!PAID_PLANS.includes(payload.plan)) throw new Error("El plan no es válido.");
    const payerEmail =
      typeof payload.payerEmail === "string" ? payload.payerEmail.trim().toLowerCase() : "";
    if (payerEmail.length > 254 || !EMAIL_REGEX.test(payerEmail)) {
      throw new Error("Ingresá el email de tu cuenta de Mercado Pago.");
    }
    const checkoutUrl = await startStoreBilling(db, {
      storeId: payload.storeId,
      plan: payload.plan,
      payerEmail,
      backUrl: `${await getSiteUrl()}/admin/suscripcion`,
    });
    return { checkoutUrl };
  });
}

export async function cancelAutoBilling(storeId: string) {
  return ownerAction(storeId, BILLING_PATHS, async ({ db }) => {
    await cancelStoreBilling(db, storeId);
    return {};
  });
}

/** Vuelve a consultar a Mercado Pago (por si un aviso no llegó). */
export async function refreshAutoBilling(storeId: string) {
  return ownerAction(storeId, BILLING_PATHS, async ({ db }) => {
    await refreshStoreBilling(db, storeId);
    return {};
  });
}
