import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { merchants, stores } from "~/lib/db/schema";
import { getDb } from "~/lib/db";
import { getUserForSession, parseSessionCookie } from "~/modules/auth/session";
import { BOOST_SPECS, PLANS, POINT_PACKS, POINT_REWARDS, type BoostKind } from "./plans";
import { createCampaign, listCampaignsForStore, setCampaignStatus } from "./sponsored";
import { buyTopSlot } from "./top-placements";
import { requireOwnedProduct } from "~/modules/products/service";
import {
  applyReferralCode,
  boostProduct,
  bumpProduct,
  claimDailyCheckin,
  getPointsSummary,
} from "./points";
import {
  initializePaystackPayment,
  settlePaystackTransaction,
  type PaystackCharge,
  verifyPaystackSignature,
} from "./paystack";

export const monetizationRoutes = new Hono<{ Bindings: CloudflareEnvironment }>();

/**
 * Read the Paystack key off the request env.
 *
 * The three casts this replaces (`c.env as unknown as Record<…>`) were both
 * unchecked and inconsistent with the rest of the codebase: every other module
 * reads `c.env.SOMETHING` with the `CloudflareEnvironment` type that
 * `src/types/env.d.ts` merges into `Env`. Casting to an index signature defeats
 * that typing and hides a missing field from the compiler.
 *
 * It also mattered at runtime. On Vercel, `env` is the allowlist built in
 * `server/env.ts`; on Cloudflare it is the Worker bindings. Both carry the key
 * when it is configured, but the cast made it impossible to tell from the code
 * whether the key was reachable at all — and a payment that initialises and then
 * never settles is the worst possible failure for this feature.
 */
function paystackKey(env: CloudflareEnvironment): string | null {
  const key = env.PAYSTACK_SECRET_KEY?.trim();
  return key ? key : null;
}

async function getAuthUser(c: {
  req: { header: (n: string) => string | undefined };
  env: CloudflareEnvironment;
}) {
  const auth = c.req.header("Authorization");
  const bearer = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : null;
  const token = bearer ?? parseSessionCookie(c.req.header("Cookie"));
  if (!token) return null;
  const user = await getUserForSession(getDb(c.env), token);
  if (!user) return null;
  return { userId: user.id, email: user.email };
}

monetizationRoutes.get("/plans", (c) => {
  return c.json({
    success: true,
    data: {
      plans: Object.values(PLANS),
      pointPacks: POINT_PACKS,
      boosts: Object.values(BOOST_SPECS),
      rewards: { ...POINT_REWARDS, REWARDED_AD: 0 },
    },
  });
});

monetizationRoutes.get("/summary", async (c) => {
  const user = await getAuthUser(c);
  if (!user)
    return c.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      401,
    );
  const summary = await getPointsSummary(c.env.DB, user.userId);
  return c.json({ success: true, data: summary });
});

monetizationRoutes.post("/claim-daily", async (c) => {
  const user = await getAuthUser(c);
  if (!user)
    return c.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      401,
    );
  const result = await claimDailyCheckin(c.env.DB, user.userId);
  return c.json({ success: true, data: result });
});

// Old Android builds still call this URL. A client-side ad event is not
// proof of completion; never issue spendable points until signed SSV exists.
monetizationRoutes.post("/reward-ad", (c) =>
  c.json(
    {
      success: false,
      error: {
        code: "REWARDED_AD_UNAVAILABLE",
        message: "Ad rewards are not available right now.",
      },
    },
    410,
  ),
);

monetizationRoutes.post("/referral", async (c) => {
  const user = await getAuthUser(c);
  if (!user)
    return c.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      401,
    );
  const body = (await c.req.json().catch(() => ({}))) as { code?: string };
  const res = await applyReferralCode(
    c.env.DB,
    user.userId,
    typeof body?.code === "string" ? body.code : "",
  );
  if (!res.ok)
    return c.json({ success: false, error: { code: "REFERRAL_ERROR", message: res.error } }, 400);
  return c.json({ success: true, data: res });
});

