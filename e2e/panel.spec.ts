import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { createOrder, createProduct, db, login, ordersByCustomer, readState } from "./support";

const { a, b } = readState();

test.beforeEach(async ({ page }) => {
  await login(page, a);
});

const row = (page: Page, name: string) => page.locator("tr", { hasText: name });

async function price(id: string) {
  const { data } = await db.from("products").select("base_price, image_url").eq("id", id).single();
  return data!;
}

test("precios: cualquier entero, y el editor rápido se actualiza", async ({ page }) => {
  const id = await createProduct(a, "Precio E2E", 1000);
  await page.goto("/admin/menu");
  await row(page, "Precio E2E").getByTitle("Editar plato y foto").click();
  await page.getByPlaceholder("Ej. 9500").fill("9990");
  await page.getByRole("button", { name: "Guardar Cambios" }).click();
  await expect(row(page, "Precio E2E")).toContainText("9.990");
  expect(Number((await price(id)).base_price)).toBe(9990);

  await row(page, "Precio E2E").getByTitle("Hacé clic para editar el precio").click();
  await page.getByLabel("Precio en pesos").fill("432");
  await page.getByRole("button", { name: "Confirmar precio" }).click();
  await expect(row(page, "Precio E2E")).toContainText("432");
  expect(Number((await price(id)).base_price)).toBe(432);
});

