import { Hono } from "hono";
import { z } from "zod";
import { getDb } from "~/lib/db";
import { fail, ok } from "~/lib/http";
import { sessionTokenFromRequest } from "~/modules/auth/guards";
import { getUserForSession } from "~/modules/auth/session";
import { getReviewEligibility, readEnquiryCookie } from "~/modules/reviews/service";
import { isBot } from "./analytics";
import { bumpProductView, bumpStoreView } from "./service";

const visitSchema = z.object({
  type: z.enum(["product", "store"]),
  id: z.uuid(),
  /** False when the shopper arrived by in-app navigation, which is not counted. */
  count: z.boolean(),
});

/**
 * What a product or store page needs to know about *this* visitor.
 *
 * The page itself is the same for everyone so the CDN can hold it; the two
 * things that are not — counting the visit, and whether this browser may
 * review the product — are asked for here once the page is on screen. A
 * crawler that never runs JavaScript costs nothing at all.
 */
export const viewRoutes = new Hono<{ Bindings: CloudflareEnvironment }>().post(
  "/visits",
  async (c) => {
    const parsed = visitSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(fail("VALIDATION_ERROR", "Invalid visit."), 400);
    const { type, id, count } = parsed.data;
    const db = getDb(c.env);

    if (count && !isBot(c.req.header("User-Agent"))) {
      await (type === "product" ? bumpProductView(db, id) : bumpStoreView(db, id));
    }

    let reviewEligibility = null;
    if (type === "product") {
      const cookieProductIds = readEnquiryCookie(c.req.header("cookie"));
      const token = sessionTokenFromRequest(c.req.raw);
      // An anonymous browser that never messaged this seller cannot review, and
      // the page already assumes that, so there is nothing to look up.
      if (token || cookieProductIds.includes(id)) {
        const user = await getUserForSession(db, token);
        reviewEligibility = await getReviewEligibility(db, id, {
          userId: user?.id ?? null,
          cookieProductIds,
        });
      }
    }

    c.header("Cache-Control", "no-store");
    return c.json(ok({ reviewEligibility }));
  },
);
