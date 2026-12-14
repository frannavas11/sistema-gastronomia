import { requireSuperadmin } from "./superadmin";
import { createServiceClient } from "./service";
import { isStorePlan } from "@/lib/subscription";
import { getOpenState } from "@/lib/openingHours";
import type { SuperadminStore } from "@/types/superadmin";

type ServiceClient = ReturnType<typeof createServiceClient>;

const STORES_PAGE_SIZE = 1000;
const USERS_PER_PAGE = 200;
/** Tope defensivo para que la paginación de usuarios no pueda girar sin fin. */
const MAX_USER_PAGES = 1000;

/** Emails de los dueños. Corta apenas los encontró a todos. */
async function fetchOwnerEmails(db: ServiceClient, ownerIds: Iterable<string>) {
  const pending = new Set(ownerIds);
  const emails = new Map<string, string>();
  for (let page = 1; pending.size > 0 && page <= MAX_USER_PAGES; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: USERS_PER_PAGE });
    if (error) throw new Error(`Error al cargar los dueños: ${error.message}`);
    if (data.users.length === 0) break;
    for (const user of data.users) {
      if (pending.delete(user.id) && user.email) emails.set(user.id, user.email);
    }
  }
  return emails;
}

/** Todos los locales de la plataforma (más nuevos primero). Sólo superadmin. */
export async function getSuperadminStores(): Promise<SuperadminStore[]> {
  await requireSuperadmin();
  const db = createServiceClient();

  const fetchPage = async (afterId: string | null) => {
    let query = db
      .from("stores")
      .select(
        "id, name, slug, phone_whatsapp, is_open, is_active, plan, paid_until, created_at, owner_id, hours_mode, opening_hours, closed_until",
      );
    if (afterId !== null) query = query.gt("id", afterId);
    const { data, error } = await query.order("id", { ascending: true }).limit(STORES_PAGE_SIZE);
    if (error) throw new Error(`Error al cargar los locales: ${error.message}`);
    return data;
  };

  // Cursor por id hasta una página vacía: PostgREST puede devolver menos filas que las pedidas
  const rows: Awaited<ReturnType<typeof fetchPage>> = [];
  for (;;) {
    const page = await fetchPage(rows.at(-1)?.id ?? null);
    if (page.length === 0) break;
    rows.push(...page);
  }

  const [emails, billing] = await Promise.all([
    fetchOwnerEmails(
      db,
      rows.map((row) => row.owner_id),
    ),
    db.from("store_subscriptions").select("store_id").in("status", ["authorized", "paused"]),
  ]);
  if (billing.error) throw new Error(`Error al cargar las suscripciones: ${billing.error.message}`);
  const autoBilling = new Set(billing.data.map((row) => row.store_id));

  const now = new Date();
  return rows
    .map(({ owner_id, plan, hours_mode, opening_hours, closed_until, ...row }) => ({
      ...row,
      // Estado efectivo (manual u horario automático), igual que en la carta
      is_open: getOpenState({ is_open: row.is_open, hours_mode, opening_hours, closed_until }, now).isOpen,
      plan: isStorePlan(plan) ? plan : ("standard" as const),
      owner_email: emails.get(owner_id) ?? null,
      auto_billing: autoBilling.has(row.id),
    }))
    .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
}
