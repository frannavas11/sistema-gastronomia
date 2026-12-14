"use server";

import type { Json } from "@/types/supabase";
import { MAX_IMAGE_BYTES } from "@/lib/image";
import { cleanWhatsAppNumber } from "@/lib/whatsapp";
import { validateDeliveryZones, type DeliveryZoneInput } from "@/lib/deliveryZones";
import {
  getOpenState,
  nextOpeningAfter,
  parseHoursMode,
  parseOpeningHours,
  validateOpeningHours,
  type HoursMode,
  type OpeningShift,
} from "@/lib/openingHours";
import {
  DEFAULT_PRIMARY,
  assertValidPrice,
  normalizeImageUrl,
  ownerAction,
  removeStoredImage,
} from "./_shared";

export async function toggleStoreOpenStatus(storeId: string, newIsOpen: boolean) {
  return ownerAction(storeId, ["/admin", "/admin/settings"], async ({ db }) => {
    const { error } = await db.from("stores").update({ is_open: newIsOpen }).eq("id", storeId);
    if (error) throw new Error(`Error al actualizar el estado del local: ${error.message}`);
    return { is_open: newIsOpen };
  });
}

const HOURS_COLUMNS = "is_open, hours_mode, opening_hours, closed_until";

/**
 * Modo automático: cerrar hasta el próximo turno (feriado, se terminó la mercadería) o
 * volver a abrir dentro del horario. La pausa se levanta sola al llegar el próximo turno.
 */
export async function setStorePause(storeId: string, paused: boolean) {
  return ownerAction(storeId, ["/admin"], async ({ db }) => {
    const { data: store, error: readError } = await db
      .from("stores")
      .select(HOURS_COLUMNS)
      .eq("id", storeId)
      .single();
    if (readError || !store) throw new Error("No se pudo leer el horario del local.");
    if (parseHoursMode(store.hours_mode) !== "auto") {
      throw new Error("La pausa sólo aplica con el horario automático.");
    }

    const now = new Date();
    let closedUntil: string | null = null;
    if (paused) {
      const next = nextOpeningAfter(parseOpeningHours(store.opening_hours), now);
      if (!next) throw new Error("Cargá al menos un turno en Ajustes → Horarios.");
      closedUntil = next.toISOString();
    }

    const { error } = await db.from("stores").update({ closed_until: closedUntil }).eq("id", storeId);
    if (error) throw new Error(`Error al actualizar el estado del local: ${error.message}`);
    return { state: getOpenState({ ...store, closed_until: closedUntil }, now) };
  });
}

/**
 * Guarda la lista completa de zonas de envío del local: actualiza las existentes (mismo id,
 * para no invalidar la zona que un cliente tenga elegida), crea las nuevas y borra las que
 * ya no están. Lista vacía = vuelve al costo de envío único.
 */
