"use server";

import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/service";
import { isSuperadminEmail, requireSuperadmin } from "@/lib/supabase/superadmin";
import {
  isStorePlan,
  nextPaidUntil,
  paidUntilFromDateInput,
  type StorePlan,
} from "@/lib/subscription";
import { cancelStoreBilling } from "@/lib/billing/subscriptions";
import { slugError } from "@/lib/slug";
import { generatePassword } from "@/lib/password";
import { cleanWhatsAppNumber } from "@/lib/whatsapp";
import type { CreateStorePayload, StoreCredentials } from "@/types/superadmin";

type ServiceClient = ReturnType<typeof createServiceClient>;
type ActionResult<T extends object = object> =
  | ({ success: true } & T)
  | { success: false; error: string };

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const SLUG_TAKEN = "Ya existe un local con ese slug. Elegí otro.";

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Error desconocido";
}

/**
 * Envoltorio de las acciones del superadmin. `requireSuperadmin` va fuera del try:
 * el catch se tragaría su redirect.
 */
async function superadminAction<T extends object>(
  run: (db: ServiceClient) => Promise<T>,
): Promise<ActionResult<T>> {
  await requireSuperadmin();
  try {
    return { success: true, ...(await run(createServiceClient())) };
  } catch (err: unknown) {
    return { success: false, error: errorMessage(err) };
  }
}

function revalidateStore(slug: string) {
  revalidatePath("/superadmin");
  revalidatePath(`/${slug}`);
}

// ─── Validación (las actions son endpoints públicos: todo llega como unknown) ───

function parseRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Datos inválidos.");
  }
  return value as Record<string, unknown>;
}

function parseStoreId(value: unknown): string {
  if (typeof value !== "string" || !UUID_REGEX.test(value)) {
    throw new Error("El local no es válido.");
  }
  return value;
}

function parsePlan(value: unknown): StorePlan {
  if (!isStorePlan(value)) throw new Error("El plan no es válido.");
  return value;
}

/** null = sin vencimiento; cualquier otra cosa debe ser una fecha real "YYYY-MM-DD". */
function parsePaidUntil(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") throw new Error("La fecha de vencimiento no es válida.");
  return paidUntilFromDateInput(value);
}

function parseSlug(value: unknown): string {
  const slug = typeof value === "string" ? value.trim() : "";
  const error = slugError(slug);
  if (error) throw new Error(error);
  return slug;
}

function parseCreateStore(payload: unknown) {
  const input = parseRecord(payload);

  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name.length < 2 || name.length > 80) {
    throw new Error("El nombre del comercio debe tener entre 2 y 80 caracteres.");
  }
  const slug = parseSlug(input.slug);

  const rawPhone = typeof input.phoneWhatsapp === "string" ? input.phoneWhatsapp.trim() : "";
  const phoneWhatsapp = rawPhone.length <= 30 ? cleanWhatsAppNumber(rawPhone) : "";
  if (phoneWhatsapp.length < 10 || phoneWhatsapp.length > 15) {
    throw new Error("Ingresá un WhatsApp válido con código de país (ej. 5491122334455).");
  }

  const ownerEmail =
    typeof input.ownerEmail === "string" ? input.ownerEmail.trim().toLowerCase() : "";
  if (ownerEmail.length > 254 || !EMAIL_REGEX.test(ownerEmail)) {
    throw new Error("Ingresá un email válido para el dueño.");
  }
  // Si esa cuenta todavía no existiera, crearla acá le daría el superadmin a un cliente
  if (isSuperadminEmail(ownerEmail)) {
    throw new Error("El email del dueño no puede ser el del superadmin.");
  }

  // 72 bytes es el máximo que procesa bcrypt (Supabase Auth)
  const password = typeof input.password === "string" ? input.password : "";
  if (password.length < 8 || Buffer.byteLength(password) > 72) {
    throw new Error("La contraseña debe tener entre 8 y 72 caracteres.");
  }
  if (password !== password.trim()) {
    throw new Error("La contraseña no puede empezar ni terminar con espacios.");
  }

  const plan = parsePlan(input.plan);
  const paidUntil = parsePaidUntil(input.paidUntilDate);
  if (paidUntil !== null && new Date(paidUntil).getTime() < Date.now()) {
    throw new Error("La fecha de vencimiento ya pasó.");
  }
  if (typeof input.withTemplate !== "boolean") throw new Error("Datos inválidos.");

  return {
    name,
    slug,
    phoneWhatsapp,
    ownerEmail,
    password,
    plan,
    paidUntil,
    withTemplate: input.withTemplate,
  };
}

