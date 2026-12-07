import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { uuidv7 } from "~/lib/domain/ids";
import { ApiError } from "~/lib/http";
import type { Database } from "~/lib/db";
import { appeals, products, stores } from "~/lib/db/schema";

/**
 * Merchant appeals against enforcement.
 *
 * The merchant rules promise a human review and a way to contest a hiding or a
 * suspension; until now that way was an email address. These three functions
 * give it a shape inside the product: a row the merchant creates against a
 * target that was actually enforced, an admin queue, and a decision that
 * writes its own audit trail. Overturning republishes the target in the same
 * statement batch as the audit row, so the trail and the effect cannot
 * disagree — the same invariant applyEnforcement keeps.
 */

export const appealInputSchema = z.object({ message: z.string().trim().min(20).max(2000) });

export const APPEAL_STATUSES = ["open", "upheld", "overturned"] as const;
export type AppealStatus = (typeof APPEAL_STATUSES)[number];

export async function createAppeal(
  db: Database,
  input: { storeId: string; targetType: "product" | "store"; targetId: string; message: string },
): Promise<{ id: string }> {
  const message = input.message.trim();
  if (message.length < 20) {
    throw new ApiError(400, "APPEAL_TOO_SHORT", "Tell us what we got wrong — at least a sentence.");
  }
  if (message.length > 2000) {
    throw new ApiError(400, "APPEAL_TOO_LONG", "Keep it under 2,000 characters.");
  }

  // An appeal is only possible against something this store owns that was
  // actually enforced. A published listing has nothing to appeal, and an
  // appeal against a stranger's hiding would be a support ticket with
  // delusions of grandeur.
  const owned =
    input.targetType === "product"
      ? await db
          .select({ id: products.id, status: products.status })
          .from(products)
          .where(and(eq(products.id, input.targetId), eq(products.storeId, input.storeId)))
          .limit(1)
      : await db
          .select({ id: stores.id, status: stores.status })
          .from(stores)
          .where(and(eq(stores.id, input.targetId), eq(stores.id, input.storeId)))
          .limit(1);
  const target = owned[0];
  if (!target) throw new ApiError(404, "NOT_FOUND", "No such listing in your store.");
  if (target.status !== "hidden" && target.status !== "suspended") {
    throw new ApiError(409, "NOTHING_ENFORCED", "That is live — there is nothing to appeal.");
  }

  const id = uuidv7();
  const now = Date.now();
  const client = db.$client;
  // The guarded insert and its audit row are one serialized write. A retry
  // from the web or phone can't leave two open appeals or an orphan audit row.
  const targetStillEnforced =
    input.targetType === "product"
      ? client.prepare(`INSERT INTO appeals (id, store_id, target_type, target_id, message, created_at, updated_at)
        SELECT ?, store_id, 'product', id, ?, ?, ? FROM products AS p
        WHERE id = ? AND store_id = ? AND status = 'hidden' AND NOT EXISTS (
          SELECT 1 FROM appeals WHERE target_type = 'product' AND target_id = p.id AND status = 'open'
        ) RETURNING id`)
      : client.prepare(`INSERT INTO appeals (id, store_id, target_type, target_id, message, created_at, updated_at)
        SELECT ?, id, 'store', id, ?, ?, ? FROM stores AS s
        WHERE id = ? AND id = ? AND status = 'suspended' AND NOT EXISTS (
          SELECT 1 FROM appeals WHERE target_type = 'store' AND target_id = s.id AND status = 'open'
        ) RETURNING id`);
  const [result] = await client.batch<{ id: string }>([
    targetStillEnforced.bind(id, message, now, now, input.targetId, input.storeId),
    client
      .prepare(
        `INSERT INTO audit_logs (id, action, target, meta_json, created_at)
        SELECT ?, 'appeal.opened', target_id, ?, ? FROM appeals WHERE id = ?`,
      )
      .bind(uuidv7(), JSON.stringify({ appealId: id, storeId: input.storeId }), now, id),
  ]);
  if (!result?.results[0]) {
    const status = await latestAppealStatus(db, input.storeId, input.targetType, input.targetId);
    if (status === "open")
      throw new ApiError(
        409,
        "APPEAL_EXISTS",
        "There is already an open appeal. Refresh to see its status.",
      );
    throw new ApiError(
      409,
      "NOTHING_ENFORCED",
      "This action is no longer in place. Refresh to see its status.",
    );
  }
  return { id };
}

/** The admin queue: open appeals first, newest first, with the target's name
 *  and the store it belongs to so a decision never needs a second query. */
export async function listAppeals(
  db: Database,
  opts: { status?: AppealStatus; limit?: number } = {},
) {
  const limit = Math.min(opts.limit ?? 50, 500);
  const rows = await db
    .select({
      id: appeals.id,
      status: appeals.status,
      targetType: appeals.targetType,
      targetId: appeals.targetId,
      message: appeals.message,
      storeId: appeals.storeId,
      storeTitle: stores.title,
      storeSlug: stores.slug,
      createdAt: appeals.createdAt,
      decidedByUserId: appeals.decidedByUserId,
    })
    .from(appeals)
    .innerJoin(stores, eq(stores.id, appeals.storeId))
    .where(opts.status ? eq(appeals.status, opts.status) : undefined)
    .orderBy(desc(appeals.createdAt))
    .limit(limit);

  const names = await targetNames(db, rows);
  return rows.map((r) => ({
    ...r,
    targetName: names[`${r.targetType}:${r.targetId}`] ?? "(removed)",
  }));
}