test("opciones: al crear un grupo se puede cargar una opción a $432", async ({ page }) => {
  const id = await createProduct(a, "Opciones E2E");
  await page.goto("/admin/menu");
  await row(page, "Opciones E2E").getByRole("button", { name: "Opciones" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Crear primer grupo" }).click();
  await dialog.getByPlaceholder(/Ej. Tamaño/).fill("Adicionales E2E");
  await dialog.getByRole("button", { name: "Crear Grupo" }).click();
  await expect(dialog).toContainText("No se muestra en la carta hasta que tenga");
  await dialog.getByLabel("Nombre de la opción").fill("Morrón E2E");
  await dialog.getByLabel("Precio extra en pesos").fill("432");
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await expect(dialog).toContainText("Morrón E2E");

  const { data } = await db
    .from("product_option_groups")
    .select("product_option_items (name, price)")
    .eq("product_id", id)
    .eq("store_id", a.storeId)
    .single();
  expect(Number(data!.product_option_items[0].price)).toBe(432);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("borrar un producto conserva el historial del pedido", async ({ page }) => {
  const id = await createProduct(a, "Borrable E2E");
  await createOrder(a, id, { name: "Historial" });
  page.on("dialog", (d) => d.accept());
  await page.goto("/admin/menu");
  await row(page, "Borrable E2E").getByTitle("Editar plato y foto").click();
  await page.getByRole("button", { name: "Eliminar producto" }).click();
  await expect(row(page, "Borrable E2E")).toHaveCount(0);

  const [order] = await ordersByCustomer(a, "Historial");
  expect(order.order_items).toHaveLength(1);
});

test("C1: no se puede borrar ni tocar el producto de otro local", async ({ page }) => {
  const mine = await createProduct(a, "Señuelo E2E");
  const theirs = await createProduct(b, "Ajeno E2E");
  await createOrder(b, theirs, { name: "Pedido ajeno" });
  page.on("dialog", (d) => d.accept());

  // Server Action falsificada: se cambia el id por el del otro local
  let forged = false;
  await page.route("**/admin/menu", async (route) => {
    const body = route.request().postData();
    if (route.request().headers()["next-action"] && body?.includes(mine)) {
      forged = true;
      return route.continue({ postData: body.replaceAll(mine, theirs) });
    }
    return route.continue();
  });
  await page.goto("/admin/menu");
  await row(page, "Señuelo E2E").getByTitle("Editar plato y foto").click();
  await page.getByRole("button", { name: "Eliminar producto" }).click();
  await expect(page.getByText("Producto no encontrado.")).toBeVisible();
  expect(forged).toBe(true);

  const { data } = await db.from("order_items").select("id").eq("product_id", theirs);
  expect(data).toHaveLength(1);
});

test("foto grande: se comprime, se sube y se guarda", async ({ page }) => {
  const id = await createProduct(a, "Foto E2E");
  await page.goto("/admin/menu");
  await row(page, "Foto E2E").getByTitle("Editar plato y foto").click();
  const png = noisePng(1500, 1200);
  expect(png.length).toBeGreaterThan(4 * 1024 * 1024);
  await page.locator('input[type="file"]').setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: png });
  await expect(page.getByAltText("Vista previa")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Guardar Cambios" }).click();
  await expect.poll(async () => (await price(id)).image_url).toContain(`/store-assets/${a.storeId}/`);
});

test("URL de imagen: se puede escribir a mano", async ({ page }) => {
  await createProduct(a, "Url E2E");
  await page.goto("/admin/menu");
  await row(page, "Url E2E").getByTitle("Editar plato y foto").click();
  await page.getByRole("button", { name: "Pegar URL" }).click();
  const input = page.getByLabel("URL de la imagen");
  await input.pressSequentially("http");
  await expect(input).toHaveValue("http");
  await page.getByRole("button", { name: "Usar", exact: true }).click();
  await expect(page.getByText(/Sólo se aceptan enlaces https/)).toBeVisible();
});

test("pedido en vivo: aparece sin recargar", async ({ page }) => {
  const id = await createProduct(a, "Vivo E2E");
  const subscribed = page.waitForEvent("websocket").then((ws) =>
    ws.waitForEvent("framereceived", (f) => String(f.payload).includes("Subscribed to PostgreSQL")),
  );
  await page.goto("/admin/orders");
  await subscribed;
  const orderId = await createOrder(a, id, { name: "Cliente en vivo" });
  await expect(page.getByText("Cliente en vivo")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(`#${orderId}`).first()).toBeVisible();
});

test("tras un corte, Pedidos se pone al día", async ({ page }) => {
  const id = await createProduct(a, "Corte E2E");
  // Realtime nunca conecta: sólo la resincronización puede traer el pedido
  await page.routeWebSocket(/realtime/, () => {});
  await page.goto("/admin/orders");
  await expect(page.getByRole("heading", { name: "Pedidos" })).toBeVisible();
  await createOrder(a, id, { name: "Cliente del corte" });
  await page.waitForTimeout(2000);
  await expect(page.getByText("Cliente del corte")).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText("Cliente del corte")).toBeVisible();
});

test("mesa: si cambió, no cobra; con el total nuevo, sí", async ({ page }) => {
  const id = await createProduct(a, "Mesa E2E");
  const first = await createOrder(a, id, { name: "Mesa 1", total: 1000, table: "E2E7" });
  await page.routeWebSocket(/realtime/, () => {}); // pantalla desactualizada
  await page.goto("/admin/orders");
  await page.getByRole("tab", { name: /Mesas abiertas/ }).click();
  await page.getByRole("article", { name: "Mesa E2E7" }).getByRole("button", { name: /Cobrar/ }).click();
  const second = await createOrder(a, id, { name: "Mesa 2", total: 400, table: "E2E7" });

  const paid = async () => {
    const { data } = await db.from("orders").select("id, paid_at").in("id", [first, second]);
    return data!.filter((o) => o.paid_at).length;
  };
  const confirm = page.getByRole("button", { name: /Confirmar cobro/ });
  await confirm.click();
  await expect(page.getByText(/La mesa cambió/)).toBeVisible();
  expect(await paid()).toBe(0);
  await expect(confirm).toContainText("1.400");
  await confirm.click();
  await expect(page.getByText("Mesa E2E7 cobrada")).toBeVisible();
  expect(await paid()).toBe(2);
});

test("mostrador: alta de un pedido", async ({ page }) => {
  await createProduct(a, "Mostrador E2E", 2500);
  await page.goto("/admin/orders");
  await page.getByRole("button", { name: /Nuevo pedido/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Mostrador E2E/ }).click();
  await dialog.getByRole("button", { name: "Retiro" }).click();
  await dialog.getByPlaceholder("Cliente Mostrador").fill("Venta mostrador");
  await dialog.getByRole("button", { name: /Confirmar pedido/ }).filter({ visible: true }).click();
  await expect(page.getByText("Venta mostrador")).toBeVisible();
  const [order] = await ordersByCustomer(a, "Venta mostrador");
  expect(Number(order.total)).toBe(2500);
  expect(order.order_items).toHaveLength(1);
});

test("imprimir Finanzas no sale en blanco", async ({ page }) => {
  await page.goto("/admin/finances");
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("heading", { name: "Finanzas" })).toBeVisible();
});

for (const path of ["/admin", "/admin/menu", "/admin/orders", "/admin/finances", "/admin/settings"]) {
  test(`carga sin errores: ${path}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(page.getByText("No pudimos cargar tus datos")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("un dueño no entra a /superadmin", async ({ page }) => {
  await page.goto("/superadmin");
  await expect(page).not.toHaveURL(/superadmin/);
});

/** PNG de ruido: casi no se comprime, así que pesa como una foto grande. */
function noisePng(width: number, height: number): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const start = y * (width * 3 + 1);
    crypto.getRandomValues(raw.subarray(start + 1, start + 1 + width * 3));
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 1 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
