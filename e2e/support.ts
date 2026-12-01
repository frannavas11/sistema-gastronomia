import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";
import type { Database } from "../src/types/supabase";

/**
 * Los tests corren contra la base real. Aislamiento: sólo se crean y borran los dos locales
 * y usuarios cuyos ids quedan anotados en e2e/.state.json, con slug `e2e-…`.
 */
const STATE_FILE = path.join(__dirname, ".state.json");
const SLUG_PREFIX = "e2e-";
const BUCKET = "store-assets";

export interface TestStore {
  storeId: string;
  ownerId: string;
  slug: string;
  email: string;
  password: string;
  categoryId: string;
}
export interface TestState {
  a: TestStore;
  b: TestStore;
}

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Falta ${name} en .env.local`);
  return value;
}

const auth = { autoRefreshToken: false, persistSession: false };

export const db = createClient<Database>(
  env("NEXT_PUBLIC_SUPABASE_URL"),
  env("SUPABASE_SERVICE_ROLE_KEY"),
  { auth },
);

/** Cliente con la clave pública, como el que tendría cualquiera desde el navegador. */
export function publicClient() {
  return createClient<Database>(
    env("NEXT_PUBLIC_SUPABASE_URL"),
    env("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    { auth },
  );
}

/** Cliente con la sesión del dueño de un local de prueba. */
export async function ownerClient(store: TestStore) {
  const client = publicClient();
  const { error } = await client.auth.signInWithPassword({
    email: store.email,
    password: store.password,
  });
  if (error) throw error;
  return client;
}

// ─── Ciclo de vida de los locales de prueba ─────────────────────────────────

type PartialState = Partial<Record<keyof TestState, Partial<TestStore>>>;

function readPartial(): PartialState {
  return existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : {};
}

export function readState(): TestState {
  return readPartial() as TestState;
}

export async function setupStores() {
  await cleanupStores(); // restos de una corrida interrumpida
  const state: PartialState = {};
  // Se anota cada id apenas existe: si algo falla a mitad, la limpieza sabe qué borrar
  const save = () => writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));

  for (const key of ["a", "b"] as const) {
    const run = crypto.randomUUID().slice(0, 8);
    const store: Partial<TestStore> = (state[key] = {
      slug: `${SLUG_PREFIX}${key}-${run}`,
      email: `e2e-${key}-${run}@example.com`,
      password: `E2e!${crypto.randomUUID()}`,
    });

    const { data: created, error: userError } = await db.auth.admin.createUser({
      email: store.email,
      password: store.password,
      email_confirm: true,
    });
    if (userError) throw userError;
    store.ownerId = created.user.id;
    save();

    store.storeId = crypto.randomUUID();
    save();
    const { error: storeError } = await db.from("stores").insert({
      id: store.storeId,
      owner_id: store.ownerId,
      name: `E2E ${key.toUpperCase()}`,
      slug: store.slug!,
      phone_whatsapp: "5491100000000",
      delivery_cost: 500,
      min_order_amount: 0,
      plan: "trial",
    });
    if (storeError) throw storeError;

    const { data: category, error } = await db
      .from("categories")
      .insert({ store_id: store.storeId, name: "Platos" })
      .select("id")
      .single();
    if (error) throw error;
    store.categoryId = category.id;
    save();
  }
}

export async function cleanupStores() {
  for (const store of Object.values(readPartial())) {
    if (!store) continue;
    if (store.storeId) {
      const { data } = await db.from("stores").select("slug").eq("id", store.storeId).maybeSingle();
      // Freno: jamás borrar un local que no sea de prueba
      if (data && !data.slug.startsWith(SLUG_PREFIX)) {
        throw new Error(`Limpieza abortada: ${store.storeId} no es un local e2e.`);
      }
      const { data: files } = await db.storage.from(BUCKET).list(store.storeId);
      if (files?.length) {
        await db.storage.from(BUCKET).remove(files.map((f) => `${store.storeId}/${f.name}`));
      }
      // Los pedidos caen en cascada; los productos van antes que sus categorías (RESTRICT)
      for (const table of ["products", "categories"] as const) {
        const { error } = await db.from(table).delete().eq("store_id", store.storeId);
        if (error) throw error;
      }
      const { error } = await db.from("stores").delete().eq("id", store.storeId).like("slug", `${SLUG_PREFIX}%`);
      if (error) throw error;
    }
    if (store.ownerId) {
      const { error } = await db.auth.admin.deleteUser(store.ownerId);
      if (error && error.status !== 404) throw error;
    }
  }
  rmSync(STATE_FILE, { force: true });
}

// ─── Datos ──────────────────────────────────────────────────────────────────

export async function createProduct(store: TestStore, name: string, price = 1000) {
  const { data, error } = await db
    .from("products")
    .insert({ store_id: store.storeId, category_id: store.categoryId, name, base_price: price })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

export async function createGroup(
  store: TestStore,
  productId: string,
  group: { name: string; required?: boolean; max?: number | null; items?: Array<[string, number]> },
) {
  const { data, error } = await db
    .from("product_option_groups")
    .insert({
      store_id: store.storeId,
      product_id: productId,
      name: group.name,
      is_required: group.required ?? false,
      max_selectable: group.max === undefined ? 1 : group.max,
    })
    .select("id")
    .single();
  if (error) throw error;
  if (group.items?.length) {
    const { error: itemsError } = await db
      .from("product_option_items")
      .insert(group.items.map(([name, price]) => ({ group_id: data.id, name, price })));
    if (itemsError) throw itemsError;
  }
  return data.id;
}

export async function createOrder(
  store: TestStore,
  productId: string,
  { name = "Cliente E2E", total = 1000, table }: { name?: string; total?: number; table?: string } = {},
) {
  const { data, error } = await db.rpc("create_order", {
    p_order: {
      store_id: store.storeId,
      origin: table ? "counter" : "web",
      customer_name: name,
      customer_phone: "1100000000",
      delivery_type: table ? "dine_in" : "take_away",
      table_number: table ?? null,
      payment_method: "cash",
      subtotal: total,
      total,
    },
    p_items: [
      {
        product_id: productId,
        product_name: "Ítem E2E",
        quantity: 1,
        unit_price: total,
        subtotal: total,
        selected_options: { options: [], notes: "" },
      },
    ],
  });
  if (error) throw error;
  return data;
}

export async function ordersByCustomer(store: TestStore, name: string) {
  const { data, error } = await db
    .from("orders")
    .select("id, subtotal, total, order_items (product_name, unit_price, quantity, selected_options)")
    .eq("store_id", store.storeId)
    .eq("customer_name", name);
  if (error) throw error;
  return data;
}

// ─── Pantallas ──────────────────────────────────────────────────────────────

/** Sin WhatsApp real: se registra la URL que se iba a abrir. */
export async function captureWhatsApp(page: Page) {
  await page.addInitScript(() => {
    const opened: string[] = [];
    (window as unknown as { __opened: string[] }).__opened = opened;
    window.open = (url) => {
      opened.push(String(url));
      return null;
    };
  });
  return async () => {
    const urls = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
    return decodeURIComponent((urls.at(-1) ?? "").replace(/\+/g, " "));
  };
}

export async function login(page: Page, store: TestStore) {
  await page.goto("/admin/login");
  await page.locator("#email").fill(store.email);
  await page.locator("#password").fill(store.password);
  await page.getByRole("button", { name: "Ingresar al Panel" }).click();
  // Holgado: el primer ingreso después de arrancar el servidor puede tardar
  await expect(page).toHaveURL(/\/admin$/, { timeout: 30_000 });
}

export async function fillCheckout(page: Page, name: string) {
  await page.getByRole("button", { name: /Ver la cuenta/ }).click();
  await page.getByRole("button", { name: /^Retiro/ }).click();
  await page.getByLabel("Nombre y apellido").fill(name);
  await page.getByLabel("WhatsApp / teléfono").fill("1112345678");
}
