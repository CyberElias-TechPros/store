import { securityHeaders } from "./headers";

/**
 * Stamp the security headers onto a finished response — HTML, JSON, images,
 * redirects alike.
 *
 * Lives in its own module so every server entry (the Cloudflare Worker in
 * `workers/app.ts`, the Vercel function in `server/app.ts`) applies the exact
 * same set. Doing it here rather than per route means a new route cannot forget
 * them, and doing it once means a new target cannot drift from the other.
 */
export function withSecurityHeaders(response: Response, url: URL, isProduction: boolean): Response {
  const headers = new Headers(response.headers);
  const computed = securityHeaders({
    isHttps: url.protocol === "https:",
    isProduction,
  });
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
