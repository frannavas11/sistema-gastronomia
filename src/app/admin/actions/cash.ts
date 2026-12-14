"use server";

import { isUuid, roundMoney } from "@/lib/orders/pricing";
import {
  MAX_CASH_NOTE_LENGTH,
  MAX_MOVEMENT_REASON_LENGTH,
  type CashMovementKind,
} from "@/lib/cashRegister";
import { assertValidPrice, ownerAction } from "./_shared";

const CASH_PATHS = ["/admin/finances/caja"];

function parseMoney(value: unknown, message: string): number {
  if (typeof value !== "number") throw new Error(message);
  const amount = roundMoney(value);
  assertValidPrice(amount, message);
  return amount;
}

function assertSessionId(sessionId: unknown) {
  if (!isUuid(sessionId)) throw new Error("La caja no existe. Recargá la página.");
}

/** Abre la caja del local. Un índice único impide tener dos abiertas. */
export async function openCashSession(storeId: string, openingAmount: number) {
  return ownerAction(storeId, CASH_PATHS, async ({ db }) => {
    const amount = parseMoney(openingAmount, "Ingresá un monto inicial válido (puede ser 0).");
    const { error } = await db
      .from("cash_sessions")
      .insert({ store_id: storeId, opening_amount: amount });
    if (error?.code === "23505") throw new Error("Ya hay una caja abierta. Recargá la página.");
    if (error) throw new Error(`Error al abrir la caja: ${error.message}`);
    return {};
  });
}

/** Anota un ingreso o retiro de efectivo en la caja abierta. */
export async function addCashMovement(payload: {
  storeId: string;
  sessionId: string;
  kind: CashMovementKind;
  amount: number;
  reason: string;
}) {
  return ownerAction(payload.storeId, CASH_PATHS, async ({ db }) => {
    assertSessionId(payload.sessionId);
    if (payload.kind !== "in" && payload.kind !== "out") {
      throw new Error("El tipo de movimiento no es válido.");
    }
    const amount = parseMoney(payload.amount, "Ingresá un monto válido.");
    if (amount <= 0) throw new Error("El monto tiene que ser mayor a 0.");
    const reason = typeof payload.reason === "string" ? payload.reason.trim() : "";
    if (!reason) throw new Error("Escribí el motivo del movimiento.");
    if (reason.length > MAX_MOVEMENT_REASON_LENGTH) {
      throw new Error(`El motivo no puede superar los ${MAX_MOVEMENT_REASON_LENGTH} caracteres.`);
    }

    const { error } = await db.rpc("add_cash_movement", {
      p_store_id: payload.storeId,
      p_session_id: payload.sessionId,
      p_kind: payload.kind,
      p_amount: amount,
      p_reason: reason,
    });
    if (error) throw new Error(error.message);
    return {};
  });
}

/** Cierra la caja. Lo esperado lo calcula la base en el momento del cierre. */
export async function closeCashSession(payload: {
  storeId: string;
  sessionId: string;
  countedAmount: number;
  note?: string;
}) {
  return ownerAction(payload.storeId, CASH_PATHS, async ({ db }) => {
    assertSessionId(payload.sessionId);
    const counted = parseMoney(payload.countedAmount, "Ingresá cuánto efectivo contaste.");
    const note = typeof payload.note === "string" ? payload.note.trim() : "";
    if (note.length > MAX_CASH_NOTE_LENGTH) {
      throw new Error(`La nota no puede superar los ${MAX_CASH_NOTE_LENGTH} caracteres.`);
    }

    const { data, error } = await db.rpc("close_cash_session", {
      p_store_id: payload.storeId,
      p_session_id: payload.sessionId,
      p_counted: counted,
      p_note: note,
    });
    if (error) throw new Error(error.message);
    return { difference: Number(data.difference ?? 0) };
  });
}