export async function saveDeliveryZones(payload: { storeId: string; zones: DeliveryZoneInput[] }) {
  return ownerAction(payload.storeId, ["/admin/settings", "/admin/orders"], async ({ db }) => {
    const storeId = payload.storeId;
    const zones = validateDeliveryZones(payload.zones);

    const { data: existing, error: readError } = await db
      .from("delivery_zones")
      .select("id, name")
      .eq("store_id", storeId);
    if (readError || !existing) throw new Error("No se pudieron leer las zonas actuales.");

    const existingById = new Map(existing.map((z) => [z.id, z.name]));
    const kept = zones.filter((z) => z.id && existingById.has(z.id));
    const created = zones.filter((z) => !z.id || !existingById.has(z.id));

    // 1. Borrar las que se quitaron
    const keptIds = kept.map((z) => z.id as string);
    const removeQuery = db.from("delivery_zones").delete().eq("store_id", storeId);
    const { error: deleteError } =
      keptIds.length > 0 ? await removeQuery.not("id", "in", `(${keptIds.join(",")})`) : await removeQuery;
    if (deleteError) throw new Error(`Error al borrar zonas: ${deleteError.message}`);

    // 2. Renombres: primero un nombre temporal, para que intercambiar dos nombres no choque
    //    con la restricción única (store_id, name)
    const renamed = kept.filter((z) => existingById.get(z.id as string) !== z.name);
    for (const zone of renamed) {
      const { error } = await db
        .from("delivery_zones")
        .update({ name: `~${zone.id}`.slice(0, 60) })
        .eq("id", zone.id as string)
        .eq("store_id", storeId);
      if (error) throw new Error(`Error al renombrar la zona "${zone.name}": ${error.message}`);
    }

    // 3. Valores finales y orden (el de la lista)
    for (const zone of kept) {
      const { error } = await db
        .from("delivery_zones")
        .update({ name: zone.name, fee: zone.fee, display_order: zones.indexOf(zone) })
        .eq("id", zone.id as string)
        .eq("store_id", storeId);
      if (error) throw new Error(`Error al guardar la zona "${zone.name}": ${error.message}`);
    }

    // 4. Zonas nuevas
    if (created.length > 0) {
      const { error } = await db.from("delivery_zones").insert(
        created.map((zone) => ({
          store_id: storeId,
          name: zone.name,
          fee: zone.fee,
          display_order: zones.indexOf(zone),
        })),
      );
      if (error) throw new Error(`Error al crear zonas: ${error.message}`);
    }

    const { data: saved, error: savedError } = await db
      .from("delivery_zones")
      .select("id, name, fee")
      .eq("store_id", storeId)
      .order("display_order", { ascending: true });
    if (savedError || !saved) throw new Error("Las zonas se guardaron, pero no se pudieron releer.");
    return { zones: saved.map((z) => ({ id: z.id, name: z.name, fee: Number(z.fee) })) };
  });
}

/** Guarda el modo (manual/automático) y los turnos de la semana. Siempre levanta la pausa. */
export async function updateOpeningHours(payload: {
  storeId: string;
  mode: HoursMode;
  shifts: OpeningShift[];
}) {
  return ownerAction(payload.storeId, ["/admin", "/admin/settings"], async ({ db }) => {
    const mode = parseHoursMode(payload.mode);
    const shifts = validateOpeningHours(payload.shifts);
    if (mode === "auto" && shifts.length === 0) {
      throw new Error("Para el horario automático cargá al menos un turno.");
    }

    const { error } = await db
      .from("stores")
      .update({ hours_mode: mode, opening_hours: shifts as unknown as Json, closed_until: null })
      .eq("id", payload.storeId);
    if (error) throw new Error(`Error al guardar los horarios: ${error.message}`);
    return {};
  });
}

