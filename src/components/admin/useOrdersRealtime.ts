"use client";

import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Tables } from "@/types/supabase";

type OrderRow = Tables<"orders">;

/**
 * Fila que llega por Realtime (columnas de `orders`, incluidas `paid_at` y `table_number`).
 * Parcial: con REPLICA IDENTITY por defecto el UPDATE trae la fila nueva completa, pero no se asume.
 */
export type OrderRealtimeRow = Partial<OrderRow> & { id: number };

interface UseOrdersRealtimeParams {
  storeId: string;
  onInsert: (row: OrderRealtimeRow) => void;
  onUpdate: (row: OrderRealtimeRow) => void;
}

/**
 * Suscripción Realtime a los pedidos del local (INSERT + UPDATE filtrados por store_id).
 * Los callbacks se guardan en refs: el canal sólo se recrea si cambia el local.
 */
export function useOrdersRealtime({ storeId, onInsert, onUpdate }: UseOrdersRealtimeParams) {
  const insertRef = useRef(onInsert);
  const updateRef = useRef(onUpdate);

  useEffect(() => {
    insertRef.current = onInsert;
    updateRef.current = onUpdate;
  }, [onInsert, onUpdate]);

  useEffect(() => {
    if (!storeId) return;
    const supabase = createClient();
    const filter = `store_id=eq.${storeId}`;

    const channel = supabase
      // Nombre único por montaje: el cliente del navegador es singleton y reusaría un canal
      // que todavía se está cerrando si se vuelve rápido a /admin/orders.
      .channel(`orders-${storeId}-${crypto.randomUUID()}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "orders", filter },
        (payload) => {
          const row = payload.new as Partial<OrderRow>;
          // Defensa extra multi-tenant: ignorar cualquier fila de otro local
          if (typeof row.id === "number" && row.store_id === storeId) {
            insertRef.current(row as OrderRealtimeRow);
          }
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "orders", filter },
        (payload) => {
          const row = payload.new as Partial<OrderRow>;
          if (typeof row.id === "number" && row.store_id === storeId) {
            updateRef.current(row as OrderRealtimeRow);
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [storeId]);
}
