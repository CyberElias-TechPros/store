import { createRequestHandler, RouterContextProvider } from "react-router";
import * as serverBuild from "virtual:react-router/server-build";
import { api } from "~/api/app";
import { getDb } from "~/lib/db";
import { runDailyRollup } from "~/modules/analytics/rollup";
import { drainAllOutboxes } from "~/modules/channels/outbox";
import { purgeOldSearches } from "~/modules/analytics/search-log";
import { runAfkitDropshippingSync } from "~/modules/dropshipping/sync";
import { cloudflareContext } from "../app/cloudflare";
import { withSecurityHeaders } from "~/modules/security/apply-headers";
import { sharingRoundTrips, tursoD1 } from "./turso";
import { warmUp } from "./warm-up";

// A plain import, not a function that imports: this way loading the app and
// working out its routes happen while the Worker starts, which has its own
// allowance, instead of inside a visitor's 10 ms.
const requestHandler = createRequestHandler(serverBuild, import.meta.env.MODE);

const isProduction = import.meta.env.MODE === "production";

let turso: { url: string; token: string; binding: D1Database } | null = null;

/**
 * Production (`wrangler.production.toml`) has no D1 binding: its data is in
 * Turso. Staging and local development set no Turso URL and keep D1.
 */
function withDatabase(env: CloudflareEnvironment): CloudflareEnvironment {
  const { TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: token } = env;
  if (!url || !token) return env;
  // The same object every time, so queries prepared against it are kept.
  if (turso?.url !== url || turso.token !== token) {
    turso = { url, token, binding: tursoD1(url, token) };
  }
  return { ...env, DB: turso.binding };
}

/**
 * The live site sends image requests to the media host, whose CDN copy is near
 * the visitor; this Worker runs near the database. Same rule as `vercel.json`.
 */
function mediaRedirect(url: URL): Response | null {
  const path = /^\/media\/((?:logos|products)\/.+)$/.exec(url.pathname)?.[1];
  if (!path || url.hostname !== "bizz.name.ng") return null;
  return new Response(null, {
    status: 307,
    headers: { Location: `https://media.bizz.name.ng/${path}${url.search}` },
  });
}

async function respond(
  request: Request,
  bindings: CloudflareEnvironment,
  ctx: ExecutionContext,
): Promise<Response> {
  const env = withDatabase(bindings);
  const url = new URL(request.url);
  const { pathname } = url;
  const media = mediaRedirect(url);
  if (media) return withSecurityHeaders(media, url, isProduction);
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return withSecurityHeaders(await api.fetch(request, env, ctx), url, isProduction);
  }
  const routerContext = new RouterContextProvider();
  routerContext.set(cloudflareContext, { env, ctx });
  return withSecurityHeaders(await requestHandler(request, routerContext), url, isProduction, {
    allowArenaPreview: import.meta.env.DEV,
  });
}

// Costs a visitor nothing, and a failure only means a slower first visit.
const unpractised = await warmUp(respond);
if (unpractised.length > 0) console.warn("[warm-up] not drawn:", unpractised.join(", "));

export default {
  fetch: (request, bindings, ctx) => sharingRoundTrips(() => respond(request, bindings, ctx)),

  /**
   * Daily analytics rollup (plan M4), scheduled by `[triggers]` in
   * wrangler.toml. Attributes the movement in the cumulative counters to a UTC
   * day, so the dashboard can answer "how did this week go?".
   *
   * Safe to re-run: the cursor only advances by what it attributed, so a retry
   * after a partial failure cannot double count a view.
   */
  async scheduled(_event, env, _ctx) {
    const db = getDb(withDatabase(env));
    const summary = await runDailyRollup(db);
    console.log(
      `[rollup] ${summary.day}: ${summary.products} products moved, ` +
        `${summary.views} views, ${summary.waClicks} WhatsApp clicks`,
    );

    // Retention is enforced by the job, not by trust: the search-zero log keeps
    // thirty days and this is the only thing that deletes from it.
    try {
      const pruned = await purgeOldSearches(db);
      console.log(`[search-log] kept the last ${pruned} days`);
    } catch (err) {
      console.error("[search-log] purge failed:", err);
    }

    // Dropshipping is paused for the live shop (.github/workflows/dropship-sync.yml),
    // so only a Worker on its own D1 database, never production's Turso, imports.
    if (!env.TURSO_DATABASE_URL) {
      try {
        const syncRes = await runAfkitDropshippingSync(db);
        console.log(`[dropshipping] Synced ${syncRes.synced} items from afkit.ng`);
      } catch (err) {
        console.error("[dropshipping] Sync failed:", err);
      }
    }

    // The server-sent channel outbox (KingsChat today; the `channel` column
    // generalises it). One pass per day is the right cadence: a vendor's
    // notification is not a missed call, and the row's retry bounds absorb
    // the daily gap. A failed pass leaves rows pending; the next day's
    // drain continues, and the recoverable-age guard requeues any row a
    // crashed pass left stuck in `sending`.
    try {
      const drained = await drainAllOutboxes(db);
      console.log(
        `[outbox] ` +
          drained
            .map((s) => `${s.channel}: ${s.sent} sent, ${s.failed} failed, ${s.examined} examined`)
            .join("; "),
      );
    } catch (err) {
      console.error("[outbox] drain failed:", err);
    }
  },
} satisfies ExportedHandler<CloudflareEnvironment>;
