import type { NextRequest } from "next/server";
import { getOwnerContext } from "@/lib/supabase/owner";
import { buildSalesCsv, fetchSales } from "@/lib/finances";
import { dayKeyAR, parseFinancePeriod, periodRangeAR } from "@/lib/format";

/** Descarga las ventas del período en CSV (sólo el local del dueño; las consultas respetan RLS). */
export async function GET(request: NextRequest) {
  // Fuera del try: sin sesión redirige al login
  const { store, supabase } = await getOwnerContext();
  if (!store) {
    return new Response("No hay un local vinculado a tu cuenta.", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const period = parseFinancePeriod(request.nextUrl.searchParams.get("period"));
  const now = new Date();
  try {
    const sales = await fetchSales(supabase, store.id, periodRangeAR(period, now));
    const slug = store.slug.replace(/[^A-Za-z0-9-]/g, "") || "local";
    return new Response(buildSalesCsv(sales), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="ventas-${slug}-${period}-${dayKeyAR(now)}.csv"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("[finances/export]", err);
    return new Response("No se pudo generar el archivo. Probá de nuevo en unos minutos.", {
      status: 500,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
