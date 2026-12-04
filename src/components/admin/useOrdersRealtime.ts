"use client";

import { useEffect, useRef, useState } from "react";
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
  onDelete?: (id: number) => void;
  /** Volver a traer los pedidos: Realtime no reenvía lo que pasó mientras no había conexión. */
  onResync: () => void;
}

/**
 * Suscripción Realtime a los pedidos del local (INSERT + UPDATE + DELETE filtrados por store_id).
 * Los callbacks se guardan en refs: el canal sólo se recrea si cambia el local.
 * Pide resincronizar al (re)conectarse, al volver a la pestaña y al recuperar internet.
 * Devuelve si el canal perdió la conexión.
 */
export function useOrdersRealtime({
  storeId,
  onInsert,
  onUpdate,
  onDelete,
  onResync,
}: UseOrdersRealtimeParams) {
  const insertRef = useRef(onInsert);
  const updateRef = useRef(onUpdate);
  const deleteRef = useRef(onDelete);
  const resyncRef = useRef(onResync);
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    insertRef.current = onInsert;
    updateRef.current = onUpdate;
    deleteRef.current = onDelete;
    resyncRef.current = onResync;
  }, [onInsert, onUpdate, onDelete, onResync]);

  useEffect(() => {
    if (!storeId) return;
    const supabase = createClient();
    let active = true;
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
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "orders", filter },
        (payload) => {
          const row = payload.old as Partial<OrderRow>;
          if (typeof row.id === "number") {
            deleteRef.current?.(row.id);
          }
        },
      )
      // El canal puede unirse bien y aun así fallar la suscripción a la tabla (ej. permisos)
      .on("system", {}, (payload: { status?: string; message?: string }) => {
        if (!active || payload.status !== "error") return;
        console.error("[useOrdersRealtime]", payload.message);
        setIsOffline(true);
      });

    // Primero la sesión: sin ella el canal se une como anónimo, que no puede leer pedidos.
    // setAuth() sin argumentos mantiene la renovación automática del token.
    const connect = async () => {
      await supabase.auth.getSession();
      await supabase.realtime.setAuth();
      if (!active) return;
      channel.subscribe((status) => {
        if (!active) return; // al desmontar el canal avisa CLOSED
        const connected = status === "SUBSCRIBED";
        setIsOffline(!connected);
        if (connected) resyncRef.current();
      });
    };
    connect().catch((err: unknown) => {
      console.error("[useOrdersRealtime] No se pudo conectar:", err);
      if (active) setIsOffline(true);
    });

    const onVisible = () => {
      if (document.visibilityState === "visible") resyncRef.current();
    };
    const onOnline = () => resyncRef.current();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);

    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      supabase.removeChannel(channel);
    };
  }, [storeId]);

  return isOffline;
}
