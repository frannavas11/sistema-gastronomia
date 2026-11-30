/** Slugs de locales (ruta pública `/[storeSlug]`). Módulo puro, usable desde el cliente. */
export const SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const SLUG_MIN_LENGTH = 2;
export const SLUG_MAX_LENGTH = 50;

/** Rutas propias de la app que un local no puede ocupar. */
export const RESERVED_SLUGS: readonly string[] = ["admin", "superadmin", "api", "login"];

/** "Pizzería Don José" → "pizzeria-don-jose". Devuelve "" si no quedan caracteres válidos. */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/, "");
}

/** Motivo por el que un slug no se puede usar, o null si es válido (no mira la DB). */
export function slugError(slug: string): string | null {
  if (slug.length < SLUG_MIN_LENGTH || slug.length > SLUG_MAX_LENGTH) {
    return `El slug debe tener entre ${SLUG_MIN_LENGTH} y ${SLUG_MAX_LENGTH} caracteres.`;
  }
  if (!SLUG_REGEX.test(slug)) {
    return "El slug sólo puede tener minúsculas, números y guiones simples.";
  }
  if (RESERVED_SLUGS.includes(slug)) return "Ese slug está reservado. Elegí otro.";
  return null;
}
