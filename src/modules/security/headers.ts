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
 * Firebase's web SDK, which powers Google sign-in and the sign-in email link.
 *
 * Every entry here exists because a directive was missing and the SDK failed
 * *in the browser only* — the build is clean, the server is healthy, and the
 * only trace is a CSP violation in the console:
 *
 * - `apis.google.com` → `script-src`. Google sign-in loads its GSI library into
 *   our page; without this the popup cannot open at all.
 * - `apis.google.com`, `accounts.google.com` → `frame-src`. The sign-in popup is
 *   an iframe on one of those origins.
 * - `*.googleapis.com`, `*.google.com`, `*.firebaseapp.com` → `connect-src`.
 *   Identity Toolkit calls, the auth domain's `/__/auth/iframe` handler and
 *   token refresh all use XHR/fetch.
 * - `accounts.google.com`, `*.googleusercontent.com` → `img-src`. The account
 *   chooser shows avatars.
 */
const FIREBASE_ORIGINS = {
  script: ["https://apis.google.com"],
  // `*.firebaseapp.com` is here for `signInWithRedirect`, not the popup: the
  // redirect flow bounces through the auth domain's `/__/auth/handler`, which
  // loads in a frame. The popup does not need it.
  frame: ["https://apis.google.com", "https://accounts.google.com", "https://*.firebaseapp.com"],
  connect: ["https://*.googleapis.com", "https://*.google.com", "https://*.firebaseapp.com"],
  img: ["https://accounts.google.com", "https://*.googleusercontent.com"],
};

/**
 * Build the Content-Security-Policy.
 *
 * Bot-check and Firebase origins are allow-listed unconditionally rather than
 * only when the relevant keys are set: a policy that changes with configuration
 * is one you cannot reason about, and a CSP that breaks sign-in gets loosened in
 * a hurry — which is exactly how `'unsafe-eval'` ends up in a production header.
 */
export function contentSecurityPolicy(): string {
  return [
    "default-src 'self'",
    [
      "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
      TURNSTILE_ORIGIN,
      "https://static.cloudflareinsights.com",
      ...FIREBASE_ORIGINS.script,
    ].join(" "),
    "style-src 'self' 'unsafe-inline'",
    ["img-src 'self' data: blob:", "https://media.bizz.name.ng", ...FIREBASE_ORIGINS.img].join(" "),
    "font-src 'self' data:",
    ["connect-src 'self'", ...FIREBASE_ORIGINS.connect].join(" "),
    ["frame-src 'self'", TURNSTILE_ORIGIN, ...FIREBASE_ORIGINS.frame].join(" "),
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
