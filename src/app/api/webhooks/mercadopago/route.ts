import type { NextRequest } from "next/server";
import { InvalidWebhookSignatureError, WebhookSignatureValidator } from "mercadopago";
import { getBillingConfig } from "@/lib/billing/mercadopago";
import { syncInvoice, syncPreapproval } from "@/lib/billing/subscriptions";
import { createServiceClient } from "@/lib/supabase/service";

/** Consulta a Mercado Pago (con un reintento) y a la base; MP corta a los 22 s y reintenta. */
export const maxDuration = 30;

const MAX_BODY_LENGTH = 20_000;

function reply(status: number, message: string) {
  return Response.json({ message }, { status, headers: { "Cache-Control": "no-store" } });
}

function parseBody(raw: string): { type?: unknown; data?: { id?: unknown } } {
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

/**
 * Avisos de Mercado Pago sobre la suscripción de los locales. El aviso sólo trae un id: la firma
 * prueba que es legítimo y el dato se consulta en Mercado Pago. Con un error se responde 500 para
 * que lo reintenten; repetirlo es inofensivo.
 */
export async function POST(request: NextRequest) {
  const config = getBillingConfig();
  if (!config) return reply(503, "Cobro automático no configurado");

  const raw = await request.text();
  if (raw.length > MAX_BODY_LENGTH) return reply(413, "Cuerpo demasiado grande");
  const body = parseBody(raw);
  const params = request.nextUrl.searchParams;

  const bodyId = body.data?.id;
  const dataId =
    params.get("data.id") ?? (typeof bodyId === "string" || typeof bodyId === "number" ? String(bodyId) : "");
  // El id firmado es el mismo que después se consulta
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(dataId)) return reply(400, "Falta el id");

  try {
    WebhookSignatureValidator.validate({
      xSignature: request.headers.get("x-signature"),
      xRequestId: request.headers.get("x-request-id"),
      dataId,
      secret: config.webhookSecret,
    });
  } catch (err) {
    if (!(err instanceof InvalidWebhookSignatureError)) throw err;
    console.warn("[webhook mercadopago] Firma rechazada:", err.reason, err.requestId);
    return reply(401, "Firma inválida");
  }

  const topic = params.get("type") ?? body.type;
  try {
    const db = createServiceClient();
    if (topic === "subscription_authorized_payment") {
      await syncInvoice(db, dataId);
    } else if (topic === "subscription_preapproval") {
      await syncPreapproval(db, dataId);
    }
    return reply(200, "ok");
  } catch (err) {
    console.error("[webhook mercadopago]", topic, dataId, err);
    return reply(500, "Error al procesar el aviso");
  }
}
