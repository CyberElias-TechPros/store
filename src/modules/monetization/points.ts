import { BOOST_SPECS, POINT_REWARDS, type BoostKind } from "./plans";

function randomId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export async function ensureReferralCode(db: D1Database, userId: string): Promise<string | null> {
  // Return the value that actually won, not a locally generated losing code.
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = `BIZZ${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
    const [, result] = await db.batch<{ referral_code: string | null }>([
      db
        .prepare(
          "UPDATE OR IGNORE users SET referral_code = ? WHERE id = ? AND referral_code IS NULL",
        )
        .bind(code, userId),
      db.prepare("SELECT referral_code FROM users WHERE id = ?").bind(userId),
    ]);
    if (!result.results[0]) return null;
    if (result.results[0].referral_code) return result.results[0].referral_code;
  }
  return null;
}

const balanceStatement = (db: D1Database, userId: string) =>
  db.prepare("SELECT points_balance FROM users WHERE id = ?").bind(userId);

// A per-attempt receipt lets each statement tell whether THIS attempt won,
// without depending on changes() or D1/libSQL adapter metadata.
const moveIfReceiptExists = (db: D1Database, id: string, userId: string, delta: number) =>
  db
    .prepare(
      `UPDATE users SET points_balance = points_balance + ? WHERE id = ?
      AND EXISTS (SELECT 1 FROM points_ledger WHERE id = ?)`,
    )
    .bind(delta, userId, id);

export async function claimDailyCheckin(
  db: D1Database,
  userId: string,
): Promise<{ claimed: boolean; balance: number; awarded: number }> {
  const now = new Date().toISOString();
  const day = now.slice(0, 10);
  const receipt = randomId("pts");
  const delta = POINT_REWARDS.DAILY_CHECKIN;
  const [inserted, , user] = await db.batch<{ id?: string; points_balance?: number }>([
    db
      .prepare(
        `INSERT OR IGNORE INTO points_ledger (id, user_id, delta, reason, ref_id, created_at)
      SELECT ?, id, ?, 'daily_checkin', ?, ? FROM users WHERE id = ? RETURNING id`,
      )
      .bind(receipt, delta, day, now, userId),
    moveIfReceiptExists(db, receipt, userId, delta),
    balanceStatement(db, userId),
  ]);
  const claimed = Boolean(inserted.results[0]);
  return { claimed, balance: user.results[0]?.points_balance ?? 0, awarded: claimed ? delta : 0 };
}

export async function applyReferralCode(
  db: D1Database,
  userId: string,
  code: string,
): Promise<{ ok: true; awarded: number } | { ok: false; error: string }> {
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,32}$/.test(normalized))
    return { ok: false, error: "Enter a valid referral code" };
  const referrer = await db
    .prepare("SELECT id FROM users WHERE referral_code = ? AND status = 'active'")
    .bind(normalized)
    .first<{ id: string }>();
  if (!referrer) return { ok: false, error: "Invalid referral code" };
  if (referrer.id === userId) return { ok: false, error: "You cannot refer yourself" };

  const id = randomId("pts");
  const delta = POINT_REWARDS.REFERRAL_SIGNUP;
  const now = new Date().toISOString();
  const [receipt] = await db.batch([
    db
      .prepare(
        `INSERT INTO points_ledger (id, user_id, delta, reason, ref_id, created_at)
      SELECT ?, id, ?, 'referral_welcome', ?, ? FROM users WHERE id = ? AND referred_by IS NULL
      AND EXISTS (SELECT 1 FROM users WHERE id = ? AND referral_code = ? AND status = 'active')
      RETURNING id`,
      )
      .bind(id, delta, referrer.id, now, userId, referrer.id, normalized),
    db
      .prepare(
        `UPDATE users SET referred_by = ?, points_balance = points_balance + ? WHERE id = ?
      AND EXISTS (SELECT 1 FROM points_ledger WHERE id = ?)`,
      )
      .bind(referrer.id, delta, userId, id),
    db
      .prepare(
        `INSERT INTO points_ledger (id, user_id, delta, reason, ref_id, created_at)
      SELECT ?, ?, ?, 'referral_signup', ?, ? WHERE EXISTS (SELECT 1 FROM points_ledger WHERE id = ?)`,
      )
      .bind(randomId("pts"), referrer.id, delta, userId, now, id),
    moveIfReceiptExists(db, id, referrer.id, delta),
  ]);
  if (!receipt.results[0])
    return { ok: false, error: "Referral was already applied or is no longer available" };
  return { ok: true, awarded: delta };
}

export async function rewardReferrerForStoreOpened(
  db: D1Database,
  userId: string,
): Promise<{ awarded: number; referrerId: string | null }> {
  const receipt = randomId("pts");
  const delta = POINT_REWARDS.REFERRAL_STORE_OPENED;
  const [inserted] = await db.batch<{ user_id: string }>([
    db
      .prepare(
        `INSERT INTO points_ledger (id, user_id, delta, reason, ref_id, created_at)
      SELECT ?, referrer.id, ?, 'referral_store_opened', invitee.id, ?
        FROM users invitee JOIN users referrer ON referrer.id = invitee.referred_by
       WHERE invitee.id = ? AND EXISTS (SELECT 1 FROM stores s JOIN merchants m ON m.id = s.merchant_id WHERE m.owner_user_id = invitee.id)
         AND NOT EXISTS (SELECT 1 FROM points_ledger WHERE user_id = referrer.id
           AND reason = 'referral_store_opened' AND ref_id = invitee.id)
       RETURNING user_id`,
      )
      .bind(receipt, delta, new Date().toISOString(), userId),
    db
      .prepare(
        `UPDATE users SET points_balance = points_balance + ?
      WHERE id = (SELECT user_id FROM points_ledger WHERE id = ?)`,
      )
      .bind(delta, receipt),
  ]);
  const referrerId = inserted.results[0]?.user_id ?? null;
  return { awarded: referrerId ? delta : 0, referrerId };
}

export async function boostProduct(
  db: D1Database,
  userId: string,
  productId: string,
  kind: BoostKind,
): Promise<{ ok: true; expiresAt: string; balance: number } | { ok: false; error: string }> {
  if (kind !== "featured" && kind !== "city_pin") return { ok: false, error: "Unknown boost type" };
  const spec = BOOST_SPECS[kind];
  const now = new Date();
  const starts = now.toISOString();
  const expiresAt = new Date(now.getTime() + spec.durationHours * 3600 * 1000).toISOString();
  const boostId = randomId("bst");
  const [boost, , , user, owned] = await db.batch<{
    id?: string;
    points_balance?: number;
    status?: string;
  }>([
    db
      .prepare(
        `INSERT INTO product_boosts (id, product_id, store_id, kind, points_spent, starts_at, expires_at, created_at)
      SELECT ?, p.id, s.id, ?, ?, ?, ?, ? FROM products p
      JOIN stores s ON s.id = p.store_id JOIN merchants m ON m.id = s.merchant_id
      JOIN users u ON u.id = m.owner_user_id
      WHERE p.id = ? AND u.id = ? AND p.status = 'published' AND s.status = 'published'
        AND (? <> 'city_pin' OR s.city_id IS NOT NULL OR trim(coalesce(s.city, '')) <> '')
        AND u.points_balance >= ? AND NOT EXISTS (SELECT 1 FROM product_boosts
          WHERE product_id = p.id AND kind = ? AND expires_at > ?)
      RETURNING id`,
      )
      .bind(
        boostId,
        kind,
        spec.pointsCost,
        starts,
        expiresAt,
        starts,
        productId,
        userId,
        kind,
        spec.pointsCost,
        kind,
        starts,
      ),
    db
      .prepare(
        `INSERT INTO points_ledger (id, user_id, delta, reason, ref_id, created_at)
      SELECT ?, ?, ?, ?, product_id, ? FROM product_boosts WHERE id = ?`,
      )
      .bind(randomId("pts"), userId, -spec.pointsCost, `boost_${kind}`, starts, boostId),
    db
      .prepare(
        `UPDATE users SET points_balance = points_balance - ? WHERE id = ?
      AND EXISTS (SELECT 1 FROM product_boosts WHERE id = ?)`,
      )
      .bind(spec.pointsCost, userId, boostId),
    balanceStatement(db, userId),
    db
      .prepare(
        `SELECT CASE WHEN s.status <> 'published' THEN 'unavailable'
        WHEN ? = 'city_pin' AND s.city_id IS NULL AND trim(coalesce(s.city, '')) = '' THEN 'city_required'
        ELSE p.status END AS status
      FROM products p JOIN stores s ON s.id = p.store_id JOIN merchants m ON m.id = s.merchant_id
      WHERE p.id = ? AND m.owner_user_id = ?`,
      )
      .bind(kind, productId, userId),
  ]);
  const balance = user.results[0]?.points_balance ?? 0;
  if (boost.results[0]) return { ok: true, expiresAt, balance };
  if (!owned.results[0]) return { ok: false, error: "Product not found in your store" };
  if (owned.results[0].status === "city_required")
    return { ok: false, error: "Add a store city before buying a city pin" };
  if (owned.results[0].status !== "published")
    return { ok: false, error: "Publish the listing and store before boosting" };
  if (balance < spec.pointsCost)
    return { ok: false, error: `Insufficient points (need ${spec.pointsCost}, have ${balance})` };
  return { ok: false, error: "This boost is already active. Try again after it expires." };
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
