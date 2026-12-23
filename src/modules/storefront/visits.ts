import type { Database } from "~/lib/db";
import { sessionTokenFromRequest } from "~/modules/auth/guards";
import { getUserForSession } from "~/modules/auth/session";
import { getReviewEligibility, readEnquiryCookie } from "~/modules/reviews/service";
import { isBot } from "./analytics";
import { bumpProductView, bumpStoreView } from "./service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Visit = {
  type: "product" | "store";
  id: string;
  /** False when the shopper arrived by in-app navigation, which is not counted. */
  count: boolean;
};

export function parseVisit(body: unknown): Visit | null {
  const { type, id, count } = (body ?? {}) as Record<string, unknown>;
  if (type !== "product" && type !== "store") return null;
  if (typeof id !== "string" || !UUID.test(id) || typeof count !== "boolean") return null;
  return { type, id, count };
}

/**
 * What a product or store page needs to know about *this* visitor.
 *
 * The page itself is the same for everyone so the CDN can hold it; the two
 * things that are not — counting the visit, and whether this browser may
 * review the product — are asked for here once the page is on screen. A
 * crawler that never runs JavaScript costs nothing at all.
 *
 * Shared by the API route and the edge Worker (`workers/edge/`), which answers
 * it in production. No Hono or zod here: the Worker's free plan allows 10 ms of
 * CPU per request.
 */
export async function recordVisit(db: Database, request: Request, visit: Visit) {
  const { type, id, count } = visit;
  if (count && !isBot(request.headers.get("User-Agent"))) {
    await (type === "product" ? bumpProductView(db, id) : bumpStoreView(db, id));
  }
  if (type !== "product") return { reviewEligibility: null };

  const cookieProductIds = readEnquiryCookie(request.headers.get("cookie"));
  const token = sessionTokenFromRequest(request);
  // An anonymous browser that never messaged this seller cannot review, and
  // the page already assumes that, so there is nothing to look up.
  if (!token && !cookieProductIds.includes(id)) return { reviewEligibility: null };
  const user = await getUserForSession(db, token);
  return {
    reviewEligibility: await getReviewEligibility(db, id, {
      userId: user?.id ?? null,
      cookieProductIds,
    }),
  };
}
