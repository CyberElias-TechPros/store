/**
 * Vercel CDN caching for public pages, and the purge that keeps it honest.
 *
 * Rendering a storefront page costs 13–27 ms of Active CPU, and before this
 * module every visit, crawler hit and client navigation paid it. Everything in
 * here exists to pay it once per page per change instead.
 *
 * The rule the site used to enforce by never caching still holds: **a hidden
 * listing leaves the public routes at once.** It holds because the cached copy
 * is *deleted* (not marked stale) before the response to the write that hid it
 * is returned, not because the copy is short-lived.
 *
 * Three design choices worth knowing before changing this file:
 *
 * - **One tag.** Every page carries `catalogue`, and any public write drops all
 *   of them. A listing appears on its own page, its shop, its category, its
 *   city, the homepage, search and the "related" rail of its siblings, plus the
 *   counts in every header. Per-listing tags would have to name all of those,
 *   and the one someone forgets is a hidden product that stays up.
 * - **Writes are detected at the database, not in the routes.** The Turso shim
 *   reports every statement it runs, so a new route, a cron or a webhook cannot
 *   forget to purge. Unknown tables purge: the list below is of tables that are
 *   known *not* to appear on a public page.
 * - **`MAX_AGE` is the backstop**, for a purge that fails and for a write made
 *   outside this app (a manual Turso edit, the migration workflow).
 *
 * Only `server/app.ts` uses this. The Cloudflare Worker and local dev never
 * emit these headers. `PUBLIC_CDN_CACHE=off` turns the whole thing off without
 * a code change.
 */
import { dangerouslyDeleteByTag } from "@vercel/functions";

export const CATALOGUE_TAG = "catalogue";

/** Seconds a page may be served if its purge never happens. */
const MAX_AGE = 3600;

/** The request board drops entries as they expire, which is not a write. */
const REQUEST_BOARD_MAX_AGE = 300;

/** Pages whose HTML is the same for every visitor. Anything not listed is not cached. */
const PUBLIC_PAGES = [
  /^\/$/,
  /^\/(?:search|guides|requests|how-it-works|download)$/,
  /^\/(?:buyer-safety|merchant-rules|privacy|prohibited-items|terms)$/,
  /^\/(?:product|store|category|city|guides)\/[^/]+$/,
  /^\/verify\/(?!app$)[^/]+$/,
  // The Android app's public reads. A signed-in app sends `Authorization`,
  // which the CDN never caches.
  /^\/api\/v1\/mobile\/(?:bootstrap|products)$/,
  /^\/api\/v1\/mobile\/(?:products|stores|cities)\/[^/]+$/,
  /^\/api\/v1\/categories$/,
];

/**
 * Vulnerability scanners. They ask for hundreds of distinct paths, so a cached
 * 404 does not help; answering before the database and React do anything does.
 */
const PROBE =
  /\.(?:php\d?|aspx?|jsp|cgi|env|sql|bak)$|^\/(?:wp-|\.git\/|\.env|cgi-bin\/|phpmyadmin)/i;

export function isScannerProbe(pathname: string): boolean {
  return PROBE.test(pathname);
}

/** `/product/x.data` and `/_.data` are the same page as `/product/x` and `/`. */
function pagePath(pathname: string): string {
  const path = pathname.replace(/\/_\.data$/, "/").replace(/\.data$/, "");
  return path.length > 1 ? path.replace(/\/$/, "") : path;
}

export function isCacheableRequest(request: Request, url: URL): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  if (request.headers.has("Authorization")) return false;
  const path = pagePath(url.pathname);
  // A typed search is logged so sellers can see what shoppers failed to find.
  // Serving it from cache would silently stop counting repeat demand.
  if ((path === "/search" || path === "/api/v1/mobile/products") && url.searchParams.get("q")) {
    return false;
  }
  return PUBLIC_PAGES.some((pattern) => pattern.test(path));
}

