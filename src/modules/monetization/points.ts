import { BOOST_SPECS, BUMP_SPEC, POINT_REWARDS, type BoostKind } from "./plans";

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
  opts: { autoRenew?: boolean } = {},
): Promise<{ ok: true; expiresAt: string; balance: number } | { ok: false; error: string }> {
  if (kind !== "featured" && kind !== "city_pin" && kind !== "top")
    return { ok: false, error: "Unknown boost type" };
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
        `INSERT INTO product_boosts (id, product_id, store_id, kind, points_spent, starts_at, expires_at, auto_renew, created_at)
      SELECT ?, p.id, s.id, ?, ?, ?, ?, ?, ? FROM products p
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
        opts.autoRenew ? 1 : 0,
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

/**
 * Bump a listing — refresh it to the top of the "newest" sort.
 *
 * Jiji's revenue is this mechanic, sold as a frequency ladder: their tiers
 * re-sort an ad every 48 hours up to every 2 hours, and sellers pay for the
 * interval. A bump is the same idea without a boost row — it moves
 * `published_at` forward, which is exactly what the sort reads.
 *
 * The rules, in the order they are checked, because the order is the product:
 *
 *  1. **Ownership and liveness.** Only the owner, only a published listing in a
 *     published store. A draft or a moderated listing has no position to
 *     refresh, and bumping one would be a way to resurrect it.
 *  2. **The floor.** One bump per hour, free or paid. Without it a vendor with
 *     points could hold the top of the sort all day, which is not visibility —
 *     it is a denial of service against every other listing in the category.
 *  3. **The free window.** Free once every seven days per listing. A vendor who
 *     posts weekly already gets the effect for free; the vendor who wants to
 *     outrank that pays. This is what makes the paid version honest rather than
 *     a tax on posting.
 *  4. **The price.** Twenty points beyond the window, deducted in the same
 *     batch as the bump so a partial failure cannot move a listing without
 *     charging for it, or charge without moving it.
 *
 * `last_bumped_at` is written alongside `published_at` and is what the free
 * window reads. Keeping them separate means a bumped listing can still show how
 * long it has actually existed.
 */
export async function bumpProduct(
  db: D1Database,
  userId: string,
  productId: string,
): Promise<
  { ok: true; free: boolean; balance: number; bumpedAt: string } | { ok: false; error: string }
> {
  const now = new Date();
  const nowIso = now.toISOString();

  // Read the listing and the vendor's balance together. The free window is
  // computed in SQL so the comparison happens against the row, not against a
  // value read a round trip earlier that another tab could have changed.
  const listing = (
    await db
      .prepare(
        `SELECT p.id, p.status, p.published_at, p.last_bumped_at, s.status AS store_status,
              u.points_balance,
              CAST((julianday(?) - julianday(p.last_bumped_at / 1000.0, 'unixepoch')) * 1440 AS INTEGER) AS minutes_since
       FROM products p
       JOIN stores s ON s.id = p.store_id
       JOIN merchants m ON m.id = s.merchant_id
       JOIN users u ON u.id = m.owner_user_id
         WHERE p.id = ? AND u.id = ?`,
      )
      .bind(nowIso, productId, userId)
      .all<{
        id: string;
        status: string;
        store_status: string;
        points_balance: number;
        minutes_since: number | null;
      }>()
  ).results[0];

  if (!listing) return { ok: false, error: "Product not found in your store" };
  if (listing.store_status !== "published")
    return { ok: false, error: "Publish your store before bumping a listing" };
  if (listing.status !== "published")
    return { ok: false, error: "Publish the listing before bumping it" };

  // The floor, checked before the window: a listing bumped twenty minutes ago
  // is inside its free window and would otherwise be free again immediately.
  const minutesSince = listing.minutes_since;
  if (minutesSince !== null && minutesSince < BUMP_SPEC.minIntervalMinutes) {
    const wait = BUMP_SPEC.minIntervalMinutes - minutesSince;
    return {
      ok: false,
      error: `You bumped this listing ${minutesSince} minute${minutesSince === 1 ? "" : "s"} ago. Try again in ${wait} minute${wait === 1 ? "" : "s"}.`,
    };
  }

  // Never bumped, or last bumped more than the free window ago: free.
  const free = minutesSince === null || minutesSince >= BUMP_SPEC.freeWindowDays * 24 * 60;
  const cost = free ? 0 : BUMP_SPEC.pointsCost;

  if (!free && listing.points_balance < cost) {
    return {
      ok: false,
      error: `Insufficient points (need ${cost}, have ${listing.points_balance}). Earn points or buy a pack.`,
    };
  }

  // The bump and its charge are one batch: either both happen or neither does.
  //
  // `published_at` and `last_bumped_at` are epoch milliseconds, not ISO strings
  // — the same shape every other timestamp column in this schema uses. Binding
  // an ISO string here would store text in an integer column (SQLite is
  // dynamically typed and would accept it), and the next bump's `minutes_since`
  // would then read the leading digits of the date as a number.
  const nowMs = now.getTime();
  const statements = [
    db
      .prepare(
        `UPDATE products SET published_at = ?, last_bumped_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(nowMs, nowMs, nowMs, productId),
  ];
  if (!free) {
    statements.push(
      db
        .prepare(
          `INSERT INTO points_ledger (id, user_id, delta, reason, ref_id, created_at)
           VALUES (?, ?, ?, 'bump_listing', ?, ?)`,
        )
        .bind(randomId("pts"), userId, -cost, productId, nowIso),
      db
        .prepare(`UPDATE users SET points_balance = points_balance - ? WHERE id = ?`)
        .bind(cost, userId),
    );
  }
  await db.batch(statements);

  const after = (
    await db
      .prepare(`SELECT points_balance FROM users WHERE id = ?`)
      .bind(userId)
      .all<{ points_balance: number }>()
  ).results[0];

  return {
    ok: true,
    free,
    balance: after?.points_balance ?? listing.points_balance,
    bumpedAt: nowIso,
  };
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
