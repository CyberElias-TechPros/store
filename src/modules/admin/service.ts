import { and, count, desc, eq, gte, like, or, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { auditConfig, hasCriticalIssue } from "~/lib/config";
import {
  auditLogs,
  enquiries,
  merchants,
  paymentTransactions,
  productReviews,
  products,
  stores,
  userSessions,
  users,
} from "~/lib/db/schema";
import { ApiError } from "~/lib/http";
import { uuidv7 } from "~/lib/domain/ids";

/**
 * Read models and account actions for the admin console.
 *
 * Moderation already lives in `moderation/service.ts` — reports, appeals,
 * enforcement. This file is the other half: the *browse* surfaces (what exists,
 * what is broken, what people did) and the two account actions an administrator
 * genuinely needs, which are suspending a vendor and promoting another admin.
 *
 * Three rules hold throughout:
 *
 * 1. **Nothing here deletes.** Suspending flips a status so it can be undone;
 *    the only deletion in the product is a vendor's own account removal.
 * 2. **Every mutation writes `audit_logs` in the same batch as the change**, so
 *    "who did this and why" cannot diverge from what was done.
 * 3. **Admins cannot act on themselves.** A self-suspend locks the console, and
 *    a self-demote is an accident nobody can undo from inside the product.
 *
 * The listings here are deliberately *all* rows, not the public ones: an admin's
 * job includes the hidden and the suspended.
 */

// ─── overview ────────────────────────────────────────────────────────────────

export type AdminQueue = {
  openReports: number;
  openAppeals: number;
  pendingReviews: number;
  suspendedStores: number;
  hiddenProducts: number;
  publishedProducts: number;
  vendors: number;
  admins: number;
};

/**
 * The numbers an administrator opens the console to see.
 *
 * One round trip: these are counts over small tables, and a dashboard that fires
 * eight queries to draw eight numbers is a dashboard that is slow on a bad
 * connection for no reason.
 */
export async function getAdminQueue(db: Database): Promise<AdminQueue> {
  const rows = await db.all<AdminQueue>(sql`SELECT
      (SELECT COUNT(*) FROM reports WHERE status = 'open') AS openReports,
      (SELECT COUNT(*) FROM appeals WHERE status = 'open') AS openAppeals,
      (SELECT COUNT(*) FROM product_reviews WHERE status = 'pending') AS pendingReviews,
      (SELECT COUNT(*) FROM stores WHERE status = 'suspended') AS suspendedStores,
      (SELECT COUNT(*) FROM products WHERE status = 'hidden') AS hiddenProducts,
      (SELECT COUNT(*) FROM products WHERE status = 'published') AS publishedProducts,
      (SELECT COUNT(*) FROM users WHERE role = 'vendor') AS vendors,
      (SELECT COUNT(*) FROM users WHERE role = 'admin') AS admins`);
  return (
    rows[0] ?? {
      openReports: 0,
      openAppeals: 0,
      pendingReviews: 0,
      suspendedStores: 0,
      hiddenProducts: 0,
      publishedProducts: 0,
      vendors: 0,
      admins: 0,
    }
  );
}

/** A count over time, for the console's "this week" delta. */
export type AdminPulse = {
  newVendors7d: number;
  newProducts7d: number;
  newEnquiries7d: number;
};

export async function getAdminPulse(db: Database, now = Date.now()): Promise<AdminPulse> {
  const since = new Date(now - 7 * 24 * 60 * 60 * 1000);
  const [vendorRows, listingRows, enquiryRows] = await Promise.all([
    db
      .select({ n: count() })
      .from(users)
      .where(and(eq(users.role, "vendor"), gte(users.createdAt, since))),
    db.select({ n: count() }).from(products).where(gte(products.createdAt, since)),
    // Typed table, not raw `sql`: Drizzle maps `timestamp_ms` to a Date, and
    // handing D1 a Date through a raw fragment binds an object it rejects.
    db.select({ n: count() }).from(enquiries).where(gte(enquiries.createdAt, since)),
  ]);
  return {
    newVendors7d: Number(vendorRows[0]?.n ?? 0),
    newProducts7d: Number(listingRows[0]?.n ?? 0),
    newEnquiries7d: Number(enquiryRows[0]?.n ?? 0),
  };
}

// ─── system health ───────────────────────────────────────────────────────────

/**
 * Configuration problems, for the console.
 *
 * `/api/v1/ops/health` returns the same thing over HTTP for a script or a
 * monitor; the console calls the function directly because a server-rendered
 * page has no business making an authenticated HTTP request to itself. `mode` is
 * passed in rather than read from `import.meta` so a test can drive both
 * branches without stubbing the bundler.
 */
export type SystemHealth = {
  mode: string;
  status: "ok" | "degraded";
  issues: ReturnType<typeof auditConfig>;
  counts: Record<string, number>;
};

export async function getSystemHealth(
  db: Database,
  opts: { mode: string; env: CloudflareEnvironment },
): Promise<SystemHealth> {
  const issues = auditConfig(opts.env, opts.mode === "production");
  const rows = await db.all<Record<string, number>>(sql`SELECT
      (SELECT COUNT(*) FROM users) AS users,
      (SELECT COUNT(*) FROM stores) AS stores,
      (SELECT COUNT(*) FROM products) AS products,
      (SELECT COUNT(*) FROM enquiries) AS enquiries,
      (SELECT COUNT(*) FROM product_reviews) AS reviews,
      (SELECT COUNT(*) FROM reports) AS reports,
      (SELECT COUNT(*) FROM audit_logs) AS auditRows,
      (SELECT COUNT(*) FROM fcm_tokens) AS pushTokens,
      (SELECT COUNT(*) FROM payment_transactions) AS payments,
      (SELECT COUNT(*) FROM points_ledger) AS pointsRows`);
  return {
    mode: opts.mode,
    status: hasCriticalIssue(issues) ? "degraded" : "ok",
    issues,
    counts: rows[0] ?? {},
  };
}

// ─── stores ──────────────────────────────────────────────────────────────────

export type AdminStoreRow = {
  id: string;
  slug: string;
  title: string;
  status: string;
  city: string | null;
  country: string;
  vendorEmail: string;
  /** Null for a store whose merchant row was removed — shown, not hidden. */
  vendorId: string | null;
  productCount: number;
  createdAt: Date;
  /** True when there is an open appeal from this store, so the queue can link it. */
  hasOpenAppeal: boolean;
};

export type AdminStoreFilter = {
  status?: "published" | "suspended" | "all";
  search?: string;
  limit?: number;
};

export async function listStoresForAdmin(
  db: Database,
  opts: AdminStoreFilter = {},
): Promise<AdminStoreRow[]> {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 200);
  const conditions = [];
  if (opts.status && opts.status !== "all") conditions.push(eq(stores.status, opts.status));
  const search = opts.search?.trim();
  if (search) {
    // Substring, not prefix: an admin hunting a shop types "mary" or "fashion",
    // and the vendor's email is the other way they identify it.
    const needle = `%${search.toLowerCase()}%`;
    conditions.push(
      or(
        like(sql`lower(${stores.title})`, needle),
        like(sql`lower(${stores.slug})`, needle),
        like(sql`lower(${users.email})`, needle),
      )!,
    );
  }

  const rows = await db
    .select({
      id: stores.id,
      slug: stores.slug,
      title: stores.title,
      status: stores.status,
      city: stores.city,
      country: stores.country,
      vendorId: users.id,
      vendorEmail: users.email,
      createdAt: stores.createdAt,
      productCount: sql<number>`(SELECT COUNT(*) FROM products WHERE products.store_id = ${stores.id})`,
      hasOpenAppeal: sql<number>`(SELECT COUNT(*) FROM appeals WHERE appeals.store_id = ${stores.id} AND appeals.status = 'open')`,
    })
    .from(stores)
    // A store belongs to a merchant, and a merchant to a user — an admin hunting
    // "what does mary own" has to cross both hops.
    .leftJoin(merchants, eq(merchants.id, stores.merchantId))
    .leftJoin(users, eq(users.id, merchants.ownerUserId))
    .where(conditions.length > 0 ? and(...conditions) : sql`1 = 1`)
    .orderBy(desc(stores.createdAt))
    .limit(limit);

  return rows.map((r) => ({
    ...r,
    vendorEmail: r.vendorEmail ?? "(no owner)",
    productCount: Number(r.productCount ?? 0),
    hasOpenAppeal: Number(r.hasOpenAppeal ?? 0) > 0,
  }));
}