/** Add the CDN headers to a finished response, or return it untouched. */
export function withPublicCache(request: Request, url: URL, response: Response): Response {
  if (process.env.PUBLIC_CDN_CACHE === "off") return response;
  if (response.headers.has("Set-Cookie")) return response;

  // React Router's route list: asked for by every new visitor on every page,
  // fixed for the life of a deployment. It is already marked immutable, but the
  // CDN only acts on its own header.
  if (url.pathname === "/__manifest" && response.status === 200) {
    const headers = new Headers(response.headers);
    headers.set("Vercel-CDN-Cache-Control", "max-age=31536000");
    return new Response(response.body, { status: 200, headers });
  }

  const existing = response.headers.get("Cache-Control") ?? "";
  // Sitemaps, llms.txt and friends choose their own lifetime. They still list
  // the catalogue, so they still go when it changes.
  const ownsPolicy = existing.includes("s-maxage");
  if (!ownsPolicy) {
    if (existing || !isCacheableRequest(request, url)) return response;
    if (response.status !== 200 && response.status !== 404) return response;
  }

  const headers = new Headers(response.headers);
  headers.set("Vercel-Cache-Tag", CATALOGUE_TAG);
  if (!ownsPolicy) {
    const maxAge = pagePath(url.pathname) === "/requests" ? REQUEST_BOARD_MAX_AGE : MAX_AGE;
    // Browsers always revalidate, so a purge reaches people who have the page open.
    headers.set("Cache-Control", "public, max-age=0, must-revalidate");
    headers.set("Vercel-CDN-Cache-Control", `max-age=${maxAge}`);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Tables that never reach a cached page. `reports` is here on purpose as well:
 * anyone can file one, and it changes nothing public until a moderator acts.
 */
const PRIVATE_TABLES = new Set([
  "audit_logs",
  "bookings",
  "customers",
  "d1_migrations",
  "d1_seeds",
  "daily_stats",
  "enquiries",
  "fcm_tokens",
  "kingschat_outbox",
  "magic_links",
  "notifications",
  "payment_transactions",
  "points_ledger",
  "receipts",
  "reports",
  "saved_items",
  "search_queries",
  "stats_cursors",
  "user_sessions",
]);

const WRITE =
  /^\s*(?:insert\s+(?:or\s+\w+\s+)?into|replace\s+into|update(?:\s+or\s+\w+)?|delete\s+from)\s+["`]?(\w+)/i;
/** The view and chat counters, which move constantly and are not worth a purge. */
const COUNTER = /^\s*update\s+"\w+"\s+set\s+"(?:view_count|wa_clicks)"\s*=\s*[^,]+?\s+where\b/i;

export function changesPublicPages(sql: string): boolean {
  const table = WRITE.exec(sql)?.[1]?.toLowerCase();
  if (!table) return /^\s*with\b[\s\S]*\b(?:insert\s+into|update|delete\s+from)\b/i.test(sql);
  return !PRIVATE_TABLES.has(table) && !COUNTER.test(sql);
}

let dirty = false;
let purging: Promise<void> = Promise.resolve();

/** Called by the database shim after each statement succeeds. */
export function noteStatement(sql: string): void {
  if (!dirty && changesPublicPages(sql)) dirty = true;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function purge(): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await dangerouslyDeleteByTag(CATALOGUE_TAG);
      return;
    } catch (error) {
      if (attempt === 3) {
        // The write itself succeeded, so failing the request would be a lie.
        // Pages catch up within MAX_AGE.
        console.error(JSON.stringify({ event: "cdn_purge_failed", error: String(error) }));
        return;
      }
      await wait(200 * attempt);
    }
  }
}

/**
 * Drop cached pages if anything public changed. Awaited before the response to
 * the write goes out, so whoever made the change sees it on their next click.
 *
 * `defer` runs a second purge shortly after. A page that started rendering just
 * before the write can finish just after the first purge and store the old
 * version; the second one clears it.
 */
export async function flushPurge(defer: (work: Promise<unknown>) => void): Promise<void> {
  if (dirty) {
    dirty = false;
    purging = purge();
    defer(purging.then(() => wait(3000)).then(purge));
  }
  // Also wait for a purge another request on this instance started: it may have
  // picked up this request's write.
  await purging;
}
