# Reglas y Arquitectura del Proyecto

## Principios de Producto y Alcance
1. **Cero fricción en el local:** El personal atiende por WhatsApp. No obligar a usar un panel para cambiar estados de cocina o envío.
2. **Honestidad operativa:** No inventar barras de tiempo simuladas para el cliente.
3. **Persistencia obligatoria:** Todo pedido se guarda primero en Supabase y luego se abre `wa.me`.
4. **Fase 2 — Operación de mostrador (opcional para el local):**
   - Carga manual de pedidos de mostrador/teléfono (`origin = 'counter' | 'phone'`) desde `/admin/orders`, con precios recalculados en el servidor.
   - Estados de pedido (`pending` → `preparing` → `ready` → `delivered`), aviso al cliente por `wa.me` e impresión de comanda 80mm. Usarlos es opcional: WhatsApp sigue siendo el canal principal.
   - Pedidos web en vivo vía Supabase Realtime (con RLS del dueño).
   - Horarios automáticos (opcional, `stores.hours_mode`): en `manual` manda `is_open`; en `auto` el local abre según `opening_hours` (hora de Argentina) salvo pausa vigente (`closed_until`, "cerrar hasta el próximo turno"). La regla vive únicamente en `src/lib/openingHours.ts` (`getOpenState`) y se aplica en la carta, en `/api/orders`, en el panel y en `/superadmin`. Los pedidos de mostrador no dependen del horario.
   - Zonas de envío (opcional, tabla `delivery_zones`): sin zonas se cobra `stores.delivery_cost`; con zonas, el pedido a domicilio exige una zona del local y el costo sale de ella (`resolveDeliveryFee` en `src/lib/orders/pricing.ts`, usado por `/api/orders` y por los pedidos de mostrador). `orders.delivery_zone` guarda una copia del nombre.
5. **Fase 3 — Plataforma:**
   - Suscripción por local (`stores.is_active`, `paid_until`, `plan`). Suspendido o vencido hace más de 5 días (`GRACE_DAYS`): carta y pedidos web bloqueados; `/admin` sigue operativo. La regla vive únicamente en `src/lib/subscription.ts`.
   - Débito automático (opcional, `src/lib/billing/`, `/admin/suscripcion`): el dueño autoriza una `preapproval` de Mercado Pago. La autorización se guarda en `store_subscriptions` antes de llamar a Mercado Pago. El webhook `/api/webhooks/mercadopago` valida la firma, consulta el dato en Mercado Pago y acredita con `apply_subscription_payment` (idempotente por id de cobro, extiende `paid_until` un mes). Sin `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` y un precio, queda apagado y la renovación es manual.
   - `/superadmin`: alta de locales, suspensión/renovación y reseteo de contraseñas. Todo pasa por `requireSuperadmin()`.
   - Finanzas (`src/lib/finances.ts`): venta = pedido no cancelado y, si es de mesa, cobrado. Mesas por `paid_at`, el resto por `created_at`.
   - Reportes (`/admin/finances/reportes`, `src/lib/reports.ts`): pedidos por hora y por día de la semana, comparación con el tramo anterior equivalente, ranking de productos y zonas. Sólo lectura, sobre `fetchSales` (mismo criterio de venta).
   - Cierre de caja (opcional, `/admin/finances/caja`, tablas `cash_sessions` y `cash_movements`): una sola caja abierta por local. Los totales salen de `cash_session_summary` (mismo criterio de venta que `finances.ts`, sólo efectivo: si cambia uno, cambiar el otro) y `close_cash_session` los congela al cerrar. Movimientos sólo vía `add_cash_movement`; no se editan ni se borran.
6. **Fuera de alcance:**
   - Comandera fiscal / integración con impresoras por driver.
   - Dominios personalizados por local (se usa ruta `/[storeSlug]`).
   - Integración transaccional con pasarelas de pago (en los pedidos, Mercado Pago es solo una etiqueta indicativa para transferencia).
   - Simuladores ficticios de progreso de cocina.

## Reglas de Seguridad Críticas
- **Recálculo de totales:** Los subtotales y totales se recalculan SIEMPRE en el servidor con los precios vigentes en la DB. Jamás confiar en montos enviados desde el frontend.
- **Inserción de pedidos:** Los inserts en `orders` y `order_items` los ejecuta únicamente el servidor mediante un Route Handler con `service_role`. El cliente web anónimo nunca escribe directo en esas tablas.
- **Tabla `stores`:** se escribe únicamente con `service_role` (INSERT/UPDATE/DELETE revocados a `anon` y `authenticated`), para que un dueño no pueda reactivar su propia suscripción.
- **Políticas RLS:**
  - Sin lectura anónima: la carta se arma en el servidor (`getStoreCatalog`, `service_role`, filtrada por local y sólo registros activos).
  - Lectura del panel: cada dueño ve sólo su local (`owner_id = auth.uid()` en la tabla `stores`).
  - Escritura: únicamente `service_role` desde el servidor; `authenticated` sólo tiene SELECT.
- **Alta de pedidos:** siempre con la función `create_order` (cabecera e ítems en una transacción; `client_request_id` evita duplicados).

## Stack Tecnológico
- **Framework:** Next.js 16 (App Router, Server Components por defecto). La protección de `/admin` vive en `src/proxy.ts` (ex `middleware`; debe estar dentro de `src/`, al lado de `app/`).
- **Estilos:** Tailwind CSS (Mobile-First estricto en catálogo y checkout).
- **Backend / Database:** Supabase (PostgreSQL + RLS + Auth + Storage).
- **Gestión de Estado del Carrito:** Zustand (sincronizado con `localStorage`).
- **Lenguaje:** TypeScript estricto.

## Variables de Entorno Requeridas
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (uso exclusivo en backend/route handlers)
- `SUPERADMIN_EMAIL` (sólo servidor; vacía = nadie accede a `/superadmin`)
- `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` (sólo servidor; vacías = sin débito automático)
- `MP_PRICE_STANDARD`, `MP_PRICE_PRO` (precio mensual en pesos; vacío = ese plan no se ofrece)
- `NEXT_PUBLIC_SITE_URL` (URL pública sin barra final para el QR; opcional: si falta se usa el host del request)
