import { PLANS, POINT_PACKS, type PlanId } from "./plans";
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

export type PaystackCharge = {
  reference?: unknown;
  amount?: unknown;
  currency?: unknown;
  status?: unknown;
};

export async function settlePaystackTransaction(
  db: D1Database,
  charge: PaystackCharge,
  ownerUserId?: string,
): Promise<{ ok: true; alreadySettled?: boolean } | { ok: false; error: string }> {
  const { reference, amount, currency, status } = charge;
  if (
    typeof reference !== "string" ||
    !reference ||
    !Number.isSafeInteger(amount) ||
    currency !== "NGN" ||
    status !== "success"
  ) {
    return { ok: false, error: "Invalid payment details" };
  }
  const tx = await db
    .prepare(
      `SELECT id, user_id, store_id, kind, meta_json, status, amount_minor, currency
     FROM payment_transactions WHERE reference = ?`,
    )
    .bind(reference)
    .first<{
      id: string;
      user_id: string;
      store_id: string | null;
      kind: string;
      meta_json: string;
      status: string;
      amount_minor: number;
      currency: string;
    }>();
  if (!tx || (ownerUserId !== undefined && tx.user_id !== ownerUserId)) {
    return { ok: false, error: "Transaction not found" };
  }
  if (tx.amount_minor !== amount || tx.currency !== currency) {
    return { ok: false, error: "Payment amount or currency does not match" };
  }
  // Preserve legacy success rows. An audit must reconcile them, not replay them.
  if (tx.status === "success" || tx.status === "succeeded")
    return { ok: true, alreadySettled: true };
  if (tx.status !== "pending") return { ok: false, error: "Transaction is not pending" };
  let meta: { points?: number; planId?: PlanId };
  try {
    meta = JSON.parse(tx.meta_json);
  } catch {
    return { ok: false, error: "Invalid purchase metadata" };
  }
  if (!meta || typeof meta !== "object") return { ok: false, error: "Invalid purchase metadata" };

  const now = new Date().toISOString();
  // Both D1 and the libSQL shim run batch writes in a transaction. Every
  // entitlement write checks pending in SQL; status is flipped LAST so a
  // failed batch rolls back all effects and a concurrent retry does nothing.
  const pending = "EXISTS (SELECT 1 FROM payment_transactions WHERE id = ? AND status = 'pending')";
  const statements: D1PreparedStatement[] = [];
  if (tx.kind === "points" && meta.points && Number.isSafeInteger(meta.points) && meta.points > 0) {
    statements.push(
      db
        .prepare(
          `INSERT INTO points_ledger (id, user_id, delta, reason, ref_id, created_at)
        SELECT ?, ?, ?, 'paystack_purchase', ?, ? WHERE ${pending}`,
        )
        .bind(randomId("pts"), tx.user_id, meta.points, reference, now, tx.id),
      db
        .prepare(`UPDATE users SET points_balance = points_balance + ? WHERE id = ? AND ${pending}`)
        .bind(meta.points, tx.user_id, tx.id),
    );
  } else if (
    tx.kind === "plan" &&
    (meta.planId === "pro" || meta.planId === "business") &&
    tx.store_id
  ) {
    const expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
    statements.push(
      db
        .prepare(
          `UPDATE stores SET plan = ?, plan_expires_at = ?, verified = ? WHERE id = ? AND ${pending}`,
        )
        .bind(meta.planId, expiresAt, PLANS[meta.planId].verifiedBadge ? 1 : 0, tx.store_id, tx.id),
    );
  } else {
    return { ok: false, error: "Purchase cannot be fulfilled" };
  }
  // A deleted store nulls its FK. If it disappears between reading and writing,
  // leave the row pending for reconciliation rather than marking it fulfilled.
  statements.push(
    db
      .prepare(
        `UPDATE payment_transactions SET status = 'succeeded', updated_at = ?
    WHERE id = ? AND status = 'pending' AND (kind <> 'plan' OR store_id IS NOT NULL) RETURNING id`,
      )
      .bind(now, tx.id),
  );
  const results = await db.batch(statements);
  if (results.at(-1)?.results?.length === 1) return { ok: true };
  const final = await db
    .prepare("SELECT status FROM payment_transactions WHERE id = ?")
    .bind(tx.id)
    .first<{ status: string }>();
  if (final?.status === "succeeded" || final?.status === "success")
    return { ok: true, alreadySettled: true };
  return { ok: false, error: "Purchase could not be fulfilled" };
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
