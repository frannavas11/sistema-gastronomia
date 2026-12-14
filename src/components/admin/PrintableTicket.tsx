"use client";

import { createPortal } from "react-dom";
import { formatChange } from "@/lib/whatsapp";
import {
  formatCurrencyARS,
  formatDateTimeAR,
  formatTimeAR,
  ORIGIN_LABELS,
  PAYMENT_LABELS,
} from "@/lib/format";
import type { AdminOrder } from "@/types/orders";
import { mergeTableItems, parseItemDetails } from "./orderUtils";

/** Qué se imprime: la comanda de un pedido o la cuenta acumulada de una mesa. */
export type PrintJob =
  | { kind: "order"; order: AdminOrder }
  | {
      kind: "table-bill";
      tableNumber: string;
      orders: AdminOrder[];
      /** Momento en que se pidió la impresión (se fija en el handler, no en el render). */
      printedAt: string;
    };

type PrintableTicketProps = PrintJob & { storeName: string };

const PRINT_DATE: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", year: "numeric" };

/**
 * Tickets para impresora térmica de 80mm. Se renderizan en un portal a `document.body`
 * dentro de `#print-root`; los estilos viven en `globals.css` (@media print).
 */
export function PrintableTicket(props: PrintableTicketProps) {
  if (typeof document === "undefined") return null;

  return createPortal(
    <div id="print-root" aria-hidden="true">
      {/* Acá y no en globals.css: @page es global y afectaría a imprimir cualquier otra pantalla */}
      <style>{"@media print { @page { size: 80mm auto; margin: 0; } }"}</style>
      {props.kind === "order" ? (
        <OrderComanda order={props.order} storeName={props.storeName} />
      ) : (
        <TableBill
          tableNumber={props.tableNumber}
          orders={props.orders}
          printedAt={props.printedAt}
          storeName={props.storeName}
        />
      )}
    </div>,
    document.body,
  );
}

/** Comanda individual (cocina / cliente). En mesas, "MESA N" reemplaza a la modalidad. */
function OrderComanda({ order, storeName }: { order: AdminOrder; storeName: string }) {
  const isDelivery = order.delivery_type === "delivery";
  const isDineIn = order.delivery_type === "dine_in";
  const deliveryFee = Number(order.delivery_fee ?? 0);
  const cash = order.payment_method === "cash" ? order.cash_amount : null;
  const change = cash !== null && cash !== undefined ? formatChange(order.total, cash) : null;
  const phone = order.customer_phone?.trim();
  // En mesa el método guardado es provisorio hasta el cobro
  const showPayment = !isDineIn || Boolean(order.paid_at);

  return (
    <>
      <div className="pt-center">
        <div className="pt-total">{storeName}</div>
        {isDineIn && <div className="pt-big">MESA {order.table_number}</div>}
        <div className={isDineIn ? "pt-total" : "pt-big"}>Pedido #{order.id}</div>
        <div>{formatDateTimeAR(order.created_at, PRINT_DATE)} hs</div>
        {!isDineIn && (
          <div>
            {ORIGIN_LABELS[order.origin] ?? order.origin} · {isDelivery ? "ENVÍO" : "RETIRO"}
          </div>
        )}
      </div>

      <div className="pt-sep" />

      {!isDineIn && (
        <>
          <div>Cliente: {order.customer_name}</div>
          {phone && <div>Tel: {phone}</div>}
          {isDelivery && order.delivery_address && <div>Dir: {order.delivery_address}</div>}
          {isDelivery && order.delivery_zone && <div>Zona: {order.delivery_zone}</div>}
          <div className="pt-sep" />
        </>
      )}

      {order.order_items.map((item) => {
        const { options, notes } = parseItemDetails(item.selected_options);
        return (
          <div key={item.id} className="pt-avoid-break" style={{ marginBottom: "1.5mm" }}>
            <div className="pt-row">
              <span>
                <strong>{item.quantity} ×</strong> {item.product_name}
              </span>
              <span>{formatCurrencyARS(item.subtotal)}</span>
            </div>
            {options.map((opt, i) => (
              <div key={i} className="pt-indent">
                + {opt.name}
              </div>
            ))}
            {notes && <div className="pt-indent">» {notes}</div>}
          </div>
        );
      })}

      {order.notes && <div className="pt-box">ACLARACIONES: {order.notes}</div>}

      <div className="pt-sep" />

      <div className="pt-row">
        <span>Subtotal</span>
        <span>{formatCurrencyARS(order.subtotal)}</span>
      </div>
      {isDelivery && (
        <div className="pt-row">
          <span>Envío</span>
          <span>{deliveryFee > 0 ? formatCurrencyARS(deliveryFee) : "A convenir"}</span>
        </div>
      )}
      <div className="pt-row pt-big">
        <span>TOTAL</span>
        <span>{formatCurrencyARS(order.total)}</span>
      </div>
      {showPayment && (
        <div className="pt-row">
          <span>Pago</span>
          <span>{PAYMENT_LABELS[order.payment_method] ?? order.payment_method}</span>
        </div>
      )}
      {showPayment && cash !== null && cash !== undefined && cash > 0 && (
        <>
          <div className="pt-row">
            <span>Abona con</span>
            <span>{formatCurrencyARS(cash)}</span>
          </div>
          {change !== null && (
            <div className="pt-row">
              <strong>Vuelto</strong>
              <strong>{formatCurrencyARS(change)}</strong>
            </div>
          )}
        </>
      )}

      <div className="pt-sep" />
      <div className="pt-center pt-total">¡Gracias!</div>
    </>
  );
}

/** Cuenta de mesa: ítems unificados de todas las comandas abiertas y total acumulado. */
function TableBill({
  tableNumber,
  orders,
  printedAt,
  storeName,
}: {
  tableNumber: string;
  orders: AdminOrder[];
  printedAt: string;
  storeName: string;
}) {
  const items = mergeTableItems(orders);
  const total = orders.reduce((sum, o) => sum + Number(o.total ?? 0), 0);
  const openedAt = orders[0]?.created_at ?? null;

  return (
    <>
      <div className="pt-center">
        <div className="pt-total">{storeName}</div>
        <div>CUENTA</div>
        <div className="pt-big">Mesa {tableNumber}</div>
      </div>

      <div className="pt-sep" />

      <div className="pt-row">
        <span>Abierta</span>
        <span>{formatTimeAR(openedAt)} hs</span>
      </div>
      <div className="pt-row">
        <span>Impresa</span>
        <span>{formatDateTimeAR(printedAt, PRINT_DATE)} hs</span>
      </div>

      <div className="pt-sep" />

      {items.map((item) => (
        <div key={item.key} className="pt-avoid-break" style={{ marginBottom: "1.5mm" }}>
          <div className="pt-row">
            <span>
              <strong>{item.quantity} ×</strong> {item.product_name}
            </span>
            <span>{formatCurrencyARS(item.subtotal)}</span>
          </div>
          {item.options.map((name, i) => (
            <div key={i} className="pt-indent">
              + {name}
            </div>
          ))}
          {item.notes && <div className="pt-indent">» {item.notes}</div>}
        </div>
      ))}

      <div className="pt-sep" />

      <div className="pt-row">
        <span>Comandas</span>
        <span>{orders.length}</span>
      </div>
      <div className="pt-row pt-big">
        <span>TOTAL</span>
        <span>{formatCurrencyARS(total)}</span>
      </div>

      <div className="pt-sep" />
      <div className="pt-center pt-total">¡Gracias por su visita!</div>
    </>
  );
}