// ─── products ────────────────────────────────────────────────────────────────

export type AdminProductRow = {
  id: string;
  slug: string;
  name: string;
  status: string;
  priceMinor: number;
  currency: string;
  storeTitle: string;
  storeSlug: string;
  createdAt: Date;
};

export type AdminProductFilter = {
  status?: "published" | "hidden" | "draft" | "all";
  search?: string;
  limit?: number;
};

export async function listProductsForAdmin(
  db: Database,
  opts: AdminProductFilter = {},
): Promise<AdminProductRow[]> {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 200);
  const conditions = [];
  if (opts.status && opts.status !== "all") conditions.push(eq(products.status, opts.status));
  const search = opts.search?.trim();
  if (search) {
    const needle = `%${search.toLowerCase()}%`;
    conditions.push(
      or(
        like(sql`lower(${products.name})`, needle),
        like(sql`lower(${products.slug})`, needle),
        like(sql`lower(${stores.title})`, needle),
      )!,
    );
  }

  const rows = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      status: products.status,
      priceMinor: products.priceMinor,
      currency: products.currency,
      storeTitle: stores.title,
      storeSlug: stores.slug,
      createdAt: products.createdAt,
    })
    .from(products)
    .leftJoin(stores, eq(stores.id, products.storeId))
    .where(conditions.length > 0 ? and(...conditions) : sql`1 = 1`)
    .orderBy(desc(products.createdAt))
    .limit(limit);

  return rows.map((r) => ({
    ...r,
    priceMinor: Number(r.priceMinor ?? 0),
    storeTitle: r.storeTitle ?? "(deleted store)",
    storeSlug: r.storeSlug ?? "",
  }));
}

