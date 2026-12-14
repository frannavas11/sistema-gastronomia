import Link from "next/link";
import { getOwnerContext } from "@/lib/supabase/owner";
import { getSiteUrl } from "@/lib/siteUrl";
import { StoreSettingsForm } from "@/components/admin/StoreSettingsForm";
import { StoreQrCard } from "@/components/admin/StoreQrCard";
import { OpeningHoursForm } from "@/components/admin/OpeningHoursForm";
import { DeliveryZonesForm } from "@/components/admin/DeliveryZonesForm";
import { parseHoursMode, parseOpeningHours } from "@/lib/openingHours";
import { NoStoreNotice } from "@/components/admin/NoStoreNotice";
import { LogoutButton } from "@/components/admin/LogoutButton";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  const { store, user, supabase } = await getOwnerContext();
  if (!store) return <NoStoreNotice />;
  const [siteUrl, zonesResult] = await Promise.all([
    getSiteUrl(),
    // Lectura con la sesión del dueño (RLS: sólo sus zonas)
    supabase
      .from("delivery_zones")
      .select("id, name, fee")
      .eq("store_id", store.id)
      .order("display_order", { ascending: true }),
  ]);
  if (zonesResult.error) throw new Error(`No se pudieron cargar las zonas: ${zonesResult.error.message}`);
  const deliveryZones = (zonesResult.data ?? []).map((z) => ({ id: z.id, name: z.name, fee: Number(z.fee) }));

  return (
    <div className="space-y-8 max-w-4xl">
      <header className="animate-rise">
        <p className="eyebrow text-brand-fg">La casa</p>
        <h1 className="mt-2 font-serif text-4xl sm:text-5xl text-text-primary tracking-tight">Ajustes</h1>
        <p className="mt-2 text-text-secondary">
          WhatsApp que recibe los pedidos, costos de envío, imágenes, el color de tu carta y los horarios.
        </p>
      </header>

      <StoreSettingsForm store={store} />

      <DeliveryZonesForm storeId={store.id} initialZones={deliveryZones} />

      <OpeningHoursForm
        storeId={store.id}
        initialMode={parseHoursMode(store.hours_mode)}
        initialShifts={parseOpeningHours(store.opening_hours)}
      />

      <StoreQrCard slug={store.slug} url={`${siteUrl}/${store.slug}`} />

      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-border pt-6">
        <div>
          <p className="eyebrow text-text-tertiary">Suscripción</p>
          <p className="mt-1 text-sm text-text-secondary">Tu plan, el vencimiento y los pagos.</p>
        </div>
        <Link
          href="/admin/suscripcion"
          className="min-h-[44px] px-4 rounded-full border border-border-strong bg-surface text-sm font-semibold text-text-primary hover:bg-surface-2 transition-colors inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          Ver mi suscripción
        </Link>
      </section>

      {/* En mobile el sidebar no tiene "cerrar sesión": queda acá, accesible en todas las pantallas */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-border pt-6">
        <div>
          <p className="eyebrow text-text-tertiary">Sesión</p>
          <p className="mt-1 text-sm text-text-secondary">{user.email}</p>
        </div>
        <LogoutButton variant="danger" />
      </section>
    </div>
  );
}
