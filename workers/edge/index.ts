/**
 * The edge Worker: view counts and WhatsApp taps, off Vercel.
 *
 * Cloudflare already sits in front of `bizz.name.ng`. This Worker is attached to
 * exactly two paths there (see `wrangler.toml` beside this file) and answers them
 * with the same code the site uses. Everything else goes to Vercel untouched.
 *
 * **When in doubt it steps aside.** A missing secret, a slow database, a link it
 * cannot verify: the request goes on to Vercel, which answers as if this Worker
 * did not exist. So deploying it wrong costs the saving, never an enquiry.
 *
 * Not to be confused with `workers/app.ts`, the whole app on Cloudflare (staging).
 * Set-up, checks and removal: `docs/edge-worker.md`.
 */
import { and, eq, sql } from "drizzle-orm";
import { enquiries, products, stores } from "~/lib/db/schema";
import { formatMoney } from "~/lib/domain/money";
import { ok } from "~/lib/http";
import { openWhatsAppChat } from "~/modules/enquiries/open-chat";
import { withSecurityHeaders } from "~/modules/security/apply-headers";
import { PUBLISHED } from "~/modules/storefront/service";
import { parseVisit, recordVisit } from "~/modules/storefront/visits";
import { openTurso } from "../turso";

export type EdgeEnv = {
  TURSO_DATABASE_URL?: string;
  TURSO_AUTH_TOKEN?: string;
  /** Must match Vercel's. Without it only views are handled here. */
  TOKEN_SIGNING_KEY?: string;
};

const CHAT_PATH = "/go/whatsapp/";

// The free plan allows a request 10 ms of CPU, but does not bill loading the
// Worker to one. So do the slow first-time work here: the first price formatted
// costs about 10 ms, and the first queries built about 5. Nothing is sent.
formatMoney(0, "NGN");
warmQueries();

export default {
  async fetch(request: Request, env: EdgeEnv, ctx: ExecutionContext): Promise<Response> {
    // A last resort for anything thrown outside the `try` below.
    ctx.passThroughOnException();
    // Vercel needs the body if this fails after reading it.
    const forVercel = request.clone();
    try {
      const response = await answer(request, env, ctx);
      if (response) {
        response.headers.set("X-Bizz-Edge", "1");
        return withSecurityHeaders(response, new URL(request.url), true);
      }
    } catch (error) {
      console.error(JSON.stringify({ event: "edge_fallback", error: String(error) }));
    }
    return fetch(forVercel as Request, { redirect: "manual" });
  },
};

function warmQueries(): void {
  const db = openTurso("https://unused.invalid", "");
  const id = "warm-up";
  db.select({ id: products.id, storeId: stores.id })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .where(and(eq(products.id, id), PUBLISHED))
    .limit(1)
    .toSQL();
  db.insert(enquiries)
    .values({ id, token: id, productId: id, storeId: id, channel: "whatsapp" })
    .onConflictDoNothing({ target: enquiries.token })
    .returning({ id: enquiries.id })
    .toSQL();
  db.update(products)
    .set({ waClicks: sql`${products.waClicks} + 1` })
    .where(eq(products.id, id))
    .toSQL();
}

/** Null means "not mine": let Vercel answer. */
async function answer(
  request: Request,
  env: EdgeEnv,
  ctx: ExecutionContext,
): Promise<Response | null> {
  const { TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, TOKEN_SIGNING_KEY } = env;
  if (!TURSO_DATABASE_URL || !TURSO_AUTH_TOKEN) return null;
  const { pathname, origin } = new URL(request.url);

  if (request.method === "POST" && pathname === "/api/v1/visits") {
    const visit = parseVisit(await request.json().catch(() => null));
    if (!visit) return null;
    const db = openTurso(TURSO_DATABASE_URL, TURSO_AUTH_TOKEN);
    return Response.json(ok(await recordVisit(db, request, visit)), {
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (request.method === "GET" && pathname.startsWith(CHAT_PATH) && TOKEN_SIGNING_KEY) {
    const db = openTurso(TURSO_DATABASE_URL, TURSO_AUTH_TOKEN);
    const token = decodeURIComponent(pathname.slice(CHAT_PATH.length));
    return openWhatsAppChat(db, request, token, TOKEN_SIGNING_KEY, (key) =>
      ctx.waitUntil(announce(origin, key)),
    );
  }

  return null;
}

/** Ask Vercel to alert the seller. A repeat is harmless, so a failure is worth one retry. */
async function announce(origin: string, key: string): Promise<void> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await fetch(`${origin}/api/v1/enquiries/announce`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key }),
      });
      if (response.ok) return;
      console.error(JSON.stringify({ event: "announce_failed", status: response.status }));
    } catch (error) {
      console.error(JSON.stringify({ event: "announce_failed", error: String(error) }));
    }
  }
}
