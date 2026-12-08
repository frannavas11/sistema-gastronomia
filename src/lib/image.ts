/**
 * Reglas de imágenes compartidas entre el panel (compresión, URL) y el servidor (validación).
 * Módulo puro: `compressImage` usa APIs del navegador, pero sólo al llamarla.
 */

/** Tope de subida. Por debajo del `bodySizeLimit` de next.config.ts, que incluye el multipart. */
export const MAX_IMAGE_BYTES = 3.5 * 1024 * 1024;

/** Con estos lados máximos se intenta, en orden, hasta entrar en MAX_IMAGE_BYTES. */
const MAX_SIDES = [1600, 1200, 800];

/**
 * next/image lanza un error (y rompe la carta) si el host no está en `images.remotePatterns`.
 * Devuelve la URL normalizada o null si no se puede usar.
 */
export function parseImageUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const allowedHost = url.hostname.endsWith(".supabase.co") || url.hostname === "images.unsplash.com";
  if (url.protocol !== "https:" || !allowedHost) return null;
  // Sin "..", ni siquiera codificado: la ruta se reusa para borrar archivos de Storage
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  return path.includes("..") ? null : url.toString();
}

/** Achica y comprime la foto en el navegador. Los GIF se mandan tal cual para no perder la animación. */
export async function compressImage(file: File): Promise<File> {
  if (file.type === "image/gif") {
    if (file.size > MAX_IMAGE_BYTES) throw new Error("El GIF supera el límite de 3,5 MB.");
    return file;
  }

  let bitmap: ImageBitmap;
  try {
    // Respeta la orientación EXIF de las fotos de celular
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("No se pudo leer la imagen. Probá con una foto JPG, PNG o WEBP.");
  }

  try {
    // PNG y WEBP pueden tener transparencia; el JPG queda como JPG
    const type = file.type === "image/jpeg" ? "image/jpeg" : "image/webp";
    for (const maxSide of MAX_SIDES) {
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Tu navegador no puede procesar la imagen.");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      // Sin soporte de WEBP el navegador devuelve PNG: se usa el tipo real del resultado
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
      if (!blob || blob.size > MAX_IMAGE_BYTES) continue;

      // Si ya era chica y no hubo que reducirla, conviene la original
      if (scale === 1 && file.size <= blob.size) return file;
      return new File([blob], "imagen", { type: blob.type });
    }
  } finally {
    bitmap.close();
  }
  throw new Error("La imagen es demasiado pesada. Probá con otra foto.");
}
