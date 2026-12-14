import "server-only";

import { MPBadRequestError, MPNotFoundError, MPValidationError } from "mercadopago";
import { isUuid } from "@/lib/orders/pricing";
import { PLAN_LABELS } from "@/lib/subscription";
import type { createServiceClient } from "@/lib/supabase/service";
import type { Tables } from "@/types/supabase";
import { getBillingConfig, mercadoPagoClients, type PaidPlan } from "./mercadopago";

/**
 * Débito automático de la suscripción de los locales.
 *
 * Nunca se confía en el contenido de un aviso: con el id se consulta a Mercado Pago y recién
 * ahí se actualiza. Todo se puede repetir sin efecto doble (`apply_subscription_payment`).
 */
type ServiceClient = ReturnType<typeof createServiceClient>;
type SubscriptionRow = Tables<"store_subscriptions">;

const CURRENCY = "ARS";
const LIVE_STATUSES = ["authorized", "paused"];
const OPEN_STATUSES = ["pending", ...LIVE_STATUSES];
const KNOWN_STATUSES = [...OPEN_STATUSES, "cancelled"];
/** Pasado este tiempo, una fila sin id de Mercado Pago quedó de un intento cortado. */
const STALE_ATTEMPT_MS = 60_000;
/** Es el valor por defecto de Mercado Pago: con 20 o más responde 400 "Invalid value for limit". */
const INVOICE_PAGE_SIZE = 12;
const MAX_INVOICE_PAGES = 10;

export const BILLING_OFF = "El débito automático no está disponible por ahora.";
const MP_DOWN = "Mercado Pago no respondió. Probá de nuevo en unos minutos.";

function requireClients() {
  const config = getBillingConfig();
  if (!config) throw new Error(BILLING_OFF);
  return { config, ...mercadoPagoClients(config) };
}

async function updateRow(
  db: ServiceClient,
  id: string,
  values: Partial<Pick<SubscriptionRow, "status" | "mp_preapproval_id" | "init_point">>,
) {
  const { error } = await db
    .from("store_subscriptions")
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(`Error al actualizar la suscripción: ${error.message}`);
}

