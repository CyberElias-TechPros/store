import { and, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { uuidv7 } from "~/lib/domain/ids";
import { ApiError } from "~/lib/http";
import { auditLogs, products, reports, stores, users } from "~/lib/db/schema";
import type { Database } from "~/lib/db";

/**
 * Moderation: abuse reports in, enforcement actions out, every action audited.
 *
 * Two invariants the console depends on:
 *
 * 1. **Enforcement is a status flip, never a delete.** A hidden product keeps its
 *    row, its analytics and its enquiry history, so a false positive is undone by
 *    publishing it again. Deleting would also orphan `enquiries` and `daily_stats`.
 * 2. **Every action writes `audit_logs`.** "Who hid my listing and why" is the
 *    first question a vendor asks, and the first question a regulator asks. The
 *    audit row is batched with the action so the two cannot diverge.
 *
 * Public visibility needs no cache invalidation: every public query already
 * filters `status = 'published'` on both product and store, so a flip is instant.
 */

export const REPORT_REASONS = [
  "counterfeit",
  "prohibited-item",
  "offensive-content",
  "wrong-category",
  "scam-or-fraud",
  "other",
] as const;

export const REPORT_STATUSES = ["open", "resolved", "dismissed"] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export type ReportTargetType = "product" | "store";

export const REASON_LABELS: Record<ReportReason, string> = {
  counterfeit: "Looks counterfeit",
  "prohibited-item": "Prohibited item",
  "offensive-content": "Offensive content",
  "wrong-category": "Wrong category",
  "scam-or-fraud": "Scam or fraud",
  other: "Something else",
};

export function isReportReason(value: unknown): value is ReportReason {
  return typeof value === "string" && (REPORT_REASONS as readonly string[]).includes(value);
}

export function isReportStatus(value: unknown): value is ReportStatus {
  return typeof value === "string" && (REPORT_STATUSES as readonly string[]).includes(value);
}

export type ReportRow = {
  id: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  note: string | null;
  status: ReportStatus;
  createdAt: number;
  resolvedAt: number | null;
  targetName: string;
  targetSlug: string;
  targetHref: string;
  storeName: string | null;
};

export type AuditRow = {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  action: string;
  target: string | null;
  reason: string | null;
  reportId: string | null;
  createdAt: number;
};

export type EnforcementAction =
  "product.hide" | "product.publish" | "store.suspend" | "store.reinstate" | "report.dismiss";

/** Every action the app can write to `audit_logs`, in the order a moderator
 *  thinks about them. The console's filter list is derived from this, so a new
 *  enforcement action appears in the filters without a second edit — and a filter
 *  can never offer an action the backend does not record. */
export const ENFORCEMENT_ACTIONS: readonly EnforcementAction[] = [
  "product.hide",
  "product.publish",
  "store.suspend",
  "store.reinstate",
  "report.dismiss",
] as const;

/** Plain-language label per action, matching the merchant rules' wording. */
export const ACTION_LABELS: Record<EnforcementAction, string> = {
  "product.hide": "Listing hidden",
  "product.publish": "Listing republished",
  "store.suspend": "Store suspended",
  "store.reinstate": "Store reinstated",
  "report.dismiss": "Report dismissed",
};

function toReportRow(row: {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  note: string | null;
  status: string;
  createdAt: unknown;
  resolvedAt: unknown;
  productName: string | null;
  productSlug: string | null;
  storeTitle: string | null;
  storeSlug: string | null;
  storeName: string | null;
}): ReportRow {
  const targetType: ReportTargetType = row.targetType === "store" ? "store" : "product";
  const slug = (targetType === "store" ? row.storeSlug : row.productSlug) ?? "";
  return {
    id: row.id,
    targetType,
    targetId: row.targetId,
    reason: isReportReason(row.reason) ? row.reason : "other",
    note: row.note,
    status: isReportStatus(row.status) ? row.status : "open",
    createdAt: toEpochMs(row.createdAt) ?? 0,
    resolvedAt: toEpochMs(row.resolvedAt),
    targetName: (targetType === "store" ? row.storeTitle : row.productName) ?? "(deleted listing)",
    targetSlug: slug,
    targetHref: slug ? `/${targetType}/${slug}` : "",
    storeName: row.storeName,
  };
}

export function toEpochMs(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.getTime();
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Fetch a report with its target's display name resolved. */
export async function getReport(db: Database, id: string): Promise<ReportRow | null> {
  const rows = await db
    .select({
      id: reports.id,
      targetType: reports.targetType,
      targetId: reports.targetId,
      reason: reports.reason,
      note: reports.note,
      status: reports.status,
      createdAt: reports.createdAt,
      resolvedAt: reports.resolvedAt,
      productName: products.name,
      productSlug: products.slug,
      storeTitle: stores.title,
      storeSlug: stores.slug,
      storeName: sql<
        string | null
      >`(SELECT title FROM stores WHERE id = (SELECT store_id FROM products WHERE id = reports.target_id))`,
    })
    .from(reports)
    .leftJoin(products, and(eq(products.id, reports.targetId), eq(reports.targetType, "product")))
    .leftJoin(stores, and(eq(stores.id, reports.targetId), eq(reports.targetType, "store")))
    .where(eq(reports.id, id))
    .limit(1);
  return rows[0] ? toReportRow(rows[0]) : null;
}

export async function listReports(
  db: Database,
  opts: {
    status?: ReportStatus | "all";
    targetType?: ReportTargetType;
    limit?: number;
    offset?: number;
  } = {},
): Promise<{ rows: ReportRow[]; total: number; openCount: number }> {
  const status = opts.status ?? "open";
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 100);
  const offset = Math.max(opts.offset ?? 0, 0);

  const conditions = [];
  if (status !== "all") conditions.push(eq(reports.status, status));
  if (opts.targetType) conditions.push(eq(reports.targetType, opts.targetType));

  const rows = await db
    .select({
      id: reports.id,
      targetType: reports.targetType,
      targetId: reports.targetId,
      reason: reports.reason,
      note: reports.note,
      status: reports.status,
      createdAt: reports.createdAt,
      resolvedAt: reports.resolvedAt,
      productName: products.name,
      productSlug: products.slug,
      storeTitle: stores.title,
      storeSlug: stores.slug,
      storeName: sql<
        string | null
      >`(SELECT title FROM stores WHERE id = (SELECT store_id FROM products WHERE id = reports.target_id))`,
    })
    .from(reports)
    .leftJoin(products, and(eq(products.id, reports.targetId), eq(reports.targetType, "product")))
    .leftJoin(stores, and(eq(stores.id, reports.targetId), eq(reports.targetType, "store")))
    .where(conditions.length > 0 ? and(...conditions) : sql`1 = 1`)
    .orderBy(desc(reports.createdAt))
    .limit(limit)
    .offset(offset);

  const counts = await db
    .select({
      open: sql<number>`(SELECT COUNT(*) FROM reports WHERE status = 'open')`,
      total: sql<number>`(SELECT COUNT(*) FROM reports)`,
    })
    .from(reports)
    .limit(1);

  return {
    rows: rows.map(toReportRow),
    total: Number(counts[0]?.total ?? 0),
    openCount: Number(counts[0]?.open ?? 0),
  };
}

/**
 * Precedent for one target: what has been reported about it before, and how
 * those reports ended.
 *
 * A moderation decision that ignores history is how inconsistent rulings happen
 * — the same vendor treated as a first offender twice. This is the one aggregate
 * the report detail screen needs to say "first report" or "third this quarter"
 * without a moderator counting rows by eye. It counts reports against the target
 * only; the actions taken are read from the audit trail, which is append-only.
 */
export async function getTargetPrecedent(
  db: Database,
  targetId: string,
): Promise<{
  lifetime: number;
  actedOn: number;
  dismissed: number;
  firstReportAt: number | null;
  lastReportAt: number | null;
}> {
  const rows = await db
    .select({
      lifetime: sql<number>`COUNT(*)`,
      actedOn: sql<number>`SUM(CASE WHEN ${reports.status} = 'resolved' THEN 1 ELSE 0 END)`,
      dismissed: sql<number>`SUM(CASE WHEN ${reports.status} = 'dismissed' THEN 1 ELSE 0 END)`,
      first: sql<string | null>`MIN(${reports.createdAt})`,
      last: sql<string | null>`MAX(${reports.createdAt})`,
    })
    .from(reports)
    .where(eq(reports.targetId, targetId));
  const row = rows[0];
  return {
    lifetime: Number(row?.lifetime ?? 0),
    actedOn: Number(row?.actedOn ?? 0),
    dismissed: Number(row?.dismissed ?? 0),
    firstReportAt: toEpochMs(row?.first) ?? null,
    lastReportAt: toEpochMs(row?.last) ?? null,
  };
}

/**
 * File a report. Existence is checked first: without it anyone could file
 * reports against invented ids and bury the queue in junk. Duplicate open
 * reports for the same (target, reason) collapse into the first one, so a buyer
 * tapping the button five times — or a script doing it five thousand times —
 * produces one item for the moderator.
 */
export async function createReport(
  db: Database,
  input: {
    targetType: ReportTargetType;
    targetId: string;
    reason: ReportReason;
    note?: string | null;
  },
): Promise<{ id: string; created: boolean; targetName: string }> {
  const target = await findReportTarget(db, input.targetType, input.targetId);
  if (!target) throw new ApiError(404, "NOT_FOUND", "That listing does not exist.");

  const existing = await db
    .select({ id: reports.id })
    .from(reports)
    .where(
      and(
        eq(reports.targetId, input.targetId),
        eq(reports.reason, input.reason),
        eq(reports.status, "open"),
      ),
    )
    .limit(1);
  if (existing[0]) return { id: existing[0].id, created: false, targetName: target.name };

  const id = uuidv7();
  const now = Date.now();
  const note = input.note?.trim();
  await db.insert(reports).values({
    id,
    targetType: input.targetType,
    targetId: input.targetId,
    reason: input.reason,
    note: note ? note.slice(0, 1_000) : null,
    status: "open",
    createdAt: new Date(now),
  });
  return { id, created: true, targetName: target.name };
}

export async function findReportTarget(
  db: Database,
  targetType: ReportTargetType,
  targetId: string,
): Promise<{ id: string; name: string; slug: string } | null> {
  if (targetType === "store") {
    const rows = await db
      .select({ id: stores.id, name: stores.title, slug: stores.slug })
      .from(stores)
      .where(eq(stores.id, targetId))
      .limit(1);
    return rows[0] ?? null;
  }
  const rows = await db
    .select({ id: products.id, name: products.name, slug: products.slug })
    .from(products)
    .where(eq(products.id, targetId))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Enforcement. `hide`/`suspend` pull a listing from every public route;
 * `publish`/`reinstate` put it back. All of them close the report that prompted
 * them (when there was one) and write the audit row in the same batch.
 */
export async function applyEnforcement(
  db: Database,
  input: {
    action: EnforcementAction;
    targetId: string;
    actorUserId: string | null;
    reason?: string | null;
    reportId?: string | null;
  },
): Promise<{ ok: true; action: EnforcementAction; auditId: string }> {
  const now = Date.now();
  const auditId = uuidv7();
  const statements = [];

  switch (input.action) {
    case "product.hide":
      statements.push(
        db.update(products).set({ status: "hidden" }).where(eq(products.id, input.targetId)),
      );
      break;
    case "product.publish":
      statements.push(
        db
          .update(products)
          .set({ status: "published", publishedAt: sql`COALESCE(${products.publishedAt}, ${now})` })
          .where(eq(products.id, input.targetId)),
      );
      break;
    case "store.suspend":
      statements.push(
        db.update(stores).set({ status: "suspended" }).where(eq(stores.id, input.targetId)),
      );
      break;
    case "store.reinstate":
      statements.push(
        db.update(stores).set({ status: "published" }).where(eq(stores.id, input.targetId)),
      );
      break;
    case "report.dismiss":
      break;
  }

  if (input.reportId) {
    statements.push(
      db
        .update(reports)
        .set({
          status: input.action === "report.dismiss" ? "dismissed" : "resolved",
          resolvedAt: new Date(now),
        })
        .where(and(eq(reports.id, input.reportId), eq(reports.status, "open"))),
    );
  }

  statements.push(
    db.insert(auditLogs).values({
      id: auditId,
      actorUserId: input.actorUserId,
      action: input.action,
      target: input.targetId,
      metaJson: JSON.stringify({
        reason: input.reason?.trim().slice(0, 500) || null,
        reportId: input.reportId ?? null,
      }),
      createdAt: new Date(now),
    }),
  );

  await db.batch(statements as unknown as Parameters<Database["batch"]>[0]);
  return { ok: true, action: input.action, auditId };
}

/**
 * The trail, newest first.
 *
 * `sinceMs` exists so the console's "last 7 / 30 days" filters are queries and
 * not client-side guesses over a truncated page — an audit log that can only be
 * read in one fixed window is not much of a record. The limit is capped at 500:
 * enough for an export a regulator would accept, small enough that one request
 * cannot page the whole table into a Worker's memory.
 */
export async function listAuditLog(
  db: Database,
  opts: {
    limit?: number;
    action?: EnforcementAction;
    targetId?: string;
    sinceMs?: number;
    /** Exact email. `system` rows (actorUserId null) are only reachable with no
     *  actor filter, which is what "anyone" means in the console. */
    actorEmail?: string;
  } = {},
): Promise<AuditRow[]> {
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 500);
  const conditions = [];
  if (opts.action) conditions.push(eq(auditLogs.action, opts.action));
  if (opts.targetId) conditions.push(eq(auditLogs.target, opts.targetId));
  if (opts.sinceMs) conditions.push(gte(auditLogs.createdAt, new Date(opts.sinceMs)));
  if (opts.actorEmail) conditions.push(eq(users.email, opts.actorEmail));
  const rows = await db
    .select({
      id: auditLogs.id,
      actorUserId: auditLogs.actorUserId,
      actorEmail: users.email,
      action: auditLogs.action,
      target: auditLogs.target,
      metaJson: auditLogs.metaJson,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorUserId))
    .where(conditions.length > 0 ? and(...conditions) : sql`1 = 1`)
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);

  return rows.map((r) => {
    let reason: string | null = null;
    let reportId: string | null = null;
    if (r.metaJson) {
      try {
        const meta = JSON.parse(r.metaJson) as { reason?: string | null; reportId?: string | null };
        reason = meta.reason ?? null;
        reportId = meta.reportId ?? null;
      } catch {
        reason = null;
      }
    }
    return {
      id: r.id,
      actorUserId: r.actorUserId,
      actorEmail: r.actorEmail,
      action: r.action,
      target: r.target,
      reason,
      reportId,
      createdAt: toEpochMs(r.createdAt) ?? 0,
    };
  });
}

