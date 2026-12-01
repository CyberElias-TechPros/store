import { createRequestHandler, RouterContextProvider } from "react-router";
import { api } from "~/api/app";
import { getDb } from "~/lib/db";
import { runDailyRollup } from "~/modules/analytics/rollup";
import { cloudflareContext } from "../app/cloudflare";
import { securityHeaders } from "~/modules/security/headers";

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

/**
 * Stamp security headers on every response — HTML, JSON, images, redirects.
 * Doing it here rather than per route means a new route cannot forget them.
 */
function withSecurityHeaders(response: Response, url: URL): Response {
  const headers = new Headers(response.headers);
  const computed = securityHeaders({
    isHttps: url.protocol === "https:",
    isProduction: import.meta.env.MODE === "production",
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

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return withSecurityHeaders(await api.fetch(request, env, ctx), url);
    }
    const routerContext = new RouterContextProvider();
    routerContext.set(cloudflareContext, { env, ctx });
    return withSecurityHeaders(await requestHandler(request, routerContext), url);
  },

  /**
   * Daily analytics rollup (plan M4), scheduled by `[triggers]` in
   * wrangler.toml. Attributes the movement in the cumulative counters to a UTC
   * day, so the dashboard can answer "how did this week go?".
   *
   * Safe to re-run: the cursor only advances by what it attributed, so a retry
   * after a partial failure cannot double count a view.
   */
  async scheduled(_event, env, _ctx) {
    const summary = await runDailyRollup(getDb(env));
    console.log(
      `[rollup] ${summary.day}: ${summary.products} products moved, ` +
        `${summary.views} views, ${summary.waClicks} WhatsApp clicks`,
    );
  },
} satisfies ExportedHandler<CloudflareEnvironment>;