async function isSlugTaken(db: ServiceClient, slug: string): Promise<boolean> {
  const { data, error } = await db.from("stores").select("id").eq("slug", slug).limit(1);
  if (error) throw new Error(`Error al verificar el slug: ${error.message}`);
  return data.length > 0;
}

// ─── Alta de locales ──────────────────────────────────────────────────────────

const TEMPLATE_DESCRIPTION = "Producto de ejemplo: editalo desde tu panel.";
const TEMPLATE = [
  {
    name: "Platos Principales",
    products: [
      { name: "Milanesa con papas fritas", base_price: 12000 },
      { name: "Hamburguesa completa", base_price: 10000 },
    ],
  },
  {
    name: "Bebidas",
    products: [
      { name: "Agua mineral 500 ml", base_price: 2000 },
      { name: "Gaseosa 500 ml", base_price: 2500 },
    ],
  },
];

/** Carga la carta de ejemplo. Si falla limpia lo insertado y devuelve un aviso. */
async function insertTemplate(db: ServiceClient, storeId: string): Promise<string | undefined> {
  try {
    for (const [index, category] of TEMPLATE.entries()) {
      const { data, error } = await db
        .from("categories")
        .insert({
          store_id: storeId,
          name: category.name,
          is_active: true,
          display_order: (index + 1) * 10,
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message);

      const { error: productsError } = await db.from("products").insert(
        category.products.map((product, productIndex) => ({
          store_id: storeId,
          category_id: data.id,
          name: product.name,
          description: TEMPLATE_DESCRIPTION,
          base_price: product.base_price,
          is_active: true,
          is_available: true,
          display_order: (productIndex + 1) * 10,
        })),
      );
      if (productsError) throw new Error(productsError.message);
    }
    return undefined;
  } catch (err: unknown) {
    console.error("[createStore] Falló la carta de ejemplo:", errorMessage(err));
    // El local es nuevo: todo lo que tenga lo insertó este intento
    let cleaned = false;
    try {
      const products = await db.from("products").delete().eq("store_id", storeId);
      const categories = await db.from("categories").delete().eq("store_id", storeId);
      cleaned = !products.error && !categories.error;
    } catch (cleanupErr: unknown) {
      console.error("[createStore] Falló la limpieza de la carta:", errorMessage(cleanupErr));
    }
    return cleaned
      ? "El local se creó, pero no se pudo cargar la carta de ejemplo: quedó vacía."
      : "El local se creó, pero la carta de ejemplo quedó incompleta. Revisala desde el panel del local.";
  }
}

/**
 * Deshace un alta fallida. Borra también el local por si el insert llegó a confirmarse y sólo
 * se perdió la respuesta. Devuelve un texto (vacío si todo quedó limpio) para sumar al error.
 */
async function rollbackNewOwner(
  db: ServiceClient,
  storeId: string,
  ownerId: string,
  email: string,
): Promise<string> {
  try {
    const { error } = await db.from("stores").delete().eq("id", storeId).eq("owner_id", ownerId);
    if (error) console.error("[createStore] Rollback del local:", error.message);
  } catch (err: unknown) {
    console.error("[createStore] Rollback del local:", errorMessage(err));
  }

  try {
    const { error } = await db.auth.admin.deleteUser(ownerId);
    if (!error) return "";
    console.error("[createStore] Rollback del usuario:", error.message);
  } catch (err: unknown) {
    console.error("[createStore] Rollback del usuario:", errorMessage(err));
  }
  return ` Además, no se pudo borrar el usuario ${email}: eliminalo a mano en Supabase Auth antes de reintentar.`;
}

/** Crea el usuario dueño, su local y (opcional) una carta de ejemplo. */
export async function createStore(
  payload: CreateStorePayload,
): Promise<ActionResult<{ storeId: string; credentials: StoreCredentials; warning?: string }>> {
  return superadminAction(async (db) => {
    const input = parseCreateStore(payload);
    if (await isSlugTaken(db, input.slug)) throw new Error(SLUG_TAKEN);

    const { data: created, error: userError } = await db.auth.admin.createUser({
      email: input.ownerEmail,
      password: input.password,
      email_confirm: true,
    });
    if (userError || !created.user) {
      if (userError?.code === "email_exists" || userError?.code === "user_already_exists") {
        throw new Error("Ya existe una cuenta con ese email.");
      }
      if (userError?.code === "weak_password") {
        throw new Error("La contraseña es demasiado débil. Generá otra.");
      }
      throw new Error(
        `No se pudo crear el usuario (${userError?.message ?? "respuesta vacía"}). Antes de reintentar, revisá en Supabase Auth que no haya quedado creado.`,
      );
    }
    const ownerId = created.user.id;
    const storeId = crypto.randomUUID();

    try {
      const { error: storeError } = await db.from("stores").insert({
        id: storeId,
        owner_id: ownerId,
        name: input.name,
        slug: input.slug,
        phone_whatsapp: input.phoneWhatsapp,
        plan: input.plan,
        paid_until: input.paidUntil,
        is_open: true,
        is_active: true,
      });
      if (storeError) {
        const slugConflict =
          storeError.code === "23505" &&
          `${storeError.message} ${storeError.details ?? ""}`.includes("slug");
        throw new Error(slugConflict ? SLUG_TAKEN : `Error al crear el local: ${storeError.message}`);
      }
    } catch (err: unknown) {
      const leftover = await rollbackNewOwner(db, storeId, ownerId, input.ownerEmail);
      throw new Error(errorMessage(err) + leftover);
    }

    // Desde acá el local existe: nada de lo que sigue lo deshace
    const warning = input.withTemplate ? await insertTemplate(db, storeId) : undefined;
    revalidateStore(input.slug);

    return {
      storeId,
      credentials: {
        storeName: input.name,
        slug: input.slug,
        email: input.ownerEmail,
        password: input.password,
        phoneWhatsapp: input.phoneWhatsapp,
      },
      ...(warning ? { warning } : {}),
    };
  });
}

/** Formato inválido, reservado u ocupado → `available: false` con el motivo. */
export async function checkSlugAvailability(
  slug: string,
): Promise<ActionResult<{ available: boolean; reason?: string }>> {
  return superadminAction(async (db): Promise<{ available: boolean; reason?: string }> => {
    const clean = typeof slug === "string" ? slug.trim() : "";
    const error = slugError(clean);
    if (error) return { available: false, reason: error };
    if (await isSlugTaken(db, clean)) return { available: false, reason: SLUG_TAKEN };
    return { available: true };
  });
}

// ─── Suscripción ──────────────────────────────────────────────────────────────

/** Update de `stores` que exige una fila afectada. */
async function updateStoreRow(
  db: ServiceClient,
  storeId: string,
  values: { is_active?: boolean; plan?: StorePlan; paid_until?: string | null },
) {
  const { data, error } = await db
    .from("stores")
    .update(values)
    .eq("id", storeId)
    .select("slug, is_active, paid_until")
    .maybeSingle();
  if (error) throw new Error(`Error al actualizar el local: ${error.message}`);
  if (!data) throw new Error("El local no existe.");
  revalidateStore(data.slug);
  return data;
}

/** Suspende o reactiva un local. No toca el vencimiento. Al suspender corta el débito automático. */
export async function setStoreActive(
  storeId: string,
  isActive: boolean,
): Promise<ActionResult<{ is_active: boolean; warning?: string }>> {
  return superadminAction(async (db) => {
    const id = parseStoreId(storeId);
    if (typeof isActive !== "boolean") throw new Error("Datos inválidos.");
    const row = await updateStoreRow(db, id, { is_active: isActive });
    if (!row.is_active) {
      // Con el servicio cortado no se le puede seguir cobrando. El local ya quedó suspendido.
      try {
        await cancelStoreBilling(db, id);
      } catch (err: unknown) {
        console.error("[setStoreActive] Baja del débito:", errorMessage(err));
        return {
          is_active: row.is_active,
          warning:
            "El local quedó suspendido, pero no se pudo cancelar su débito automático: cancelalo desde tu cuenta de Mercado Pago.",
        };
      }
    }
    return { is_active: row.is_active };
  });
}

/** Suma 30 días desde max(ahora, vencimiento) y reactiva el local. */
export async function renewStore(
  storeId: string,
): Promise<ActionResult<{ is_active: boolean; paid_until: string | null }>> {
  return superadminAction(async (db) => {
    const id = parseStoreId(storeId);
    const { data: store, error } = await db
      .from("stores")
      .select("paid_until")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(`Error al consultar el local: ${error.message}`);
    if (!store) throw new Error("El local no existe.");

    const row = await updateStoreRow(db, id, {
      paid_until: nextPaidUntil(store.paid_until),
      is_active: true,
    });
    return { is_active: row.is_active, paid_until: row.paid_until };
  });
}

/** Cambia plan y vencimiento (null = sin vencimiento). No toca `is_active`. */
export async function updateStoreSubscription(
  storeId: string,
  payload: { plan: StorePlan; paidUntil: string | null },
): Promise<ActionResult<{ plan: StorePlan; paid_until: string | null }>> {
  return superadminAction(async (db) => {
    const id = parseStoreId(storeId);
    const input = parseRecord(payload);
    const plan = parsePlan(input.plan);
    const row = await updateStoreRow(db, id, { plan, paid_until: parsePaidUntil(input.paidUntil) });
    return { plan, paid_until: row.paid_until };
  });
}

// ─── Acceso del dueño ─────────────────────────────────────────────────────────

/** Genera una contraseña nueva para el dueño del local. El usuario sale siempre de la DB. */
export async function resetOwnerPassword(
  storeId: string,
): Promise<ActionResult<{ credentials: StoreCredentials }>> {
  return superadminAction(async (db) => {
    const id = parseStoreId(storeId);
    const { data: store, error } = await db
      .from("stores")
      .select("name, slug, phone_whatsapp, owner_id")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(`Error al consultar el local: ${error.message}`);
    if (!store) throw new Error("El local no existe.");

    const { data: owner, error: ownerError } = await db.auth.admin.getUserById(store.owner_id);
    if (ownerError || !owner.user?.email) {
      throw new Error("No se encontró la cuenta del dueño de este local.");
    }
    if (isSuperadminEmail(owner.user.email)) {
      throw new Error("El dueño de este local es el superadmin: su contraseña no se resetea desde acá.");
    }

    const password = generatePassword();
    const { error: updateError } = await db.auth.admin.updateUserById(store.owner_id, { password });
    if (updateError) throw new Error(`No se pudo resetear la contraseña: ${updateError.message}`);

    return {
      credentials: {
        storeName: store.name,
        slug: store.slug,
        email: owner.user.email,
        password,
        phoneWhatsapp: store.phone_whatsapp,
      },
    };
  });
}
