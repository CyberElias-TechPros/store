import { PLANS, POINT_PACKS, type PlanId } from "./plans";
import { awardPoints } from "./points";
import { timingSafeEqualHex } from "~/lib/crypto";

function randomId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export async function initializePaystackPayment(opts: {
  secretKey: string;
  db: D1Database;
  userId: string;
  email: string;
  storeId: string | null;
  kind: "points" | "plan";
  itemId: string;
  callbackUrl: string;
}): Promise<
  { ok: true; authorizationUrl: string; reference: string } | { ok: false; error: string }
> {
  // Assigned in both branches below, each of which returns on failure.
  let amountMinor: number;
  const meta: Record<string, unknown> = { kind: opts.kind, itemId: opts.itemId };

  if (opts.kind === "points") {
    const pack = POINT_PACKS.find((p) => p.id === opts.itemId);
    if (!pack) return { ok: false, error: "Invalid point pack" };
    amountMinor = pack.priceNgnMinor;
    meta.points = pack.points;
  } else {
    const plan = PLANS[opts.itemId as PlanId];
    if (!plan || plan.priceMonthlyNgnMinor <= 0) return { ok: false, error: "Invalid paid plan" };
    if (!opts.storeId) return { ok: false, error: "Create a store before upgrading" };
    amountMinor = plan.priceMonthlyNgnMinor;
    meta.planId = plan.id;
  }

  const reference = randomId("bizzpay");
  const now = new Date().toISOString();

  await opts.db
    .prepare(
      `INSERT INTO payment_transactions (id, user_id, store_id, reference, amount_minor, currency, kind, meta_json, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'NGN', ?, ?, 'pending', ?, ?)`,
    )
    .bind(
      randomId("tx"),
      opts.userId,
      opts.storeId,
      reference,
      amountMinor,
      opts.kind,
      JSON.stringify(meta),
      now,
      now,
    )
    .run();

  const res = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${opts.secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: opts.email,
      amount: amountMinor,
      reference,
      callback_url: opts.callbackUrl,
      metadata: meta,
    }),
  });

  const json = (await res.json().catch(() => null)) as {
    status?: boolean;
    message?: string;
    data?: { authorization_url?: string };
  } | null;

  if (!res.ok || !json?.status || !json.data?.authorization_url) {
    return { ok: false, error: json?.message ?? "Paystack initialization failed" };
  }

  return { ok: true, authorizationUrl: json.data.authorization_url, reference };
}

export async function settlePaystackTransaction(
  db: D1Database,
  reference: string,
): Promise<{ ok: true; alreadySettled?: boolean } | { ok: false; error: string }> {
  const tx = await db
    .prepare(
      "SELECT id, user_id, store_id, kind, meta_json, status FROM payment_transactions WHERE reference = ?",
    )
    .bind(reference)
    .first<{
      id: string;
      user_id: string;
      store_id: string | null;
      kind: string;
      meta_json: string;
      status: string;
    }>();
  if (!tx) return { ok: false, error: "Transaction not found" };
  if (tx.status === "success") return { ok: true, alreadySettled: true };

  const now = new Date().toISOString();
  await db
    .prepare("UPDATE payment_transactions SET status = 'success', updated_at = ? WHERE id = ?")
    .bind(now, tx.id)
    .run();

  const meta = JSON.parse(tx.meta_json || "{}") as { points?: number; planId?: PlanId };
  if (tx.kind === "points" && meta.points) {
    await awardPoints(db, tx.user_id, meta.points, "paystack_purchase", reference);
  } else if (tx.kind === "plan" && meta.planId && tx.store_id) {
    const expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
    const plan = PLANS[meta.planId];
    await db
      .prepare("UPDATE stores SET plan = ?, plan_expires_at = ?, verified = ? WHERE id = ?")
      .bind(meta.planId, expiresAt, plan?.verifiedBadge ? 1 : 0, tx.store_id)
      .run();
  }
  return { ok: true };
}

export async function verifyPaystackSignature(
  secretKey: string,
  rawBody: string,
  signature: string | null,
): Promise<boolean> {
  if (!signature) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secretKey),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(rawBody));
  const hex = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  // Constant-effort comparison: webhook signatures are attacker-supplied, and a
  // short-circuiting `===` leaks, character by character, how much of a guess
  // was correct. See `timingSafeEqualHex`.
  return timingSafeEqualHex(hex, signature.toLowerCase());
}
