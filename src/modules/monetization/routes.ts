import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { getUserForSession, parseSessionCookie } from "~/modules/auth/session";
import { BOOST_SPECS, PLANS, POINT_PACKS, POINT_REWARDS, type BoostKind } from "./plans";
import {
  applyReferralCode,
  awardPoints,
  boostProduct,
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
      rewards: POINT_REWARDS,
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

monetizationRoutes.post("/reward-ad", async (c) => {
  const user = await getAuthUser(c);
  if (!user)
    return c.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      401,
    );
  const today = new Date().toISOString().slice(0, 10);
  const countRow = await c.env.DB.prepare(
    "SELECT COUNT(*) as cnt FROM points_ledger WHERE user_id = ? AND reason = 'rewarded_ad' AND substr(created_at, 1, 10) = ?",
  )
    .bind(user.userId, today)
    .first<{ cnt: number }>();
  if ((countRow?.cnt ?? 0) >= 5) {
    return c.json(
      {
        success: false,
        error: { code: "DAILY_CAP", message: "Daily rewarded ad limit reached (5/day)" },
      },
      429,
    );
  }
  const body = (await c.req.json().catch(() => ({}))) as { adUnitId?: string };
  const balance = await awardPoints(
    c.env.DB,
    user.userId,
    POINT_REWARDS.REWARDED_AD,
    "rewarded_ad",
    body.adUnitId ?? null,
  );
  return c.json({ success: true, data: { awarded: POINT_REWARDS.REWARDED_AD, balance } });
});

monetizationRoutes.post("/referral", async (c) => {
  const user = await getAuthUser(c);
  if (!user)
    return c.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      401,
    );
  const body = (await c.req.json().catch(() => ({}))) as { code?: string };
  const res = await applyReferralCode(c.env.DB, user.userId, body.code ?? "");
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
  const body = (await c.req.json().catch(() => ({}))) as { productId?: string; kind?: BoostKind };
  if (!body.productId || !body.kind) {
    return c.json(
      {
        success: false,
        error: { code: "INVALID_INPUT", message: "productId and kind are required" },
      },
      400,
    );
  }
  const res = await boostProduct(c.env.DB, user.userId, body.productId, body.kind);
  if (!res.ok)
    return c.json({ success: false, error: { code: "BOOST_ERROR", message: res.error } }, 400);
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
