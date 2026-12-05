import { BOOST_SPECS, POINT_REWARDS, type BoostKind } from "./plans";

function randomId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function generateReferralCode(userId: string): string {
  const suffix = userId
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(-4)
    .toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `BIZZ${suffix}${rand}`;
}

export async function ensureReferralCode(db: D1Database, userId: string): Promise<string> {
  const row = await db
    .prepare("SELECT referral_code FROM users WHERE id = ?")
    .bind(userId)
    .first<{ referral_code: string | null }>();
  if (row?.referral_code) return row.referral_code;

  const code = generateReferralCode(userId);
  await db
    .prepare("UPDATE users SET referral_code = ? WHERE id = ? AND referral_code IS NULL")
    .bind(code, userId)
    .run();
  return code;
}

/**
 * Move a balance by `delta` and return the new figure.
 *
 * Split out from {@link awardPoints} because the daily check-in has to write its
 * ledger row *first* and treat that insert as the concurrency gate: it awards
 * the balance only when its own insert was the one that landed. A helper that
 * always wrote both rows could not express that, and calling it after the
 * guarded insert would have double-counted the ledger.
 *
 * The increment is `points_balance + ?` rather than a read-then-write, so two
 * awards that both pass their own gates still land on the correct total.
 */
async function awardBalance(db: D1Database, userId: string, delta: number): Promise<number> {
  await db
    .prepare("UPDATE users SET points_balance = points_balance + ? WHERE id = ?")
    .bind(delta, userId)
    .run();
  const updated = await db
    .prepare("SELECT points_balance FROM users WHERE id = ?")
    .bind(userId)
    .first<{ points_balance: number }>();
  return updated?.points_balance ?? delta;
}