monetizationRoutes.post("/boost", async (c) => {
  const user = await getAuthUser(c);
  if (!user)
    return c.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      401,
    );
  const body = (await c.req.json().catch(() => ({}))) as {
    productId?: string;
    kind?: BoostKind;
    autoRenew?: boolean;
  };
  const kind = body?.kind;
  if (
    typeof body?.productId !== "string" ||
    !body.productId ||
    (kind !== "featured" && kind !== "city_pin" && kind !== "top")
  ) {
    return c.json(
      {
        success: false,
        error: { code: "INVALID_INPUT", message: "productId and kind are required" },
      },
      400,
    );
  }
  // A TOP slot is not an ordinary boost: it is a position, and there are only
  // `TOP_SLOTS_PER_CATEGORY` of them in a category. The slot is bought first,
  // so a sold-out category is refused before any points move — a vendor who is
  // told "all slots taken" must not have been charged for the attempt.
  if (kind === "top") {
    let product: { id: string; storeId: string; categoryId: string | null };
    try {
      // The same ownership check a single edit uses: a TOP slot is bought
      // against one listing, and a vendor cannot buy one for someone else's.
      const owned = await requireOwnedProduct(getDb(c.env), user.userId, body.productId);
      product = {
        id: owned.id,
        storeId: owned.storeId,
        categoryId: owned.categoryId,
      };
    } catch {
      return c.json(
        {
          success: false,
          error: { code: "NOT_FOUND", message: "That listing is not yours." },
        },
        404,
      );
    }
    if (!product.categoryId) {
      return c.json(
        {
          success: false,
          error: {
            code: "BOOST_ERROR",
            message: "Categorise this listing first — a TOP slot is a position inside a category.",
          },
        },
        400,
      );
    }
    // `buyTopSlot` reads and writes through Drizzle, and this route holds the
    // raw D1 binding. `getDb` is what every other route uses to get one, and
    // it is the same object the points ledger writes through.
    const slot = await buyTopSlot(getDb(c.env), {
      productId: product.id,
      storeId: product.storeId,
      categoryId: product.categoryId,
    });
    if (!slot.ok) {
      return c.json({ success: false, error: { code: "BOOST_ERROR", message: slot.reason } }, 409);
    }
  }

  // Auto-renew is opt-in and defaults off: a vendor who buys one day of
  // visibility should get one day, and only a vendor who asks for the ladder
  // should be charged for it.
  const res = await boostProduct(c.env.DB, user.userId, body.productId, kind, {
    autoRenew: body.autoRenew === true,
  });
  if (!res.ok)
    return c.json({ success: false, error: { code: "BOOST_ERROR", message: res.error } }, 400);
  return c.json({ success: true, data: res });
});

/**
 * Bump a listing — refresh it to the top of the "newest" sort.
 *
 * The monetisation mechanic Jiji built its business on, in miniature: their
 * tiers re-sort an ad every 48 hours up to every 2 hours, and sellers pay for
 * the interval. Free once a week per listing, points beyond that, and never
 * more than once an hour (see `BUMP_SPEC`).
 */
monetizationRoutes.post("/bump", async (c) => {
  const user = await getAuthUser(c);
  if (!user)
    return c.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      401,
    );
  const body = (await c.req.json().catch(() => ({}))) as { productId?: string };
  if (typeof body?.productId !== "string" || !body.productId) {
    return c.json(
      { success: false, error: { code: "INVALID_INPUT", message: "productId is required" } },
      400,
    );
  }
  const res = await bumpProduct(c.env.DB, user.userId, body.productId);
  if (!res.ok)
    return c.json({ success: false, error: { code: "BUMP_ERROR", message: res.error } }, 400);
  return c.json({ success: true, data: res });
});

monetizationRoutes.post("/paystack/initialize", async (c) => {
  const user = await getAuthUser(c);
  if (!user)
    return c.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      401,
    );
  const secretKey = paystackKey(c.env);
  if (!secretKey) {
    return c.json(
      { success: false, error: { code: "NOT_CONFIGURED", message: "Paystack is not configured" } },
      503,
    );
  }
  const body = (await c.req.json().catch(() => ({}))) as {
    kind?: "points" | "plan";
    itemId?: string;
    callbackUrl?: string;
  };
  if (!body.kind || !body.itemId) {
    return c.json(
      { success: false, error: { code: "INVALID_INPUT", message: "kind and itemId are required" } },
      400,
    );
  }
  const store = await c.env.DB.prepare("SELECT id FROM stores WHERE user_id = ? LIMIT 1")
    .bind(user.userId)
    .first<{ id: string }>();

  const res = await initializePaystackPayment({
    secretKey,
    db: c.env.DB,
    userId: user.userId,
    email: user.email,
    storeId: store?.id ?? null,
    kind: body.kind,
    itemId: body.itemId,
    callbackUrl: body.callbackUrl ?? "https://bizz.name.ng/dashboard",
  });
  if (!res.ok)
    return c.json({ success: false, error: { code: "PAYSTACK_ERROR", message: res.error } }, 400);
  return c.json({ success: true, data: res });
});

