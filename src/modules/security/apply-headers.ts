import { securityHeaders } from "./headers";

/** Arena uses per-sandbox proxy hosts; ordinary dev hosts stay private to the top level. */
export function isArenaPreviewHost(hostname: string): boolean {
  return /^\d+-[a-z0-9-]+\.e2b\.app$/.test(hostname);
}

/**
 * Stamp the security headers onto a finished response — HTML, JSON, images,
 * redirects alike.
 *
 * Lives in its own module so every server entry (the Cloudflare Worker in
 * `workers/app.ts`, the Vercel function in `server/app.ts`) applies the exact
 * same set. Doing it here rather than per route means a new route cannot forget
 * them, and doing it once means a new target cannot drift from the other.
 */
export function withSecurityHeaders(
  response: Response,
  url: URL,
  isProduction: boolean,
  opts: { allowArenaPreview?: boolean } = {},
): Response {
  const headers = new Headers(response.headers);
  const computed = securityHeaders({
    isHttps: url.protocol === "https:",
    isProduction,
  });
  if (!isProduction && opts.allowArenaPreview && isArenaPreviewHost(url.hostname)) {
    // Only the Vite development Worker opts in. Live site and hosted build
    // previews keep DENY. Use CSP for the named Arena parents (XFO is all-or-nothing).
    computed["Content-Security-Policy"] = computed["Content-Security-Policy"]!.replace(
      "frame-ancestors 'none'",
      "frame-ancestors 'self' https://arena.ai https://*.arena.ai",
    );
    computed["X-Frame-Options"] = "";
  }
  // Firebase's Google popup crosses origins. Keep its opener relationship on
  // the login document only; SPA navigation cannot change a document's COOP.
  if (
    /^\/login\/?$/.test(url.pathname) &&
    response.ok &&
    headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase() === "text/html"
  ) {
    computed["Cross-Origin-Opener-Policy"] = "same-origin-allow-popups";
  }
  if (/^\/verify\/app(?:\.data|\/)?$/i.test(url.pathname)) {
    // Don't cache the credential-bearing URL or include its query in referrers.
    // "origin" also keeps the browser form's Origin header available for CSRF checks.
    headers.set("Cache-Control", "no-store");
    computed["Referrer-Policy"] = "origin";
  }
  for (const [name, value] of Object.entries(computed)) {
    if (value === "") headers.delete(name);
    else headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
