// Primitives cryptographiques basées sur WebCrypto (disponible dans les Workers et Node ≥ 20).
// Aucun secret n'est jamais envoyé au navigateur.

const encoder = new TextEncoder();

/** Plafond imposé par le runtime Workers pour PBKDF2. */
export const MAX_PBKDF2_ITERATIONS = 100_000;
const HASH_BYTES = 32;
const SALT_BYTES = 16;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  crypto.getRandomValues(out);
  return out;
}

/** Jeton opaque, URL-safe, 256 bits d'entropie. */
export function randomToken(bytes = 32): string {
  return bytesToBase64(randomBytes(bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return bytesToHex(new Uint8Array(digest));
}

/** Comparaison en temps constant (évite les attaques temporelles). */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    key,
    HASH_BYTES * 8,
  );
  return new Uint8Array(bits);
}

/**
 * Hache un mot de passe. Format stocké :
 *   pbkdf2-sha256$<iterations>$<sel base64>$<empreinte base64>
 */
export async function hashPassword(password: string, iterations = MAX_PBKDF2_ITERATIONS): Promise<string> {
  const iters = effectiveIterations(iterations);
  const salt = randomBytes(SALT_BYTES);
  const hash = await pbkdf2(password, salt, iters);
  return `pbkdf2-sha256$${iters}$${bytesToBase64(salt)}$${bytesToBase64(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256") return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_PBKDF2_ITERATIONS) return false;
  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = base64ToBytes(parts[2]!);
    expected = base64ToBytes(parts[3]!);
  } catch {
    return false;
  }
  const actual = await pbkdf2(password, salt, iterations);
  return timingSafeEqual(actual, expected);
}

/** Nombre d'itérations enregistré dans une empreinte (null si le format est inconnu). */
export function hashIterations(stored: string): number | null {
  const parts = stored.split("$");
  const n = Number(parts[1]);
  return parts[0] === "pbkdf2-sha256" && Number.isInteger(n) ? n : null;
}

/** Itérations réellement utilisées pour un réglage donné (bornées entre 10 000 et 100 000). */
export function effectiveIterations(configured: number): number {
  return Math.min(Math.max(Math.floor(configured), 10_000), MAX_PBKDF2_ITERATIONS);
}

/** Empreinte factice (même coût que le réglage) quand l'utilisateur n'existe pas : pas d'énumération. */
export function dummyPasswordHash(iterations: number): string {
  return `pbkdf2-sha256$${effectiveIterations(iterations)}$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=`;
}

/** @deprecated conservé pour compatibilité : utilisez dummyPasswordHash(iterations). */
export const DUMMY_PASSWORD_HASH = dummyPasswordHash(MAX_PBKDF2_ITERATIONS);
