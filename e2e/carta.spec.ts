import { expect, test } from "@playwright/test";
import {
  captureWhatsApp,
  createGroup,
  createProduct,
  db,
  fillCheckout,
  ordersByCustomer,
  readState,
} from "./support";

const { a } = readState();

test("grupos vacíos: el opcional se oculta y el obligatorio deja el producto agotado", async ({ page }) => {
  const optional = await createProduct(a, "Con opcional vacío");
  await createGroup(a, optional, { name: "Grupo invisible" });
  const required = await createProduct(a, "Con obligatorio vacío");
  await createGroup(a, required, { name: "Tamaño vacío", required: true });

  await page.goto(`/${a.slug}`);
  await expect(page.locator("article", { hasText: "Con obligatorio vacío" })).toContainText("Agotado por hoy");
  await page.locator("article", { hasText: "Con opcional vacío" }).getByRole("heading").click();
  await expect(page.getByRole("dialog")).toContainText("¿Alguna aclaración?");
  await expect(page.getByText("Grupo invisible")).toHaveCount(0);
});

test("pedido con opción: total, ítems, WhatsApp y carrito vacío", async ({ page }) => {
  const product = await createProduct(a, "Pizza E2E", 9990);
  await createGroup(a, product, { name: "Extra", max: null, items: [["Queso E2E", 432]] });
  const whatsapp = await captureWhatsApp(page);

  await page.goto(`/${a.slug}`);
  await page.getByRole("button", { name: "Elegir opciones de Pizza E2E", exact: true }).click();
  await page.getByText("Queso E2E").click();
  await page.getByRole("button", { name: /^Agregar \$/ }).click();
  await fillCheckout(page, "Pedido completo");
  await page.getByRole("button", { name: /Pedir por WhatsApp/ }).click();
  await expect(page.getByText("¡Pedido registrado!")).toBeVisible();

  const [order] = await ordersByCustomer(a, "Pedido completo");
  expect(Number(order.total)).toBe(10422);
  expect(order.order_items).toHaveLength(1);
  expect(JSON.stringify(order.order_items[0].selected_options)).toContain("Queso E2E");
  expect(await whatsapp()).toContain("10.422");

  await page.reload();
  await expect(page.getByRole("button", { name: /Ver la cuenta/ })).toHaveCount(0);
});

test("reintentar tras perder la respuesta no duplica el pedido", async ({ page }) => {
  await createProduct(a, "Empanada E2E");
  await captureWhatsApp(page);
  let lost = false;
  await page.route("**/api/orders", async (route) => {
    if (lost) return route.continue();
    lost = true;
    await route.fetch(); // el servidor lo registra…
    await route.abort(); // …pero el cliente nunca se entera
  });

  await page.goto(`/${a.slug}`);
  await page.getByRole("button", { name: "Agregar Empanada E2E", exact: true }).click();
  await fillCheckout(page, "Reintento");
  await page.getByRole("button", { name: /Pedir por WhatsApp/ }).click();
  await expect(page.getByText(/No hay conexión con el servidor/)).toBeVisible();
  await page.getByRole("button", { name: /Pedir por WhatsApp/ }).click();
  await expect(page.getByText("¡Pedido registrado!")).toBeVisible();

  expect(await ordersByCustomer(a, "Reintento")).toHaveLength(1);
});

test("si el precio cambia, el cliente confirma el total nuevo", async ({ page }) => {
  const product = await createProduct(a, "Milanesa E2E", 1000);
  const whatsapp = await captureWhatsApp(page);
  await page.goto(`/${a.slug}`);
  await page.getByRole("button", { name: "Agregar Milanesa E2E", exact: true }).click();
  await fillCheckout(page, "Precio nuevo");

  await db.from("products").update({ base_price: 1200 }).eq("id", product).eq("store_id", a.storeId);
  await page.getByRole("button", { name: /Pedir por WhatsApp/ }).click();
  await expect(page.getByText(/Los precios cambiaron/)).toBeVisible();
  expect(await ordersByCustomer(a, "Precio nuevo")).toHaveLength(0);

  const submit = page.getByRole("button", { name: /Pedir por WhatsApp/ });
  await expect(submit).toContainText("1.200");
  await submit.click();
  await expect(page.getByText("¡Pedido registrado!")).toBeVisible();
  const message = await whatsapp();
  expect(message).toContain("1.200");
  expect(message).not.toContain("1.000");
});

test("el carrito guardado quita lo que ya no está", async ({ page }) => {
  const product = await createProduct(a, "Flan E2E");
  await page.goto(`/${a.slug}`);
  await page.getByRole("button", { name: "Agregar Flan E2E", exact: true }).click();
  await expect(page.getByRole("button", { name: /Ver la cuenta/ })).toBeVisible();

  await db.from("products").update({ is_available: false }).eq("id", product).eq("store_id", a.storeId);
  await page.reload();
  await expect(page.getByText(/Ya no está disponible: Flan E2E/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Ver la cuenta/ })).toHaveCount(0);
});

test("el modal abre limpio y lo opcional se puede desmarcar", async ({ page }) => {
  const product = await createProduct(a, "Burger E2E");
  await createGroup(a, product, { name: "Salsa", max: 1, items: [["Barbacoa E2E", 100]] });
  await page.goto(`/${a.slug}`);

  const open = page.getByRole("button", { name: "Elegir opciones de Burger E2E", exact: true });
  await open.click();
  const option = page.getByLabel(/Barbacoa E2E/);
  await page.getByText("Barbacoa E2E").click();
  await expect(option).toBeChecked();
  await page.getByText("Barbacoa E2E").click();
  await expect(option).not.toBeChecked();

  await page.getByRole("button", { name: "Sumar uno" }).click();
  await page.locator("#product-notes").fill("sin cebolla");
  await page.getByRole("button", { name: /^Agregar \$/ }).click();
  await open.click();
  await expect(page.locator("#product-notes")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Restar uno" })).toBeDisabled();
});