async function fetchOpenRows(db: ServiceClient, storeId: string): Promise<SubscriptionRow[]> {
  const { data, error } = await db
    .from("store_subscriptions")
    .select("*")
    .eq("store_id", storeId)
    .in("status", OPEN_STATUSES)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Error al consultar la suscripción: ${error.message}`);
  return data;
}

/** Busca por external_reference (nuestro id) o por el id de Mercado Pago. */
async function findRow(
  db: ServiceClient,
  reference: string | undefined,
  preapprovalId: string | undefined,
): Promise<SubscriptionRow | null> {
  const query = db.from("store_subscriptions").select("*");
  const filtered = isUuid(reference)
    ? query.eq("id", reference)
    : preapprovalId
      ? query.eq("mp_preapproval_id", preapprovalId)
      : null;
  if (!filtered) return null;
  const { data, error } = await filtered.maybeSingle();
  if (error) throw new Error(`Error al consultar la suscripción: ${error.message}`);
  // Un id que ya está asociado a otra autorización no puede hacerse pasar por ésta
  if (data?.mp_preapproval_id && preapprovalId && data.mp_preapproval_id !== preapprovalId) return null;
  return data;
}

/** Trae el estado real de la autorización. null: no existe o no es de esta plataforma. */
export async function syncPreapproval(db: ServiceClient, preapprovalId: string): Promise<string | null> {
  const { preApproval } = requireClients();
  let remote;
  try {
    remote = await preApproval.get({ id: preapprovalId });
  } catch (err) {
    if (err instanceof MPNotFoundError) return null;
    throw err;
  }
  const row = await findRow(db, remote.external_reference, remote.id);
  if (!row) return null;

  const status = remote.status ?? "";
  if (!KNOWN_STATUSES.includes(status)) {
    console.error("[billing] Estado de suscripción desconocido:", status);
    return row.status;
  }
  // Una autorización que dimos de baja y nadie firmó no vuelve a quedar en curso
  if (status === "pending" && row.status === "cancelled") return row.status;
  if (status !== row.status || !row.mp_preapproval_id) {
    await updateRow(db, row.id, { status, mp_preapproval_id: remote.id });
  }
  return status;
}

interface RemoteInvoice {
  id?: string | number;
  preapproval_id?: string;
  external_reference?: string;
  currency_id?: string;
  transaction_amount?: string | number;
  payment?: { id?: string | number; status?: string };
}

/** Acredita un cobro si está aprobado. Devuelve true sólo la primera vez. */
async function applyInvoice(db: ServiceClient, invoice: RemoteInvoice): Promise<boolean> {
  // "processed" no alcanza: también incluye los que agotaron los reintentos sin cobrarse
  if (!invoice.id || invoice.payment?.status !== "approved") return false;

  const row = await findRow(db, invoice.external_reference, invoice.preapproval_id);
  if (!row) return false;

  const amount = Number(invoice.transaction_amount);
  if (invoice.currency_id !== CURRENCY || !(amount >= Number(row.amount))) {
    console.error("[billing] Cobro con monto o moneda inesperados, no se acredita:", {
      invoice: invoice.id,
      subscription: row.id,
    });
    return false;
  }

  const { data, error } = await db.rpc("apply_subscription_payment", {
    p_subscription_id: row.id,
    p_invoice_id: String(invoice.id),
    p_payment_id: String(invoice.payment.id ?? ""),
    p_amount: amount,
  });
  if (error) throw new Error(`Error al acreditar el cobro: ${error.message}`);
  return data;
}

/** Aviso de un cobro: lo consulta en Mercado Pago y lo acredita. */
export async function syncInvoice(db: ServiceClient, invoiceId: string): Promise<boolean> {
  const { invoice } = requireClients();
  try {
    return await applyInvoice(db, await invoice.get({ id: invoiceId }));
  } catch (err) {
    if (err instanceof MPNotFoundError) return false;
    throw err;
  }
}

/** Respaldo por si se perdió algún aviso: revisa las últimas autorizaciones y todos sus cobros. */
export async function refreshStoreBilling(db: ServiceClient, storeId: string): Promise<void> {
  const { invoice } = requireClients();
  const { data, error } = await db
    .from("store_subscriptions")
    .select("mp_preapproval_id")
    .eq("store_id", storeId)
    .not("mp_preapproval_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(3);
  if (error) throw new Error(`Error al consultar la suscripción: ${error.message}`);

  try {
    for (const { mp_preapproval_id: id } of data) {
      if (!id) continue;
      await syncPreapproval(db, id);
      for (let page = 0; page < MAX_INVOICE_PAGES; page++) {
        const { results = [] } = await invoice.search({
          options: { preapproval_id: id, limit: INVOICE_PAGE_SIZE, offset: page * INVOICE_PAGE_SIZE },
        });
        for (const item of results) {
          // El filtro lo aplica Mercado Pago: se vuelve a comprobar antes de acreditar
          if (item.preapproval_id === id) await applyInvoice(db, item);
        }
        if (results.length < INVOICE_PAGE_SIZE) break;
      }
    }
  } catch (err) {
    console.error("[billing] No se pudo actualizar desde Mercado Pago:", err);
    throw new Error(MP_DOWN);
  }
}

/** Da de baja todas las autorizaciones abiertas del local. El tiempo ya pagado no se pierde. */
export async function cancelStoreBilling(db: ServiceClient, storeId: string): Promise<void> {
  const rows = await fetchOpenRows(db, storeId);
  if (rows.length === 0) return;
  const { preApproval } = requireClients();
  for (const row of rows) {
    if (row.mp_preapproval_id) {
      try {
        await preApproval.update({ id: row.mp_preapproval_id, body: { status: "cancelled" } });
      } catch (err) {
        // Pudo estar cancelada de antes (desde la cuenta del dueño): se confirma el estado real
        const status = await syncPreapproval(db, row.mp_preapproval_id).catch(() => undefined);
        if (status === "cancelled") continue;
        // Sin firmar y desconocida para Mercado Pago (ej. se creó con credenciales de prueba):
        // no puede cobrar nada. Una ya autorizada, en cambio, nunca se da por cancelada sin confirmar.
        const neverCharged = status === null && row.status === "pending";
        if (!neverCharged) {
          console.error("[billing] No se pudo cancelar la suscripción:", row.id, err);
          throw new Error("Mercado Pago no confirmó la baja del débito. Probá de nuevo en unos minutos.");
        }
      }
    }
    await updateRow(db, row.id, { status: "cancelled" });
  }
}

/** Sólo se redirige al checkout real de Mercado Pago. */
function assertCheckoutUrl(value: string | undefined): string {
  const url = value && URL.canParse(value) ? new URL(value) : null;
  if (url?.protocol !== "https:" || !/(^|\.)mercadopago\.com(\.ar)?$/.test(url.hostname)) {
    throw new Error(MP_DOWN);
  }
  return url.href;
}

/** Prepara la autorización del débito y devuelve el link donde el dueño la confirma. */
export async function startStoreBilling(
  db: ServiceClient,
  input: { storeId: string; plan: PaidPlan; payerEmail: string; backUrl: string },
): Promise<string> {
  const { config, preApproval } = requireClients();
  const amount = config.prices[input.plan];
  if (!amount) throw new Error("Ese plan no está disponible para débito automático.");

  const { data: store, error: storeError } = await db
    .from("stores")
    .select("is_active, paid_until")
    .eq("id", input.storeId)
    .single();
  if (storeError) throw new Error(`Error al consultar el local: ${storeError.message}`);
  if (!store.is_active) {
    throw new Error("Tu local está suspendido. Contactá al administrador de la plataforma.");
  }
  if (store.paid_until === null) {
    throw new Error("Tu local no tiene vencimiento: no hace falta que pagues.");
  }

  for (const row of await fetchOpenRows(db, input.storeId)) {
    let status: string | null = row.status;
    if (row.mp_preapproval_id) {
      status = await syncPreapproval(db, row.mp_preapproval_id).catch((err: unknown) => {
        console.error("[billing] No se pudo consultar la autorización anterior:", err);
        throw new Error(MP_DOWN);
      });
    } else if (Date.now() - Date.parse(row.created_at) < STALE_ATTEMPT_MS) {
      throw new Error("Ya se está preparando el pago. Esperá un minuto y probá de nuevo.");
    }
    if (status && LIVE_STATUSES.includes(status)) {
      throw new Error("Ya tenés el débito automático activado. Recargá la página.");
    }
    const reusable =
      status === "pending" &&
      row.plan === input.plan &&
      Number(row.amount) === amount &&
      row.payer_email === input.payerEmail;
    if (reusable && row.init_point) return assertCheckoutUrl(row.init_point);
  }
  // Lo que queda abierto es de otro plan, precio o email, o de un intento cortado
  await cancelStoreBilling(db, input.storeId);

  // Se registra antes de llamar a Mercado Pago; el índice único frena un doble clic
  const { data: row, error } = await db
    .from("store_subscriptions")
    .insert({
      store_id: input.storeId,
      plan: input.plan,
      amount,
      payer_email: input.payerEmail,
    })
    .select("id")
    .single();
  if (error?.code === "23505") {
    throw new Error("Ya se está preparando el pago. Esperá un minuto y probá de nuevo.");
  }
  if (error) throw new Error(`Error al registrar la suscripción: ${error.message}`);

  try {
    const created = await preApproval.create({
      body: {
        reason: `Carta digital - Plan ${PLAN_LABELS[input.plan]}`,
        external_reference: row.id,
        payer_email: input.payerEmail,
        back_url: input.backUrl,
        status: "pending",
        auto_recurring: {
          frequency: 1,
          frequency_type: "months",
          transaction_amount: amount,
          currency_id: CURRENCY,
        },
      },
      requestOptions: { idempotencyKey: row.id },
    });
    const initPoint = assertCheckoutUrl(created.init_point);
    if (!created.id) throw new Error(MP_DOWN);
    await updateRow(db, row.id, { mp_preapproval_id: created.id, init_point: initPoint });
    return initPoint;
  } catch (err) {
    console.error("[billing] No se pudo crear la suscripción:", err);
    // Si Mercado Pago llegó a crearla, quedó sin firmar y nadie tiene el link: no cobra nada
    await updateRow(db, row.id, { status: "cancelled" }).catch(() => {});
    if (err instanceof MPBadRequestError || err instanceof MPValidationError) {
      throw new Error("Mercado Pago rechazó los datos. Revisá que el email sea el de tu cuenta.");
    }
    throw new Error(MP_DOWN);
  }
}
