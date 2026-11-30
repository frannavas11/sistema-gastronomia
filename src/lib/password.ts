/**
 * Generador de contraseñas legibles (sin 0/O/1/l/I) con Web Crypto global:
 * funciona igual en el servidor y en el navegador.
 */
const ALPHABET = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const GENERATED_PASSWORD_LENGTH = 14;

/** Caracteres uniformes: descarta los bytes que producirían sesgo de módulo. */
function randomChars(length: number): string {
  const limit = 256 - (256 % ALPHABET.length);
  const bytes = new Uint8Array(length * 2);
  let out = "";
  while (out.length < length) {
    crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte < limit && out.length < length) out += ALPHABET[byte % ALPHABET.length];
    }
  }
  return out;
}

/** Contraseña aleatoria con al menos una minúscula, una mayúscula y un número. */
export function generatePassword(length: number = GENERATED_PASSWORD_LENGTH): string {
  if (!Number.isInteger(length) || length < 8) {
    throw new Error("La contraseña debe tener al menos 8 caracteres.");
  }
  // Regenerarla entera (en vez de forzar posiciones) mantiene la distribución uniforme
  for (;;) {
    const password = randomChars(length);
    if (/[a-z]/.test(password) && /[A-Z]/.test(password) && /[0-9]/.test(password)) return password;
  }
}
