import { redirect } from "next/navigation";
import { isBillingEnabled } from "@/lib/billing/mercadopago";
import { getOwnerContext } from "@/lib/supabase/owner";
import { subscriptionStatus } from "@/lib/subscription";
import { isSuperadmin } from "@/lib/supabase/superadmin";
import { AdminSidebar } from "@/components/admin/AdminSidebar";
import { SubscriptionBanner } from "@/components/admin/SubscriptionBanner";

export const dynamic = "force-dynamic";

/**
 * Layout protegido del panel. La protección real está en `src/proxy.ts` (redirige sin sesión);
 * `getOwnerContext` vuelve a verificar por las dudas y comparte el local con las páginas.
 */
export default async function AdminDashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, store, supabase } = await getOwnerContext();

  // El login siempre lleva a /admin: el superadmin sin local propio sigue a su panel
  if (!store && isSuperadmin(user)) redirect("/superadmin");

  // Con el débito activo el próximo cobro lo renueva solo: no hace falta avisar que está por vencer
  let renewsAlone = false;
  if (store && subscriptionStatus(store) === "expiring") {
    const { data } = await supabase
      .from("store_subscriptions")
      .select("id")
      .eq("store_id", store.id)
      .eq("status", "authorized")
      .limit(1);
    renewsAlone = (data?.length ?? 0) > 0;
  }

  return (
    <div className="paper min-h-screen text-text-primary flex flex-col md:flex-row selection:bg-brand-tint selection:text-brand-fg">
      <AdminSidebar
        userEmail={user.email}
        storeName={store?.name ?? null}
        storeSlug={store?.slug ?? null}
      />
      <div className="flex-1 min-w-0 pb-28 md:pb-10">
        <main className="p-4 sm:p-6 lg:p-10 max-w-6xl w-full mx-auto">
          {store && !renewsAlone && (
            <SubscriptionBanner
              is_active={store.is_active}
              paid_until={store.paid_until}
              canPayOnline={isBillingEnabled()}
            />
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
