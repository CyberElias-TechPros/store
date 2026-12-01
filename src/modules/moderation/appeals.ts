import { and, desc, eq, inArray } from "drizzle-orm";
import { uuidv7 } from "~/lib/domain/ids";
import { ApiError } from "~/lib/http";
import type { Database } from "~/lib/db";
import { appeals, auditLogs, products, stores } from "~/lib/db/schema";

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

  const existing = await db
    .select({ id: appeals.id })
    .from(appeals)
    .where(
      and(
        eq(appeals.targetType, input.targetType),
        eq(appeals.targetId, input.targetId),
        eq(appeals.status, "open"),
      ),
    )
    .limit(1);
  if (existing[0]) {
    throw new ApiError(
      409,
      "APPEAL_EXISTS",
      "There is already an open appeal on this — we are on it.",
    );
  }

  const id = uuidv7();
  await db.insert(appeals).values({
    id,
    storeId: input.storeId,
    targetType: input.targetType,
    targetId: input.targetId,
    message,
  });
  await db.insert(auditLogs).values({
    id: uuidv7(),
    actorUserId: null,
    action: "appeal.opened",
    target: input.targetId,
    metaJson: JSON.stringify({ appealId: id, storeId: input.storeId }),
    createdAt: new Date(),
  });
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
    .orderBy(desc(appeals.createdAt));
  const out: Record<string, AppealStatus> = {};
  for (const r of rows) {
    // Newest first, so the first write per target wins: the latest word on a
    // listing is the one a merchant should see next to it.
    out[`${r.targetType}:${r.targetId}`] ??= r.status;
  }
  return out;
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
  const statements: unknown[] = [
    db
      .update(appeals)
      .set({ status: input.decision, decidedByUserId: input.actorUserId, updatedAt: new Date(now) })
      .where(eq(appeals.id, appeal.id)),
    db.insert(auditLogs).values({
      id: auditId,
      actorUserId: input.actorUserId,
      action,
      target: appeal.targetId,
      metaJson: JSON.stringify({ appealId: appeal.id, storeId: appeal.storeId }),
      createdAt: new Date(now),
    }),
  ];
  if (input.decision === "overturned") {
    // Overturning means the enforcement was wrong, so the target goes back
    // live in the same batch — a republish without the trail, or a trail
    // without the republish, are both lies half told.
    statements.push(
      appeal.targetType === "product"
        ? db.update(products).set({ status: "published" }).where(eq(products.id, appeal.targetId))
        : db.update(stores).set({ status: "published" }).where(eq(stores.id, appeal.targetId)),
    );
  }
  await db.batch(statements as unknown as Parameters<Database["batch"]>[0]);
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
