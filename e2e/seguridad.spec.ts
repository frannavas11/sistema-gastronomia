import { expect, test } from "@playwright/test";
import {
  createOrder,
  createProduct,
  db,
  ordersByCustomer,
  ownerClient,
  publicClient,
  readState,
} from "./support";

const { a, b } = readState();

test("anónimo: no lee pedidos ni escribe nada", async () => {
  const product = await createProduct(b, "Privado E2E");
  await createOrder(b, product, { name: "Privado" });
  const anon = publicClient();

  expect((await anon.from("orders").select("id").eq("store_id", b.storeId)).data ?? []).toEqual([]);
  expect((await anon.from("order_items").select("id").eq("product_id", product)).data ?? []).toEqual([]);
  expect((await anon.from("products").update({ base_price: 1 }).eq("id", product)).error).not.toBeNull();
  expect((await anon.from("stores").update({ plan: "pro" }).eq("id", b.storeId)).error).not.toBeNull();
  expect((await anon.rpc("create_order", { p_order: {}, p_items: [] })).error).not.toBeNull();
});

test("dueño: no ve ni toca otro local, y no escribe directo en el suyo", async () => {
  const product = await createProduct(b, "De B E2E");
  await createOrder(b, product, { name: "De B" });
  const mine = await createProduct(a, "De A E2E");
  const order = await createOrder(a, mine, { name: "De A" });
  const owner = await ownerClient(a);

  expect((await owner.from("orders").select("id").eq("store_id", b.storeId)).data).toEqual([]);
  expect((await owner.from("orders").select("id").eq("id", order)).data).toHaveLength(1);

  // Ni siquiera en lo propio: todo pasa por el servidor
  expect((await owner.from("stores").update({ plan: "pro" }).eq("id", a.storeId)).error).not.toBeNull();
  expect((await owner.from("orders").update({ total: 1 }).eq("id", order)).error).not.toBeNull();
  expect((await owner.from("products").delete().eq("id", product)).error).not.toBeNull();
  const group = { store_id: a.storeId, product_id: product, name: "Cruce" };
  expect((await owner.from("product_option_groups").insert(group)).error).not.toBeNull();
  // M17: tampoco con service_role
  expect((await db.from("product_option_groups").insert(group)).error?.code).toBe("23503");
});

test("C2: un dueño no puede escribir ni borrar imágenes", async () => {
  const owner = await ownerClient(a);
  // El truco original: usar el id del local como nombre
  await db.from("stores").update({ name: a.storeId }).eq("id", a.storeId);
  try {
    const file = new Blob(["x"], { type: "image/png" });
    const target = `${b.storeId}/ataque.png`;
    expect((await owner.storage.from("store-assets").upload(target, file)).error).not.toBeNull();
    await db.storage.from("store-assets").upload(`${b.storeId}/propia.png`, file);
    await owner.storage.from("store-assets").remove([`${b.storeId}/propia.png`]);
    const { data } = await db.storage.from("store-assets").list(b.storeId);
    expect(data?.map((f) => f.name)).toEqual(["propia.png"]);
  } finally {
    await db.from("stores").update({ name: "E2E A" }).eq("id", a.storeId);
  }
});

test("la API recalcula y valida", async ({ request }) => {
  const product = await createProduct(a, "Api E2E", 1000);
  const foreign = await createProduct(b, "Api ajena E2E", 1);
  const base = {
    store_id: a.storeId,
    customer_name: "Pedido API",
    customer_phone: "1112345678",
    delivery_type: "take_away",
    payment_method: "cash",
  };
  // IP propia por test para no chocar con el límite de frecuencia
  const post = (data: object) =>
    request.post("/api/orders", { data: { ...base, ...data }, headers: { "x-forwarded-for": "203.0.113.50" } });

  expect((await post({ items: [{ product_id: foreign, quantity: 1 }] })).status()).toBe(400);
  expect((await post({ items: [{ product_id: "no-es-uuid", quantity: 1 }] })).status()).toBe(400);
  expect((await post({ items: [{ product_id: product, quantity: 1 }], expected_total: 1 })).status()).toBe(409);
  expect(await ordersByCustomer(a, "Pedido API")).toHaveLength(0);

  const ok = await post({ items: [{ product_id: product, quantity: 2, unit_price: 1 }], total: 1 });
  expect((await ok.json()).total).toBe(2000);
});

test("local suspendido: sin carta ni pedidos", async ({ page, request }) => {
  const product = await createProduct(b, "Suspendido E2E");
  await db.from("stores").update({ is_active: false }).eq("id", b.storeId);
  try {
    await page.goto(`/${b.slug}`);
    await expect(page.getByText("Carta temporalmente no disponible")).toBeVisible();
    const res = await request.post("/api/orders", {
      headers: { "x-forwarded-for": "203.0.113.51" },
      data: {
        store_id: b.storeId,
        customer_name: "Suspendido",
        customer_phone: "1112345678",
        delivery_type: "take_away",
        payment_method: "cash",
        items: [{ product_id: product, quantity: 1 }],
      },
    });
    expect(res.status()).toBe(403);
  } finally {
    await db.from("stores").update({ is_active: true }).eq("id", b.storeId);
  }
});
