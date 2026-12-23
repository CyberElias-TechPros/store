/** Cryptographic helpers for sessions and magic links (Web Crypto only). */

/** URL-safe random token (default 256 bits). */
export function randomToken(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return btoa(String.fromCharCode(...buf))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** SHA-256 hex digest — used so raw tokens never sit in the database. */
export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The last key imported. A shop page signs one link per listing with the same one. */
let lastKey: { secret: string; key: CryptoKey } | null = null;

/** HMAC-SHA256 hex digest — used to sign tracked WhatsApp deep links. */
export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  let key = lastKey?.secret === secret ? lastKey.key : null;
  if (!key) {
    key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    lastKey = { secret, key };
  }
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Constant-effort hex comparison. JavaScript strings cannot be compared in
 * truly constant time, but this avoids the early exit `===` leaks.
 */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