/**
 * The most recent moderation reason recorded against a target, as the vendor
 * should read it.
 *
 * A listing that has been hidden is a dead end for the vendor who owns it: the
 * editor opens, the save fails with "hidden by moderation", and nothing says
 * why. Jiji's editor shows the rejection reason in the form itself, and that is
 * the whole difference between a vendor who fixes the problem and a vendor who
 * opens a ticket.
 *
 * The reason is already written — `applyEnforcement` records it in
 * `audit_logs.meta_json` — so this is a reader, not new data. It returns null
 * when there is no reason (an enforcement applied without one, which the
 * console allows) and when the target has never been moderated, so the caller
 * renders nothing rather than an empty box.
 *
 * Deliberately NOT the vendor's own report history: the reason a moderator gave
 * is the actionable sentence, and the report that triggered it is already
 * visible to the vendor on the listing's report trail.
 */
export async function latestEnforcementReason(
  db: Database,
  targetId: string,
): Promise<{ reason: string | null; action: EnforcementAction; at: number } | null> {
  const rows = await db
    .select({
      action: auditLogs.action,
      metaJson: auditLogs.metaJson,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .where(and(eq(auditLogs.target, targetId), ne(auditLogs.action, "report.dismiss")))
    // `created_at` is millisecond precision, so two enforcements applied in the
    // same millisecond tie. The `id` tiebreak is a UUIDv7, which is ordered at
    // millisecond granularity but random within one — so it makes the order
    // *stable between reads* rather than *correct*. Two enforcements in the
    // same millisecond is genuinely ambiguous, and both reasons are true of the
    // listing; what must not happen is the answer changing between two loads of
    // the same page, which this prevents.
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  // The reason lives in JSON because the audit row carries other context too.
  // A malformed blob is not worth throwing over: the caller shows nothing.
  let reason: string | null = null;
  try {
    const meta = JSON.parse(row.metaJson ?? "{}") as { reason?: unknown };
    if (typeof meta.reason === "string" && meta.reason.trim()) reason = meta.reason.trim();
  } catch {
    reason = null;
  }

  return {
    reason,
    action: row.action as EnforcementAction,
    at: toEpochMs(row.createdAt) ?? 0,
  };
}

export async function countOpenReports(db: Database): Promise<number> {
  const rows = await db
    .select({ n: sql<number>`COUNT(*)` })
    .from(reports)
    .where(eq(reports.status, "open"));
  return Number(rows[0]?.n ?? 0);
}

/**
 * Current state of a batch of report targets. The queue shows it so a moderator
 * can see "already hidden" without opening each report — the most common reason
 * a report is stale is that someone acted on the listing first.
 */
export async function listTargets(
  db: Database,
  ids: string[],
): Promise<Map<string, { kind: ReportTargetType; name: string; slug: string; status: string }>> {
  const map = new Map<
    string,
    { kind: ReportTargetType; name: string; slug: string; status: string }
  >();
  const unique = [...new Set(ids)].filter(Boolean);
  if (unique.length === 0) return map;

  const productRows = await db
    .select({ id: products.id, name: products.name, slug: products.slug, status: products.status })
    .from(products)
    .where(inArray(products.id, unique));
  for (const r of productRows) {
    map.set(r.id, { kind: "product", name: r.name, slug: r.slug, status: r.status });
  }

  const storeIds = unique.filter((id) => !map.has(id));
  if (storeIds.length > 0) {
    const storeRows = await db
      .select({ id: stores.id, name: stores.title, slug: stores.slug, status: stores.status })
      .from(stores)
      .where(inArray(stores.id, storeIds));
    for (const r of storeRows) {
      map.set(r.id, { kind: "store", name: r.name, slug: r.slug, status: r.status });
    }
  }

  return map;
}

/**
 * Everything a moderator needs about one target, in one query round trip.
 * Kept in the service (not the route) so the shape is unit-testable and the
 * console page stays presentational.
 */
export async function getModerationTarget(
  db: Database,
  targetType: ReportTargetType,
  targetId: string,
): Promise<{
  kind: ReportTargetType;
  id: string;
  name: string;
  slug: string;
  status: string;
  href: string;
  storeTitle: string | null;
  storeStatus: string | null;
  viewCount: number | null;
  waClicks: number | null;
  createdAt: number;
  /** Product targets only. Bait pricing is a named breach, so the ruling screen
   *  has to be able to read the price without opening a second tab. */
  priceMinor: number | null;
  currency: string | null;
} | null> {
  if (targetType === "store") {
    const rows = await db
      .select({
        id: stores.id,
        name: stores.title,
        slug: stores.slug,
        status: stores.status,
        createdAt: stores.createdAt,
        productCount: sql<number>`(SELECT COUNT(*) FROM products WHERE store_id = ${stores.id})`,
        waClicks: stores.waClicks,
      })
      .from(stores)
      .where(eq(stores.id, targetId))
      .limit(1);
    const r = rows[0];
    if (!r) return null;
    return {
      kind: "store",
      id: r.id,
      name: r.name,
      slug: r.slug,
      status: r.status,
      href: `/store/${r.slug}`,
      storeTitle: r.name,
      storeStatus: r.status,
      viewCount: Number(r.productCount ?? 0),
      waClicks: Number(r.waClicks ?? 0),
      createdAt: toEpochMs(r.createdAt) ?? 0,
      priceMinor: null,
      currency: null,
    };
  }

  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      slug: products.slug,
      status: products.status,
      createdAt: products.createdAt,
      viewCount: products.viewCount,
      waClicks: products.waClicks,
      priceMinor: products.priceMinor,
      currency: products.currency,
      storeTitle: stores.title,
      storeStatus: stores.status,
    })
    .from(products)
    .leftJoin(stores, eq(stores.id, products.storeId))
    .where(eq(products.id, targetId))
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  return {
    kind: "product",
    id: r.id,
    name: r.name,
    slug: r.slug,
    status: r.status,
    href: `/product/${r.slug}`,
    storeTitle: r.storeTitle,
    storeStatus: r.storeStatus,
    viewCount: Number(r.viewCount ?? 0),
    waClicks: Number(r.waClicks ?? 0),
    createdAt: toEpochMs(r.createdAt) ?? 0,
    priceMinor: r.priceMinor === null ? null : Number(r.priceMinor),
    currency: r.currency,
  };
}