export async function updateStoreSettings(payload: {
  storeId: string;
  name: string;
  phoneWhatsapp: string;
  deliveryCost: number;
  minOrderAmount: number;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  primaryColor?: string | null;
  /** Alias/CBU para transferencias. Vacío → null. Sólo se actualiza si viene definido. */
  paymentAlias?: string | null;
  /** Tiempo estimado de entrega/retiro (ej. "30-45 min"). Vacío → null. */
  estimatedTime?: string | null;
}) {
  return ownerAction(payload.storeId, ["/admin", "/admin/settings"], async ({ db }) => {
    const name = payload.name.trim();
    if (name.length < 2 || name.length > 80) {
      throw new Error("El nombre del comercio debe tener entre 2 y 80 caracteres.");
    }
    const phone = cleanWhatsAppNumber(payload.phoneWhatsapp);
    if (phone.length < 10 || phone.length > 15) {
      throw new Error("Ingresá un WhatsApp válido con código de país (ej. 5491122334455).");
    }
    assertValidPrice(payload.deliveryCost, "El costo de envío no es válido.");
    assertValidPrice(payload.minOrderAmount, "El monto mínimo no es válido.");

    const updateData: {
      name: string;
      phone_whatsapp: string;
      delivery_cost: number;
      min_order_amount: number;
      logo_url?: string | null;
      banner_url?: string | null;
      theme_colors?: Json;
      payment_alias?: string | null;
      estimated_time?: string | null;
    } = {
      name,
      phone_whatsapp: phone,
      delivery_cost: payload.deliveryCost,
      min_order_amount: payload.minOrderAmount,
    };

    if (payload.paymentAlias !== undefined) {
      const alias = typeof payload.paymentAlias === "string" ? payload.paymentAlias.trim() : "";
      if (alias.length > 60) {
        throw new Error("El alias de pago no puede superar los 60 caracteres.");
      }
      updateData.payment_alias = alias || null;
    }

    if (payload.estimatedTime !== undefined) {
      const estimated =
        typeof payload.estimatedTime === "string" ? payload.estimatedTime.trim() : "";
      if (estimated.length > 20) {
        throw new Error("El tiempo estimado no puede superar los 20 caracteres.");
      }
      updateData.estimated_time = estimated || null;
    }

    if (payload.logoUrl !== undefined) updateData.logo_url = normalizeImageUrl(payload.logoUrl);
    if (payload.bannerUrl !== undefined) updateData.banner_url = normalizeImageUrl(payload.bannerUrl);

    if (payload.primaryColor !== undefined) {
      const color = payload.primaryColor?.trim() || DEFAULT_PRIMARY;
      if (!/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(color)) {
        throw new Error("El color principal debe ser un código hexadecimal válido (ej. #78232F).");
      }
      const { data: storeRecord } = await db
        .from("stores")
        .select("theme_colors")
        .eq("id", payload.storeId)
        .single();
      const existing = storeRecord?.theme_colors;
      const existingTheme =
        existing && typeof existing === "object" && !Array.isArray(existing)
          ? (existing as Record<string, Json>)
          : {};
      updateData.theme_colors = { ...existingTheme, primary: color };
    }

    const { data: prevStore } =
      payload.logoUrl !== undefined || payload.bannerUrl !== undefined
        ? await db.from("stores").select("logo_url, banner_url").eq("id", payload.storeId).single()
        : { data: null };

    const { error } = await db.from("stores").update(updateData).eq("id", payload.storeId);
    if (error) throw new Error(`Error al actualizar configuración: ${error.message}`);

    if (prevStore?.logo_url && updateData.logo_url !== undefined && prevStore.logo_url !== updateData.logo_url) {
      await removeStoredImage(db, payload.storeId, prevStore.logo_url);
    }
    if (prevStore?.banner_url && updateData.banner_url !== undefined && prevStore.banner_url !== updateData.banner_url) {
      await removeStoredImage(db, payload.storeId, prevStore.banner_url);
    }
    return {};
  });
}

/**
 * Sube una imagen al bucket público 'store-assets' de Supabase Storage.
 * El panel la comprime antes de enviarla. Valida tamaño y tipo MIME; la extensión se deriva del tipo real, no del nombre.
 */
export async function uploadStoreImage(formData: FormData) {
  const storeId = formData.get("storeId");
  const file = formData.get("file");
  return ownerAction(typeof storeId === "string" ? storeId : "", [], async ({ db, store }) => {
    if (!(file instanceof File)) throw new Error("No se seleccionó ningún archivo para subir.");

    const extensions: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/gif": "gif",
    };
    const ext = extensions[file.type];
    if (!ext) {
      throw new Error("Tipo de archivo no permitido. Solo se aceptan imágenes JPG, PNG, WEBP o GIF.");
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error("La imagen supera el límite de 3,5 MB permitido.");
    }

    const storagePath = `${store.id}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const { error: uploadError } = await db.storage
      .from("store-assets")
      .upload(storagePath, Buffer.from(await file.arrayBuffer()), { contentType: file.type });
    if (uploadError) throw new Error(`Error al subir la imagen: ${uploadError.message}`);

    const { data } = db.storage.from("store-assets").getPublicUrl(storagePath);
    return { url: data.publicUrl };
  });
}