export async function awardPoints(
  db: D1Database,
  userId: string,
  delta: number,
  reason: string,
  refId: string | null = null,
): Promise<number> {
  if (delta <= 0) throw new Error("delta must be positive");
  const now = new Date().toISOString();
  await db
    .prepare(
      "INSERT INTO points_ledger (id, user_id, delta, reason, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(randomId("pts"), userId, delta, reason, refId, now)
    .run();
  return awardBalance(db, userId, delta);
}

export async function spendPoints(
  db: D1Database,
  userId: string,
  cost: number,
  reason: string,
  refId: string | null = null,
): Promise<{ ok: true; balance: number } | { ok: false; error: string }> {
  if (cost <= 0) return { ok: false, error: "Invalid cost" };
  const user = await db
    .prepare("SELECT points_balance FROM users WHERE id = ?")
    .bind(userId)
    .first<{ points_balance: number }>();
  const current = user?.points_balance ?? 0;
  if (current < cost) {
    return { ok: false, error: `Insufficient points (need ${cost}, have ${current})` };
  }
  const now = new Date().toISOString();
  const res = await db
    .prepare(
      "UPDATE users SET points_balance = points_balance - ? WHERE id = ? AND points_balance >= ?",
    )
    .bind(cost, userId, cost)
    .run();
  if (!res.meta.changes) {
    return { ok: false, error: "Insufficient points" };
  }
  await db
    .prepare(
      "INSERT INTO points_ledger (id, user_id, delta, reason, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(randomId("pts"), userId, -cost, reason, refId, now)
    .run();
  return { ok: true, balance: current - cost };
}

/**
 * One check-in per user per UTC day.
 *
 * The obvious shape — SELECT today's row, then INSERT if absent — is a
 * check-then-act race: three taps that arrive together all see "no row yet" and
 * all award points. Measured against a real libSQL database, that turned a
 * 10-point daily reward into 30.
 *
 * The insert is therefore the *gate*, not the follow-up: `INSERT … SELECT …
 * WHERE NOT EXISTS` either writes the row or writes nothing, and only the
 * caller whose insert actually changed a row goes on to move the balance. The
 * partial unique index below (migration 0007 adds it) is the second belt —
 * even if two statements interleave, the database refuses the duplicate.
 */
export async function claimDailyCheckin(
  db: D1Database,
  userId: string,
): Promise<{ claimed: boolean; balance: number; awarded: number }> {
  const today = new Date().toISOString().slice(0, 10);
  const entryId = randomId("pts");
  const now = new Date().toISOString();

  // Two independent gates, because they fail at different times. The
  // `WHERE NOT EXISTS` is the fast, ordinary path: a second tap on the same day
  // inserts nothing. The unique index from migration 0007
  // (`points_ledger(user_id, ref_id) WHERE reason = 'daily_checkin'`) is what
  // covers a genuine race, where two requests both evaluate `NOT EXISTS` as
  // true before either has committed. `OR IGNORE` turns that constraint
  // violation into the same zero-row result, so the loser gets "already
  // claimed" instead of a 500.
  const inserted = await db
    .prepare(
      `INSERT OR IGNORE INTO points_ledger (id, user_id, delta, reason, ref_id, created_at)
       SELECT ?, ?, ?, 'daily_checkin', ?, ?
        WHERE NOT EXISTS (
          SELECT 1 FROM points_ledger
           WHERE user_id = ? AND reason = 'daily_checkin' AND ref_id = ?
        )`,
    )
    .bind(entryId, userId, POINT_REWARDS.DAILY_CHECKIN, today, now, userId, today)
    .run();

  if (!inserted.meta.changes) {
    const row = await db
      .prepare("SELECT points_balance FROM users WHERE id = ?")
      .bind(userId)
      .first<{ points_balance: number }>();
    return { claimed: false, balance: row?.points_balance ?? 0, awarded: 0 };
  }

  // Only the request that won the insert reaches this line, so the balance is
  // incremented exactly once per day even under a burst of concurrent taps.
  const balance = await awardBalance(db, userId, POINT_REWARDS.DAILY_CHECKIN);
  return { claimed: true, balance, awarded: POINT_REWARDS.DAILY_CHECKIN };
}

export async function applyReferralCode(
  db: D1Database,
  userId: string,
  code: string,
): Promise<{ ok: true; awarded: number } | { ok: false; error: string }> {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return { ok: false, error: "Referral code is required" };

  const me = await db
    .prepare("SELECT id, referred_by FROM users WHERE id = ?")
    .bind(userId)
    .first<{ id: string; referred_by: string | null }>();
  if (!me) return { ok: false, error: "User not found" };
  if (me.referred_by) return { ok: false, error: "Referral already applied" };

  const referrer = await db
    .prepare("SELECT id FROM users WHERE referral_code = ?")
    .bind(normalized)
    .first<{ id: string }>();
  if (!referrer) return { ok: false, error: "Invalid referral code" };
  if (referrer.id === userId) return { ok: false, error: "You cannot refer yourself" };

  // The claim is the guard: `referred_by IS NULL` in the WHERE makes this a
  // compare-and-set. Two concurrent submissions both passed the SELECT above,
  // and previously both went on to award points to the referrer — a user could
  // farm a referral bonus by firing the same request twice. Only the update
  // that actually flipped the column pays out.
  const claimed = await db
    .prepare("UPDATE users SET referred_by = ? WHERE id = ? AND referred_by IS NULL")
    .bind(referrer.id, userId)
    .run();
  if (!claimed.meta.changes) return { ok: false, error: "Referral already applied" };

  await awardPoints(db, referrer.id, POINT_REWARDS.REFERRAL_SIGNUP, "referral_signup", userId);
  await awardPoints(db, userId, POINT_REWARDS.REFERRAL_SIGNUP, "referral_welcome", referrer.id);
  return { ok: true, awarded: POINT_REWARDS.REFERRAL_SIGNUP };
}

/**
 * Second half of the referral promise ("+100 pts when they open a store").
 * Called once the referred person's store row exists. Idempotent: the ledger
 * row keyed on `(referral_store_opened, <new user id>)` is the receipt, so a
 * retried request or a second code path cannot pay the referrer twice.
 */
export async function rewardReferrerForStoreOpened(
  db: D1Database,
  userId: string,
): Promise<{ awarded: number; referrerId: string | null }> {
  const me = await db
    .prepare("SELECT referred_by FROM users WHERE id = ?")
    .bind(userId)
    .first<{ referred_by: string | null }>();
  const referrerId = me?.referred_by ?? null;
  if (!referrerId) return { awarded: 0, referrerId: null };

  const paid = await db
    .prepare(
      "SELECT id FROM points_ledger WHERE user_id = ? AND reason = 'referral_store_opened' AND ref_id = ? LIMIT 1",
    )
    .bind(referrerId, userId)
    .first<{ id: string }>();
  if (paid) return { awarded: 0, referrerId };

  await awardPoints(
    db,
    referrerId,
    POINT_REWARDS.REFERRAL_STORE_OPENED,
    "referral_store_opened",
    userId,
  );
  return { awarded: POINT_REWARDS.REFERRAL_STORE_OPENED, referrerId };
}

export async function boostProduct(
  db: D1Database,
  userId: string,
  productId: string,
  kind: BoostKind,
): Promise<{ ok: true; expiresAt: string; balance: number } | { ok: false; error: string }> {
  const spec = BOOST_SPECS[kind];
  if (!spec) return { ok: false, error: "Unknown boost type" };

  // `stores` has no `user_id` column: a store belongs to a merchant, and the
  // merchant belongs to a user (stores.merchant_id → merchants.owner_user_id).
  // The earlier two-table join referenced s.user_id and threw
  // "no such column" on every call, so no boost ever succeeded.
  const product = await db
    .prepare(
      `SELECT p.id, p.store_id FROM products p
       JOIN stores s ON s.id = p.store_id
       JOIN merchants m ON m.id = s.merchant_id
       WHERE p.id = ? AND m.owner_user_id = ?`,
    )
    .bind(productId, userId)
    .first<{ id: string; store_id: string }>();
  if (!product) return { ok: false, error: "Product not found in your store" };

  const spend = await spendPoints(db, userId, spec.pointsCost, `boost_${kind}`, productId);
  if (!spend.ok) return spend;

  const now = new Date();
  const expiresAt = new Date(now.getTime() + spec.durationHours * 3600 * 1000).toISOString();
  await db
    .prepare(
      `INSERT INTO product_boosts (id, product_id, store_id, kind, points_spent, starts_at, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      randomId("bst"),
      product.id,
      product.store_id,
      kind,
      spec.pointsCost,
      now.toISOString(),
      expiresAt,
      now.toISOString(),
    )
    .run();

  return { ok: true, expiresAt, balance: spend.balance };
}

export async function getPointsSummary(db: D1Database, userId: string) {
  const referralCode = await ensureReferralCode(db, userId);
  const user = await db
    .prepare("SELECT points_balance, referred_by FROM users WHERE id = ?")
    .bind(userId)
    .first<{ points_balance: number; referred_by: string | null }>();
  const ledger = await db
    .prepare(
      "SELECT id, delta, reason, ref_id, created_at FROM points_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 20",
    )
    .bind(userId)
    .all<{
      id: string;
      delta: number;
      reason: string;
      ref_id: string | null;
      created_at: string;
    }>();

  return {
    balance: user?.points_balance ?? 0,
    referralCode,
    hasReferrer: Boolean(user?.referred_by),
    history: ledger.results ?? [],
  };
}
