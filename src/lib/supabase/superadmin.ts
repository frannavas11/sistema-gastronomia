import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { getCurrentUser } from "./server";

/** Compara contra SUPERADMIN_EMAIL. Env vacía o ausente → nadie es superadmin. */
export function isSuperadminEmail(email: string | null | undefined): boolean {
  const expected = (process.env.SUPERADMIN_EMAIL ?? "").trim().toLowerCase();
  if (!expected) return false;
  return (email ?? "").trim().toLowerCase() === expected;
}

/** Exige email confirmado: un registro sin verificar no puede hacerse pasar por el superadmin. */
export function isSuperadmin(user: User | null | undefined): boolean {
  return Boolean(user?.email_confirmed_at) && isSuperadminEmail(user?.email);
}

/**
 * Devuelve el usuario superadmin o redirige al login.
 * `redirect` lanza: en Server Actions llamarla FUERA de cualquier try/catch.
 */
export async function requireSuperadmin(): Promise<User> {
  const { user } = await getCurrentUser();
  if (!user || !isSuperadmin(user)) redirect("/admin/login");
  return user;
}
