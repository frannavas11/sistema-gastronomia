import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { LogoutButton } from "@/components/admin/LogoutButton";
import { CreateStoreForm } from "@/components/superadmin/CreateStoreForm";
import { StoresTable } from "@/components/superadmin/StoresTable";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { dayKeyAR } from "@/lib/format";
import { getSiteUrl } from "@/lib/siteUrl";
import { nextPaidUntil } from "@/lib/subscription";
import { requireSuperadmin } from "@/lib/supabase/superadmin";
import { getSuperadminStores } from "@/lib/supabase/superadminQueries";
import type { SuperadminStore } from "@/types/superadmin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Superadmin",
  robots: { index: false, follow: false },
};

export default async function SuperadminPage() {
  const user = await requireSuperadmin();
  const baseUrl = await getSiteUrl();

  // Un fallo del listado no puede desmontar la página: se perderían las credenciales en pantalla
  let stores: SuperadminStore[] | null = null;
  try {
    stores = await getSuperadminStores();
  } catch (err: unknown) {
    unstable_rethrow(err);
    console.error("[superadmin] Error al cargar los locales:", err);
  }

  const now = new Date();

  return (
    <div className="paper min-h-screen text-text-primary">
      <main className="max-w-6xl w-full mx-auto p-4 sm:p-6 lg:p-10 space-y-10">
        <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="eyebrow text-brand-fg">Superadmin</p>
            <h1 className="mt-2 font-serif text-4xl sm:text-5xl text-text-primary tracking-tight">Locales</h1>
            <p className="mt-2 text-text-secondary">Altas, suscripciones y accesos de los dueños.</p>
            <p className="mt-1 text-xs text-text-tertiary break-all">{user.email}</p>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <LogoutButton variant="outline" className="min-h-[44px]" />
          </div>
        </header>

        <section aria-labelledby="new-store-title">
          <h2 id="new-store-title" className="font-serif text-3xl text-text-primary">
            Nuevo local
          </h2>
          <div className="mt-3 mb-5 rule-double" aria-hidden="true" />
          <CreateStoreForm
            baseUrl={baseUrl}
            today={dayKeyAR(now)}
            defaultPaidUntil={dayKeyAR(nextPaidUntil(null, now))}
          />
        </section>

        <section aria-labelledby="stores-title">
          <h2 id="stores-title" className="font-serif text-3xl text-text-primary">
            Todos los locales
          </h2>
          <div className="mt-3 mb-5 rule-double" aria-hidden="true" />
          <StoresTable stores={stores} baseUrl={baseUrl} nowIso={now.toISOString()} />
        </section>
      </main>
    </div>
  );
}
