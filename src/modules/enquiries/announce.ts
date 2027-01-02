import { and, eq, gte } from "drizzle-orm";
import { Hono } from "hono";
import { getDb, type Database } from "~/lib/db";
import { enquiries, stores } from "~/lib/db/schema";
import { fail, ok } from "~/lib/http";
import { enqueueEnquiryForStore } from "~/modules/channels/outbox";
import { notifyStoreOwner } from "~/modules/notifications/service";
import { getPublishedProductById } from "~/modules/storefront/service";
import { readFlag } from "~/modules/platform/flags";
import { renderEnquiryAlert, smsSender, type SmsEnv } from "~/modules/notifications/sms";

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
      .select({
        id: enquiries.id,
        productId: enquiries.productId,
        storeId: enquiries.storeId,
        buyerPhone: enquiries.buyerPhone,
        buyerName: enquiries.buyerName,
      })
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

    const contactHint = enquiry.buyerPhone
      ? ` Buyer left ${enquiry.buyerName ? `${enquiry.buyerName} · ` : ""}${enquiry.buyerPhone} — you can call them back from your inbox.`
      : "";
    const notified = await notifyStoreOwner(db, env, enquiry.storeId, {
      kind: "enquiry",
      title: `New enquiry: ${product.productName}`,
      body: `Someone opened a chat about this listing. Reply while it is fresh.${contactHint}`,
      href: "/dashboard/requests",
      dedupeKey: `enquiry:${key}`,
      origin,
    });
    if (!notified.some((result) => result.created)) return;

    // SMS, only when the admin has switched it on *and* a sender is configured.
    // Two conditions because they fail differently: the flag says the product
    // wants to send one, and the credentials say one can be sent. A flag on
    // with no credentials sends nothing and says nothing — silently pretending
    // to text a vendor is worse than not offering it, and silently billing is
    // worse still.
    if (await readFlag(db, "sms_alerts")) {
      // `notify` takes `unknown` and narrows inside; the SMS path needs the
      // same narrowing, so read the two credentials it cares about off the
      // same untyped env rather than widening the signature for one caller.
      const sender = smsSender({
        TERMII_API_KEY: (env as SmsEnv | null)?.TERMII_API_KEY,
        TERMII_SENDER_ID: (env as SmsEnv | null)?.TERMII_SENDER_ID,
      });
      if (sender) {
        const [store] = await db
          .select({ whatsappE164: stores.whatsappE164, title: stores.title })
          .from(stores)
          .where(eq(stores.id, enquiry.storeId))
          .limit(1);
        if (store?.whatsappE164) {
          // Best effort: a failed SMS must never break the enquiry that
          // triggered it, and the in-app row is the durable record anyway.
          await sender
            .send({
              to: store.whatsappE164,
              text: renderEnquiryAlert({
                vendorName: store.title,
                productName: product.productName,
                url: `${origin}/dashboard/requests`,
              }),
            })
            .catch(() => false);
        }
      }
    }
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
