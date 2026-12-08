import { createRequestHandler, RouterContextProvider } from "react-router";
import { api } from "~/api/app";
import { getDb } from "~/lib/db";
import { runDailyRollup } from "~/modules/analytics/rollup";
import { runAfkitDropshippingSync } from "~/modules/dropshipping/sync";
import { cloudflareContext } from "../app/cloudflare";
import { withSecurityHeaders } from "~/modules/security/apply-headers";

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

const isProduction = import.meta.env.MODE === "production";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return withSecurityHeaders(await api.fetch(request, env, ctx), url, isProduction);
    }
    const routerContext = new RouterContextProvider();
    routerContext.set(cloudflareContext, { env, ctx });
    return withSecurityHeaders(await requestHandler(request, routerContext), url, isProduction, {
      allowArenaPreview: import.meta.env.DEV,
    });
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
    const db = getDb(env);
    const summary = await runDailyRollup(db);
    console.log(
      `[rollup] ${summary.day}: ${summary.products} products moved, ` +
        `${summary.views} views, ${summary.waClicks} WhatsApp clicks`,
    );

    try {
      const syncRes = await runAfkitDropshippingSync(db);
      console.log(`[dropshipping] Synced ${syncRes.synced} items from afkit.ng`);
    } catch (err) {
      console.error("[dropshipping] Sync failed:", err);
    }
  },
} satisfies ExportedHandler<CloudflareEnvironment>;
