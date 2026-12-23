/**
 * Reuses the HTML of a public page while the data behind it is the same.
 *
 * Drawing a page in React costs more CPU than fetching its data, and Cloudflare's
 * free plan allows a request 10 ms. So the data is still read from the database
 * for every visit, and only the drawing is skipped.
 *
 * The data *is* the key. A hidden listing, a new price or an extra review
 * changes it, so the old HTML can no longer be found. That is why nothing here
 * needs purging, unlike `public-cache.ts`, which skips the database as well.
 *
 * It only holds if a page draws nothing but its loader data. The two exceptions
 * are in the key: the build, and the day (the footer prints the year). A
 * counter that rises on every visit must stay out of a public loader's data, or
 * no two visits would match.
 */
import type { EntryContext } from "react-router";
import { isPublicPage, pagePath } from "./public-pages";

/** About 6 MB of pages: a Worker has 128 MB, Render's free server 512 MB. */
const MAX_PAGES = 60;
const MAX_AGE_SECONDS = 86_400;

/** Added to links by the apps they are shared in. No page reads them. */
const TRACKING = /^(?:utm_.+|fbclid|gclid|igshid|mibextid)$/;

const drawn = new Map<string, Uint8Array>();

/** Cloudflare's own cache, shared by the Workers in one place. Absent on Node. */
function sharedCache(): Cache | undefined {
  return (globalThis.caches as (CacheStorage & { default?: Cache }) | undefined)?.default;
}

/** Identifies the HTML, or null when this page must be drawn for this visitor. */
export async function drawnPageKey(
  request: Request,
  status: number,
  context: EntryContext,
): Promise<string | null> {
  if (request.method !== "GET" || status !== 200) return null;
  const url = new URL(request.url);
  if (!isPublicPage(pagePath(url.pathname))) return null;
  const { loaderData, actionData, errors } = context.staticHandlerContext;
  if (actionData || errors) return null;

  for (const name of [...url.searchParams.keys()]) {
    if (TRACKING.test(name)) url.searchParams.delete(name);
  }
  const today = new Date().toISOString().slice(0, 10);
  const everythingDrawn = JSON.stringify([context.manifest.version, today, url.href, loaderData]);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(everythingDrawn));
  const name = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0"));
  return `${url.origin}/__drawn/${name.join("")}`;
}

export async function findDrawnPage(key: string): Promise<BodyInit | null> {
  const page = drawn.get(key);
  if (page) {
    // Back of the queue: the page dropped first is the one not asked for.
    drawn.delete(key);
    drawn.set(key, page);
    return page as BodyInit;
  }
  try {
    const shared = await sharedCache()?.match(key);
    if (!shared) return null;
    const body = new Uint8Array(await shared.arrayBuffer());
    remember(key, body);
    return body as BodyInit;
  } catch {
    // Never worth failing a page for: it can always be drawn.
    return null;
  }
}

/** Keeps a finished page. The promise is for `waitUntil`; it never rejects. */
export async function keepDrawnPage(key: string, body: Uint8Array): Promise<void> {
  remember(key, body);
  try {
    await sharedCache()?.put(
      key,
      new Response(body as BodyInit, {
        headers: { "Cache-Control": `public, max-age=${MAX_AGE_SECONDS}` },
      }),
    );
  } catch (error) {
    console.error("[drawn-pages] could not keep a page:", error);
  }
}

function remember(key: string, body: Uint8Array): void {
  drawn.set(key, body);
  const oldest = drawn.size > MAX_PAGES ? drawn.keys().next().value : undefined;
  if (oldest) drawn.delete(oldest);
}

export function forgetDrawnPages(): void {
  drawn.clear();
}
