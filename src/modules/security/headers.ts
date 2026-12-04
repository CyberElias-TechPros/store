/**
 * Security response headers (M5 security pass).
 *
 * Applied to *every* response in `workers/app.ts` — HTML, JSON, images and the
 * tracked redirect alike — because a header that is only set on pages someone
 * thought about is a header that is missing somewhere.
 *
 * Two deliberate compromises, both forced by the stack:
 *
 * - `style-src 'unsafe-inline'`: Emotion (MUI's styling engine) injects style
 *   tags and inline style attributes at runtime. A nonce-based CSP would mean
 *   giving up MUI's `sx` prop, which every component in this app uses. The
 *   practical exposure is small — there is no user-supplied CSS and no HTML from
 *   the database is rendered unescaped (React escapes it) — but it is a real
 *   gap and it is written down here rather than hidden.
 * - `script-src 'wasm-unsafe-eval'`: the HEIC fallback (`src/ui/heic-decoder.ts`)
 *   compiles the bundled libheif WebAssembly only when a browser cannot decode
 *   an iPhone photo itself. `wasm-unsafe-eval` permits WebAssembly compilation
 *   and nothing else — it does not enable `eval()` or `new Function()`, and
 *   `unsafe-eval` is still absent. This is a deliberate, narrow widening.
 * - `upgrade-insecure-requests` and HSTS are only sent over HTTPS. Sending HSTS
 *   from an http:// origin is ignored by browsers, and upgrade-insecure-requests
 *   on a local dev server breaks every request by rewriting it to a port nobody
 *   is listening on.
 */

export type SecurityHeaders = Record<string, string>;

export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

/**
 * Build the Content-Security-Policy. Turnstile's widget is allow-listed even
 * though the keys are not configured yet: adding it later must not require a
 * CSP change, and a CSP that breaks the bot check gets loosened in a hurry.
 */
export function contentSecurityPolicy(): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' ${TURNSTILE_ORIGIN} https://static.cloudflareinsights.com`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    `frame-src 'self' ${TURNSTILE_ORIGIN}`,
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join("; ");
}

export function securityHeaders(
  opts: {
    isHttps?: boolean;
    isProduction?: boolean;
  } = {},
): SecurityHeaders {
  const headers: SecurityHeaders = {
    "Content-Security-Policy": contentSecurityPolicy(),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Powered-By": "",
  };

  if (opts.isHttps) {
    // One year, includeSubDomains. No `preload`: that list is effectively
    // irreversible and this domain has not launched yet.
    headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
    headers["Content-Security-Policy"] += "; upgrade-insecure-requests";
  }

  return headers;
}

/**
 * Cache policy for public HTML.
 *
 * Deliberately *not* cached at the edge. The M5 acceptance criterion is that a
 * hidden product disappears from public routes, and every minute of
 * `s-maxage` is a minute a moderator cannot undo. The pages are server-rendered
 * from D1 in ~20ms, so there is nothing to gain. Sitemaps and robots.txt are the
 * exception (they are generated per request and already carry s-maxage=3600,
 * where an hour of staleness costs nothing).
 */
export function publicHtmlCacheControl(): string {
  return "no-cache, must-revalidate";
}

/** Product images are content-addressed by key, so they can be cached forever. */
export function immutableAssetCacheControl(): string {
  return "public, max-age=31536000, immutable";
}
