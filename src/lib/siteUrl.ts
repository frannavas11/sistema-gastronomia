import { headers } from "next/headers";

/** URL http(s) sin barra final, o null si no es válida. */
function parseBaseUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function firstValue(header: string | null): string {
  return header?.split(",")[0].trim() ?? "";
}

/**
 * URL pública del sitio, sin barra final (QR y links que se comparten).
 * `NEXT_PUBLIC_SITE_URL` manda: con el host del request, un QR generado desde una preview
 * quedaría impreso apuntando a esa preview. Sólo servidor.
 */
export async function getSiteUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    const url = parseBaseUrl(configured);
    if (url) return url;
    console.warn("[siteUrl] NEXT_PUBLIC_SITE_URL no es una URL http(s) válida: se usa el host del request.");
  }

  const requestHeaders = await headers();
  const forwardedProto = firstValue(requestHeaders.get("x-forwarded-proto"));
  for (const name of ["x-forwarded-host", "host"]) {
    const host = firstValue(requestHeaders.get(name));
    if (!host) continue;
    const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(host);
    const proto = forwardedProto || (isLocal ? "http" : "https");
    const url = parseBaseUrl(`${proto}://${host}`);
    if (url) return url;
  }
  throw new Error("No se pudo determinar la URL del sitio: configurá NEXT_PUBLIC_SITE_URL.");
}
