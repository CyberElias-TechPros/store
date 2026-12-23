import { and, eq, gte } from "drizzle-orm";
import { Hono } from "hono";
import { getDb, type Database } from "~/lib/db";
import { enquiries } from "~/lib/db/schema";
import { fail, ok } from "~/lib/http";
import { enqueueEnquiryForStore } from "~/modules/channels/outbox";
import { notifyStoreOwner } from "~/modules/notifications/service";
import { getPublishedProductById } from "~/modules/storefront/service";

/** Long enough for a retry, short enough that an old link cannot ring a bell. */
const ANNOUNCE_WINDOW_MS = 10 * 60 * 1000;

/**
 * Tell the seller about a WhatsApp enquiry that was just counted: one durable
 * notification (in-app + email + push, subject to the owner's preferences) and,
 * for a store that opted into KingsChat, one outbox row for the drain.
 *
 * Never throws, and does nothing the second time for the same enquiry.
 */
export async function announceEnquiry(
  db: Database,
  env: unknown,
  key: string,
  origin: string,
): Promise<void> {
  try {
    const [enquiry] = await db
      .select({ id: enquiries.id, productId: enquiries.productId, storeId: enquiries.storeId })
      .from(enquiries)
      .where(
        and(
          eq(enquiries.token, key),
          eq(enquiries.channel, "whatsapp"),
          gte(enquiries.createdAt, new Date(Date.now() - ANNOUNCE_WINDOW_MS)),
        ),
      )
      .limit(1);
    if (!enquiry?.productId || !enquiry.storeId) return;
    const product = await getPublishedProductById(db, enquiry.productId);
    if (!product) return;

    const notified = await notifyStoreOwner(db, env, enquiry.storeId, {
      kind: "enquiry",
      title: `New enquiry: ${product.productName}`,
      body: "Someone opened a chat about this listing. Reply while it is fresh.",
      href: "/dashboard/requests",
      dedupeKey: `enquiry:${key}`,
      origin,
    });
    if (!notified.some((result) => result.created)) return;
    await enqueueEnquiryForStore(db, enquiry.storeId, {
      id: enquiry.id,
      body: `${product.productName}: a new enquiry just landed on ${new URL(origin).hostname}.`,
    });
  } catch (err) {
    console.error("enquiry announcement failed", err);
  }
}

/**
 * How the edge Worker (`workers/edge/`) hands over the alert: it counts the tap,
 * but the email and push credentials stay here.
 *
 * No secret is needed. The key contains a signature only this server can mint,
 * it must match an enquiry stored in the last few minutes, and announcing the
 * same one again does nothing.
 */
export const announceRoutes = new Hono<{ Bindings: CloudflareEnvironment }>().post(
  "/enquiries/announce",
  async (c) => {
    const body = (await c.req.json().catch(() => null)) as { key?: unknown } | null;
    if (typeof body?.key !== "string" || body.key.length > 200) {
      return c.json(fail("VALIDATION_ERROR", "Invalid enquiry."), 400);
    }
    await announceEnquiry(getDb(c.env), c.env, body.key, new URL(c.req.url).origin);
    c.header("Cache-Control", "no-store");
    return c.json(ok({}));
  },
);
