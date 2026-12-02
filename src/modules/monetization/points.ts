import { BOOST_SPECS, POINT_REWARDS, type BoostKind } from "./plans";

function randomId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function generateReferralCode(userId: string): string {
  const suffix = userId.replace(/[^a-zA-Z0-9]/g, "").slice(-4).toUpperCase();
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
    .prepare("INSERT INTO points_ledger (id, user_id, delta, reason, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(randomId("pts"), userId, delta, reason, refId, now)
    .run();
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
    .prepare("UPDATE users SET points_balance = points_balance - ? WHERE id = ? AND points_balance >= ?")
    .bind(cost, userId, cost)
    .run();
  if (!res.meta.changes) {
    return { ok: false, error: "Insufficient points" };
  }
  await db
    .prepare("INSERT INTO points_ledger (id, user_id, delta, reason, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(randomId("pts"), userId, -cost, reason, refId, now)
    .run();
  return { ok: true, balance: current - cost };
}

export async function claimDailyCheckin(
  db: D1Database,
  userId: string,
): Promise<{ claimed: boolean; balance: number; awarded: number }> {
  const today = new Date().toISOString().slice(0, 10);
  const existing = await db
    .prepare("SELECT id FROM points_ledger WHERE user_id = ? AND reason = 'daily_checkin' AND ref_id = ?")
    .bind(userId, today)
    .first<{ id: string }>();
  if (existing) {
    const row = await db
      .prepare("SELECT points_balance FROM users WHERE id = ?")
      .bind(userId)
      .first<{ points_balance: number }>();
    return { claimed: false, balance: row?.points_balance ?? 0, awarded: 0 };
  }
  const balance = await awardPoints(db, userId, POINT_REWARDS.DAILY_CHECKIN, "daily_checkin", today);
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

  await db.prepare("UPDATE users SET referred_by = ? WHERE id = ?").bind(referrer.id, userId).run();
  await awardPoints(db, referrer.id, POINT_REWARDS.REFERRAL_SIGNUP, "referral_signup", userId);
  await awardPoints(db, userId, POINT_REWARDS.REFERRAL_SIGNUP, "referral_welcome", referrer.id);
  return { ok: true, awarded: POINT_REWARDS.REFERRAL_SIGNUP };
}

export async function boostProduct(
  db: D1Database,
  userId: string,
  productId: string,
  kind: BoostKind,
): Promise<{ ok: true; expiresAt: string; balance: number } | { ok: false; error: string }> {
  const spec = BOOST_SPECS[kind];
  if (!spec) return { ok: false, error: "Unknown boost type" };

  const product = await db
    .prepare(
      `SELECT p.id, p.store_id FROM products p
       JOIN stores s ON s.id = p.store_id
       WHERE p.id = ? AND s.user_id = ?`,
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
    .prepare("SELECT id, delta, reason, ref_id, created_at FROM points_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 20")
    .bind(userId)
    .all<{ id: string; delta: number; reason: string; ref_id: string | null; created_at: string }>();

  return {
    balance: user?.points_balance ?? 0,
    referralCode,
    hasReferrer: Boolean(user?.referred_by),
    history: ledger.results ?? [],
  };
}
