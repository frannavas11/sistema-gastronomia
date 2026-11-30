import { redirect } from "next/navigation";
import { getOwnerContext } from "@/lib/supabase/owner";
import { isSuperadmin } from "@/lib/supabase/superadmin";
import { AdminSidebar } from "@/components/admin/AdminSidebar";
import { SubscriptionBanner } from "@/components/admin/SubscriptionBanner";

export const dynamic = "force-dynamic";

/**
 * Layout protegido del panel. La protección real está en `src/proxy.ts` (redirige sin sesión);
 * `getOwnerContext` vuelve a verificar por las dudas y comparte el local con las páginas.
 */
export default async function AdminDashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, store } = await getOwnerContext();

  // El login siempre lleva a /admin: el superadmin sin local propio sigue a su panel
  if (!store && isSuperadmin(user)) redirect("/superadmin");

  return (
    <div className="paper min-h-screen text-text-primary flex flex-col md:flex-row selection:bg-brand-tint selection:text-brand-fg">
      <AdminSidebar
        userEmail={user.email}
        storeName={store?.name ?? null}
        storeSlug={store?.slug ?? null}
      />
      <div className="flex-1 min-w-0 pb-28 md:pb-10">
        <main className="p-4 sm:p-6 lg:p-10 max-w-6xl w-full mx-auto">
          {store && <SubscriptionBanner is_active={store.is_active} paid_until={store.paid_until} />}
          {children}
        </main>
      </div>
    </div>
  );
}