monetizationRoutes.get("/paystack/verify", async (c) => {
  const user = await getAuthUser(c);
  if (!user)
    return c.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      401,
    );
  const reference = c.req.query("reference")?.trim();
  if (!reference) {
    return c.json(
      { success: false, error: { code: "INVALID_INPUT", message: "reference is required" } },
      400,
    );
  }
  const secretKey = paystackKey(c.env);
  if (!secretKey) {
    return c.json(
      { success: false, error: { code: "NOT_CONFIGURED", message: "Paystack is not configured" } },
      503,
    );
  }
  const res = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    {
      headers: { Authorization: `Bearer ${secretKey}` },
    },
  );
  const json = (await res.json().catch(() => null)) as {
    status?: boolean;
    data?: PaystackCharge;
  } | null;
  if (
    !res.ok ||
    !json?.status ||
    json.data?.status !== "success" ||
    json.data.reference !== reference
  ) {
    return c.json(
      { success: false, error: { code: "PAYMENT_NOT_VERIFIED", message: "Payment not completed" } },
      400,
    );
  }
  const settled = await settlePaystackTransaction(c.env.DB, json.data, user.userId);
  if (!settled.ok)
    return c.json({ success: false, error: { code: "SETTLE_ERROR", message: settled.error } }, 400);
  return c.json({ success: true, data: settled });
});

monetizationRoutes.post("/paystack/webhook", async (c) => {
  const secretKey = paystackKey(c.env);
  if (!secretKey) return c.text("Not configured", 503);

  const rawBody = await c.req.text();
  const sig = c.req.header("x-paystack-signature") ?? null;
  const valid = await verifyPaystackSignature(secretKey, rawBody, sig);
  if (!valid) return c.text("Invalid signature", 401);

  let event: { event?: string; data?: PaystackCharge } | null;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return c.text("Invalid event", 400);
  }
  if (event?.event === "charge.success") {
    const settlement = await settlePaystackTransaction(c.env.DB, event.data ?? {});
    if (!settlement.ok) return c.text("Payment could not be settled", 422);
  }
  return c.json({ received: true });
});

/**
 * Sponsored campaigns (#37, #38).
 *
 * A campaign and its row are one record, so creating one is what puts the
 * listing above the search results. The route validates the bid and the budget
 * through `createCampaign` rather than duplicating the floors here.
 */
monetizationRoutes.get("/sponsored", async (c) => {
  const user = await getAuthUser(c);
  if (!user)
    return c.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      401,
    );
  // Every store this user owns, so a vendor with two shops sees both.
  const db = getDb(c.env);
  const ownedStores = await db
    .select({ id: stores.id })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(merchants.ownerUserId, user.userId));
  if (ownedStores.length === 0) return c.json({ success: true, data: { campaigns: [] } });
  const campaigns = (
    await Promise.all(ownedStores.map((store) => listCampaignsForStore(db, store.id)))
  ).flat();
  return c.json({ success: true, data: { campaigns } });
});

monetizationRoutes.post("/sponsored", async (c) => {
  const user = await getAuthUser(c);
  if (!user)
    return c.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      401,
    );
  const body = (await c.req.json().catch(() => null)) as {
    productId?: unknown;
    dailyBudgetMinor?: unknown;
    bidMinor?: unknown;
  } | null;
  const productId = String(body?.productId ?? "");
  const dailyBudgetMinor = Number(body?.dailyBudgetMinor);
  const bidMinor = Number(body?.bidMinor);
  if (!productId || !Number.isFinite(dailyBudgetMinor) || !Number.isFinite(bidMinor)) {
    return c.json(
      {
        success: false,
        error: { code: "INVALID_INPUT", message: "productId, budget and bid are required" },
      },
      400,
    );
  }
  const db = getDb(c.env);
  let storeId: string;
  try {
    const owned = await requireOwnedProduct(db, user.userId, productId);
    storeId = owned.storeId;
  } catch {
    return c.json(
      { success: false, error: { code: "NOT_FOUND", message: "That listing is not yours." } },
      404,
    );
  }
  const result = await createCampaign(db, { productId, storeId, dailyBudgetMinor, bidMinor });
  if (!result.ok) {
    return c.json({ success: false, error: { code: "BOOST_ERROR", message: result.reason } }, 400);
  }
  return c.json({ success: true, data: { id: result.id } }, 201);
});

monetizationRoutes.post("/sponsored/:id/status", async (c) => {
  const user = await getAuthUser(c);
  if (!user)
    return c.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      401,
    );
  const body = (await c.req.json().catch(() => null)) as { status?: unknown } | null;
  const status = body?.status === "paused" ? "paused" : "active";
  const db = getDb(c.env);
  // Ownership is checked through the campaign's store, so a vendor cannot pause
  // another shop's campaign by guessing its id.
  const ok = await setCampaignStatus(db, c.req.param("id"), status, user.userId);
  if (!ok)
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Not found" } }, 404);
  return c.json({ success: true, data: { status } });
});