// ─── users ───────────────────────────────────────────────────────────────────

export type AdminUserRow = {
  id: string;
  email: string;
  role: string;
  status: string;
  createdAt: Date;
  storeCount: number;
  productCount: number;
  /** Devices still registered for push — a proxy for "is this account in use". */
  deviceCount: number;
};

export type AdminUserFilter = {
  role?: "vendor" | "admin" | "all";
  status?: "active" | "suspended" | "all";
  search?: string;
  limit?: number;
};

export async function listUsersForAdmin(
  db: Database,
  opts: AdminUserFilter = {},
): Promise<AdminUserRow[]> {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 200);
  const conditions = [];
  if (opts.role && opts.role !== "all") conditions.push(eq(users.role, opts.role));
  if (opts.status && opts.status !== "all") conditions.push(eq(users.status, opts.status));
  const search = opts.search?.trim();
  if (search) conditions.push(like(sql`lower(${users.email})`, `%${search.toLowerCase()}%`));

  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      role: users.role,
      status: users.status,
      createdAt: users.createdAt,
      // Stores hang off a merchant, never directly off a user — the same two-hop
      // path the stores list takes. `sql.raw`-free but fully qualified: inside a
      // correlated subquery a bare `"id"` is ambiguous against the joined table.
      storeCount: sql<number>`(SELECT COUNT(*) FROM stores JOIN merchants ON merchants.id = stores.merchant_id WHERE merchants.owner_user_id = "users"."id")`,
      productCount: sql<number>`(SELECT COUNT(*) FROM products WHERE products.store_id IN (SELECT stores.id FROM stores JOIN merchants ON merchants.id = stores.merchant_id WHERE merchants.owner_user_id = "users"."id"))`,
      deviceCount: sql<number>`(SELECT COUNT(*) FROM fcm_tokens WHERE fcm_tokens.user_id = "users"."id")`,
    })
    .from(users)
    .where(conditions.length > 0 ? and(...conditions) : sql`1 = 1`)
    .orderBy(desc(users.createdAt))
    .limit(limit);

  return rows.map((r) => ({
    ...r,
    storeCount: Number(r.storeCount ?? 0),
    productCount: Number(r.productCount ?? 0),
    deviceCount: Number(r.deviceCount ?? 0),
  }));
}