/** A merchant's own appeals, for the chip beside a hidden listing. */
export async function listAppealStatusForStore(
  db: Database,
  storeId: string,
): Promise<Record<string, AppealStatus>> {
  const rows = await db
    .select({
      targetType: appeals.targetType,
      targetId: appeals.targetId,
      status: appeals.status,
      createdAt: appeals.createdAt,
    })
    .from(appeals)
    .where(eq(appeals.storeId, storeId))
    .orderBy(desc(appeals.createdAt), desc(appeals.id));
  const out: Record<string, AppealStatus> = {};
  for (const r of rows) {
    // Newest first, so the first write per target wins: the latest word on a
    // listing is the one a merchant should see next to it.
    out[`${r.targetType}:${r.targetId}`] ??= r.status;
  }
  return out;
}

export async function latestAppealStatus(
  db: Database,
  storeId: string,
  targetType: "product" | "store",
  targetId: string,
): Promise<AppealStatus | null> {
  const [row] = await db
    .select({ status: appeals.status })
    .from(appeals)
    .where(
      and(
        eq(appeals.storeId, storeId),
        eq(appeals.targetType, targetType),
        eq(appeals.targetId, targetId),
      ),
    )
    .orderBy(desc(appeals.createdAt), desc(appeals.id))
    .limit(1);
  return row?.status ?? null;
}

export async function decideAppeal(
  db: Database,
  input: { appealId: string; decision: "upheld" | "overturned"; actorUserId: string },
): Promise<{ ok: true; action: string }> {
  const row = await db.select().from(appeals).where(eq(appeals.id, input.appealId)).limit(1);
  const appeal = row[0];
  if (!appeal) throw new ApiError(404, "NOT_FOUND", "No such appeal.");
  if (appeal.status !== "open") {
    throw new ApiError(409, "ALREADY_DECIDED", "This appeal was already decided.");
  }

  const now = Date.now();
  const auditId = uuidv7();
  const action = input.decision === "overturned" ? "appeal.overturned" : "appeal.upheld";
  const client = db.$client;
  const hideAction = appeal.targetType === "product" ? "product.hide" : "store.suspend";
  const requireCurrentEnforcement = input.decision === "overturned" ? 1 : 0;
  const writes = [
    client
      .prepare(
        `INSERT INTO audit_logs (id, actor_user_id, action, target, meta_json, created_at)
      SELECT ?, ?, ?, target_id, ?, ? FROM appeals AS a WHERE id = ? AND status = 'open'
        AND (? = 0 OR NOT EXISTS (SELECT 1 FROM audit_logs WHERE target = a.target_id
          AND action = ? AND created_at > a.created_at)) RETURNING id`,
      )
      .bind(
        auditId,
        input.actorUserId,
        action,
        JSON.stringify({ appealId: appeal.id, storeId: appeal.storeId }),
        now,
        appeal.id,
        requireCurrentEnforcement,
        hideAction,
      ),
    client
      .prepare(
        `UPDATE appeals SET status = ?, decided_by_user_id = ?, updated_at = ?
      WHERE id = ? AND EXISTS (SELECT 1 FROM audit_logs WHERE id = ?)`,
      )
      .bind(input.decision, input.actorUserId, now, appeal.id, auditId),
  ];
  if (input.decision === "overturned") {
    writes.push(
      appeal.targetType === "product"
        ? client
            .prepare(
              `UPDATE products SET status = 'published' WHERE id = ? AND store_id = ? AND status = 'hidden'
          AND EXISTS (SELECT 1 FROM audit_logs WHERE id = ?)`,
            )
            .bind(appeal.targetId, appeal.storeId, auditId)
        : client
            .prepare(
              `UPDATE stores SET status = 'published' WHERE id = ? AND id = ? AND status = 'suspended'
          AND EXISTS (SELECT 1 FROM audit_logs WHERE id = ?)`,
            )
            .bind(appeal.targetId, appeal.storeId, auditId),
    );
  }
  const [result] = await client.batch<{ id: string }>(writes);
  if (!result?.results[0]) {
    if (input.decision === "overturned") {
      const stillOpen = await db
        .select({ status: appeals.status })
        .from(appeals)
        .where(eq(appeals.id, appeal.id))
        .limit(1);
      if (stillOpen[0]?.status === "open") {
        throw new ApiError(
          409,
          "NEWER_ENFORCEMENT",
          "A newer moderation action prevents reinstating from this appeal. Review that action first.",
        );
      }
    }
    throw new ApiError(409, "ALREADY_DECIDED", "This appeal was already decided.");
  }
  return { ok: true, action };
}

async function targetNames(
  db: Database,
  rows: { targetType: string; targetId: string }[],
): Promise<Record<string, string>> {
  const productIds = rows.filter((r) => r.targetType === "product").map((r) => r.targetId);
  const storeIds = rows.filter((r) => r.targetType === "store").map((r) => r.targetId);
  const out: Record<string, string> = {};
  if (productIds.length) {
    const p = await db
      .select({ id: products.id, name: products.name })
      .from(products)
      .where(inArray(products.id, productIds));
    for (const r of p) out[`product:${r.id}`] = r.name;
  }
  if (storeIds.length) {
    const s = await db
      .select({ id: stores.id, title: stores.title })
      .from(stores)
      .where(inArray(stores.id, storeIds));
    for (const r of s) out[`store:${r.id}`] = r.title;
  }
  return out;
}
