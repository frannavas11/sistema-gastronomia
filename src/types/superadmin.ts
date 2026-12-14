import type { StorePlan } from "@/lib/subscription";

/** Acceso del dueño para entregar una única vez (la contraseña no se persiste ni se loguea). */
export interface StoreCredentials {
  storeName: string;
  slug: string;
  email: string;
  password: string;
  phoneWhatsapp: string;
}

/** Local tal como lo lista el panel de superadmin. */
export interface SuperadminStore {
  id: string;
  name: string;
  slug: string;
  phone_whatsapp: string;
  is_open: boolean | null;
  is_active: boolean;
  plan: StorePlan;
  paid_until: string | null;
  created_at: string | null;
  owner_email: string | null;
  /** Tiene autorizado el débito con Mercado Pago. */
  auto_billing: boolean;
}

export interface CreateStorePayload {
  name: string;
  slug: string;
  phoneWhatsapp: string;
  ownerEmail: string;
  password: string;
  plan: StorePlan;
  /** "YYYY-MM-DD" (vence al final de ese día, hora AR). null = sin vencimiento. */
  paidUntilDate: string | null;
  withTemplate: boolean;
}