// ─── reviews ─────────────────────────────────────────────────────────────────

export type AdminReviewRow = {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  authorName: string;
  status: string;
  createdAt: Date;
  productName: string | null;
  productSlug: string | null;
  storeTitle: string | null;
};

export async function listReviewsForAdmin(
  db: Database,
  opts: { status?: "pending" | "published" | "rejected" | "hidden" | "all"; limit?: number } = {},
): Promise<AdminReviewRow[]> {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 200);
  const conditions = [];
  if (opts.status && opts.status !== "all") conditions.push(eq(productReviews.status, opts.status));

  const rows = await db
    .select({
      id: productReviews.id,
      rating: productReviews.rating,
      title: productReviews.title,
      body: productReviews.body,
      authorName: productReviews.authorName,
      status: productReviews.status,
      createdAt: productReviews.createdAt,
      productName: products.name,
      productSlug: products.slug,
      storeTitle: stores.title,
    })
    .from(productReviews)
    .leftJoin(products, eq(products.id, productReviews.productId))
    .leftJoin(stores, eq(stores.id, productReviews.storeId))
    .where(conditions.length > 0 ? and(...conditions) : sql`1 = 1`)
    .orderBy(desc(productReviews.createdAt))
    .limit(limit);

  return rows.map((r) => ({ ...r, rating: Number(r.rating ?? 0) }));
}

// ─── payments ────────────────────────────────────────────────────────────────

export type AdminPaymentRow = {
  id: string;
  reference: string;
  kind: string;
  status: string;
  amountMinor: number;
  currency: string;
  userEmail: string | null;
  createdAt: string;
};

export async function listPaymentsForAdmin(
  db: Database,
  opts: { status?: "pending" | "succeeded" | "failed" | "all"; limit?: number } = {},
): Promise<AdminPaymentRow[]> {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 200);
  const conditions = [];
  if (opts.status && opts.status !== "all")
    conditions.push(eq(paymentTransactions.status, opts.status));

  const rows = await db
    .select({
      id: paymentTransactions.id,
      reference: paymentTransactions.reference,
      kind: paymentTransactions.kind,
      status: paymentTransactions.status,
      amountMinor: paymentTransactions.amountMinor,
      currency: paymentTransactions.currency,
      userEmail: users.email,
      createdAt: paymentTransactions.createdAt,
    })
    .from(paymentTransactions)
    .leftJoin(users, eq(users.id, paymentTransactions.userId))
    .where(conditions.length > 0 ? and(...conditions) : sql`1 = 1`)
    .orderBy(desc(paymentTransactions.createdAt))
    .limit(limit);

  return rows.map((r) => ({ ...r, amountMinor: Number(r.amountMinor ?? 0) }));
}

/** Totals the payments page shows above the table. */
export async function getPaymentTotals(
  db: Database,
): Promise<{ succeededMinor: number; pendingMinor: number; failedCount: number; count: number }> {
  const rows = await db.all<{
    succeededMinor: number;
    pendingMinor: number;
    failedCount: number;
    count: number;
  }>(sql`SELECT
      COALESCE(SUM(CASE WHEN status = 'succeeded' THEN amount_minor ELSE 0 END), 0) AS succeededMinor,
      COALESCE(SUM(CASE WHEN status = 'pending' THEN amount_minor ELSE 0 END), 0) AS pendingMinor,
      COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failedCount,
      COUNT(*) AS count
    FROM payment_transactions`);
  const r = rows[0];
  return {
    succeededMinor: Number(r?.succeededMinor ?? 0),
    pendingMinor: Number(r?.pendingMinor ?? 0),
    failedCount: Number(r?.failedCount ?? 0),
    count: Number(r?.count ?? 0),
  };
}

