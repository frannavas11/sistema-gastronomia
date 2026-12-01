/**
 * Límite de frecuencia en memoria, por instancia del servidor. Frena ráfagas sin costo ni
 * dependencias; contra un ataque distribuido hace falta además el firewall del hosting.
 */
const hits = new Map<string, number[]>();
const MAX_KEYS = 5_000;

/** true si `key` superó `max` llamadas dentro de los últimos `windowMs`. */
export function isRateLimited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= max) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  // Reinsertar mantiene el Map ordenado por uso: se descarta primero lo más viejo
  hits.delete(key);
  hits.set(key, recent);
  if (hits.size > MAX_KEYS) {
    const oldest = hits.keys().next().value;
    if (oldest !== undefined) hits.delete(oldest);
  }
  return false;
}

/** IP del cliente según el proxy del hosting, o null si no se conoce. */
export function clientIp(request: Request): string | null {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    null
  );
}
