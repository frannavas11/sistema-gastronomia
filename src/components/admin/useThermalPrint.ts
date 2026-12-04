"use client";

import { useCallback, useEffect, useState } from "react";
import type { AdminOrder } from "@/types/orders";
import type { OpenTable } from "./orderUtils";
import type { PrintJob } from "./PrintableTicket";

/**
 * Cola de impresión térmica 80mm para comandas individuales y cuentas de mesa.
 */
export function useThermalPrint() {
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);

  const printOrder = useCallback((order: AdminOrder) => setPrintJob({ kind: "order", order }), []);
  const printTableBill = useCallback(
    (table: OpenTable) =>
      setPrintJob({
        kind: "table-bill",
        tableNumber: table.tableNumber,
        orders: table.orders,
        printedAt: new Date().toISOString(),
      }),
    [],
  );

  useEffect(() => {
    if (!printJob) return;
    const clear = () => setPrintJob(null);
    window.addEventListener("afterprint", clear, { once: true });
    const raf = requestAnimationFrame(() => {
      window.print();
      window.addEventListener("pointerdown", clear, { once: true });
    });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("afterprint", clear);
      window.removeEventListener("pointerdown", clear);
    };
  }, [printJob]);

  return { printJob, printOrder, printTableBill };
}