// ─── account actions ─────────────────────────────────────────────────────────

export const ACCOUNT_ACTIONS = ["user.suspend", "user.reinstate", "user.promote"] as const;
export type AccountAction = (typeof ACCOUNT_ACTIONS)[number];

/**
 * Change a person's role or status, audited.
 *
 * The guard rails are the point of this function:
 *
 * - **No self-targeting.** Suspending yourself removes the only account that can
 *   undo it; demoting yourself can leave the console with no admin at all.
 * - **Suspending is not deleting.** The row stays, sessions are revoked so a
 *   suspended vendor is signed out everywhere rather than lingering until their
 *   cookie expires, and reinstating reverses all of it.
 * - **Promotion is one-way here.** There is no demote action, because the only
 *   time an admin wants another admin removed is when they have gone rogue —
 *   and that is a database decision, not a button for a tired operator.
 */
export async function changeAccountState(
  db: Database,
  input: {
    action: AccountAction;
    targetUserId: string;
    actorUserId: string;
    reason?: string | null;
  },
): Promise<{ ok: true; action: AccountAction; auditId: string }> {
  if (input.targetUserId === input.actorUserId) {
    throw new ApiError(400, "SELF_TARGET", "You cannot change your own account.");
  }

  const found = await db.select().from(users).where(eq(users.id, input.targetUserId)).limit(1);
  const target = found[0];
  if (!target) throw new ApiError(404, "USER_NOT_FOUND", "That account no longer exists.");

  // An admin outranks a vendor: only an admin may act on an admin, and this
  // action set cannot demote one, so suspending an admin is refused outright.
  if (target.role === "admin" && input.action === "user.suspend") {
    throw new ApiError(400, "TARGET_ADMIN", "An administrator cannot be suspended here.");
  }
  if (input.action === "user.promote" && target.role === "admin") {
    return { ok: true, action: input.action, auditId: "" };
  }

  const now = Date.now();
  const auditId = uuidv7();
  const statements = [];

  switch (input.action) {
    case "user.suspend":
      statements.push(
        db
          .update(users)
          .set({ status: "suspended", updatedAt: new Date(now) })
          .where(eq(users.id, target.id)),
      );
      // A suspended vendor must not keep a live session; otherwise "suspended"
      // means "suspended until your 30-day cookie happens to expire".
      statements.push(db.delete(userSessions).where(eq(userSessions.userId, target.id)));
      break;
    case "user.reinstate":
      statements.push(
        db
          .update(users)
          .set({ status: "active", updatedAt: new Date(now) })
          .where(eq(users.id, target.id)),
      );
      break;
    case "user.promote":
      statements.push(
        db
          .update(users)
          .set({ role: "admin", updatedAt: new Date(now) })
          .where(eq(users.id, target.id)),
      );
      break;
  }

  statements.push(
    db.insert(auditLogs).values({
      id: auditId,
      actorUserId: input.actorUserId,
      action: input.action,
      target: target.id,
      metaJson: JSON.stringify({
        reason: input.reason?.trim().slice(0, 500) || null,
        email: target.email,
        from: input.action === "user.promote" ? target.role : target.status,
      }),
      createdAt: new Date(now),
    }),
  );

  await db.batch(statements as unknown as Parameters<Database["batch"]>[0]);
  return { ok: true, action: input.action, auditId };
}

/** Recent account changes, for the users page's own short trail. */
export async function listRecentAccountActions(db: Database, limit = 10) {
  return db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      target: auditLogs.target,
      metaJson: auditLogs.metaJson,
      createdAt: auditLogs.createdAt,
      actorEmail: users.email,
    })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorUserId))
    .where(
      or(
        eq(auditLogs.action, "user.suspend"),
        eq(auditLogs.action, "user.reinstate"),
        eq(auditLogs.action, "user.promote"),
      ),
    )
    .orderBy(desc(auditLogs.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100));
}
