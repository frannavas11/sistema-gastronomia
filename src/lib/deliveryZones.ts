/**
 * Zonas de envío por barrio. Módulo puro (servidor y cliente).
 * Sin zonas cargadas, el local usa `stores.delivery_cost` (costo único), como siempre.
 * El costo que se cobra lo resuelve SIEMPRE el servidor (`resolveDeliveryFee` en lib/orders/pricing).
 */

export const MAX_DELIVERY_ZONES = 30;
export const MAX_ZONE_NAME_LENGTH = 60;
const MAX_FEE = 99_999_999.99;

export interface DeliveryZone {
  id: string;
  name: string;
  fee: number;
}

/** Zona como la edita el panel: sin id = nueva. */
export interface DeliveryZoneInput {
  id?: string | null;
  name: string;
  fee: number;
}

/** Validación estricta para guardar. Devuelve las zonas limpias o lanza un Error para el dueño. */
export function validateDeliveryZones(raw: unknown): DeliveryZoneInput[] {
  if (!Array.isArray(raw)) throw new Error("Formato de zonas inválido.");
  if (raw.length > MAX_DELIVERY_ZONES) {
    throw new Error(`Podés cargar hasta ${MAX_DELIVERY_ZONES} zonas.`);
  }

  const seen = new Set<string>();
  return raw.map((value, index) => {
    const zone = (value ?? {}) as Partial<DeliveryZoneInput>;
    const name = typeof zone.name === "string" ? zone.name.trim().replace(/\s+/g, " ") : "";
    if (!name) throw new Error(`La zona ${index + 1} no tiene nombre.`);
    if (name.length > MAX_ZONE_NAME_LENGTH) {
      throw new Error(`El nombre "${name.slice(0, 20)}…" supera los ${MAX_ZONE_NAME_LENGTH} caracteres.`);
    }
    const key = name.toLocaleLowerCase("es");
    if (seen.has(key)) throw new Error(`La zona "${name}" está repetida.`);
    seen.add(key);

    const fee = Number(zone.fee);
    if (!Number.isFinite(fee) || fee < 0 || fee > MAX_FEE) {
      throw new Error(`El costo de envío de "${name}" no es válido.`);
    }
    return {
      id: typeof zone.id === "string" && zone.id ? zone.id : null,
      name,
      fee: Math.round(fee * 100) / 100,
    };
  });
}

/** Envío más barato entre las zonas (para "Envío desde $X"), o null sin zonas. */
export function minZoneFee(zones: DeliveryZone[]): number | null {
  return zones.length > 0 ? Math.min(...zones.map((z) => z.fee)) : null;
}
