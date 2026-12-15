/**
 * Clearing a day's report queue in one pass — without making bulk action easy to
 * do by accident.
 *
 * Volume is the moderation problem nobody warns you about: forty reports of the
 * same spam listing arrive overnight, each one individually correct and
 * collectively a day's work. The per-row console handles the interesting case; it
 * fails at the boring one.
 *
 * So this module exists, and it is deliberately narrow:
 *
 *   - **Only dismissal can be bulk.** Hiding a listing or suspending a shop takes
 *     away somebody's livelihood, and a mis-click that does forty of those is not
 *     recoverable by an apology. Dismissal restores the status quo; the others
 *     stay one at a time.
 *   - **Every report gets a reason, and the reason is required.** Ten characters
 *     minimum, written once, copied to every audit row. The audit trail is the
 *     product's defence when a seller asks why their report was closed.
 *   - **Only open reports.** Already-resolved rows are skipped and reported back,
 *     not silently re-stamped.
 *   - **A hard cap of fifty.** A larger batch is refused rather than truncated,
 *     because a truncated batch teaches the operator that the button half-works.
 *
 * The plan is a pure function so the rules above are testable without a database.
 */

import { inArray } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { reports } from "~/lib/db/schema";
import { applyEnforcement } from "./service";

export const BULK_DISMISS_LIMIT = 50;
export const BULK_REASON_MIN_LENGTH = 10;

export type BulkPlan =
  | { ok: false; problem: "no_reports" | "reason_too_short" | "too_many" }
  | { ok: true; dismiss: string[]; skipped: Array<{ id: string; why: string }> };

/**
 * Decide what a batch would do before it does anything.
 *
 * Ids are deduped first: a form that submits the same checkbox twice (a browser
 * quirk, a double tap) must not double-write an audit row for one decision.
 */
export function planBulkDismiss(
  rows: Array<{ id: string; status: string }>,
  input: { reportIds: string[]; reason: string },
): BulkPlan {
  const ids = [...new Set(input.reportIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) return { ok: false, problem: "no_reports" };
  if (input.reason.trim().length < BULK_REASON_MIN_LENGTH) {
    return { ok: false, problem: "reason_too_short" };
  }
  if (ids.length > BULK_DISMISS_LIMIT) return { ok: false, problem: "too_many" };

  const byId = new Map(rows.map((row) => [row.id, row]));
  const dismiss: string[] = [];
  const skipped: Array<{ id: string; why: string }> = [];

  for (const id of ids) {
    const row = byId.get(id);
    if (!row) {
      skipped.push({ id, why: "report not found" });
      continue;
    }
    if (row.status !== "open") {
      skipped.push({ id, why: `already ${row.status}` });
      continue;
    }
    dismiss.push(id);
  }

  return { ok: true, dismiss, skipped };
}

export type BulkDismissResult =
  | { ok: true; dismissed: number; skipped: Array<{ id: string; why: string }>; auditIds: string[] }
  | { ok: false; problem: string };

/**
 * Apply a planned batch. One audit row per report, written through the same
 * `applyEnforcement` path as a single dismissal — so a bulk decision and an
 * individual one are indistinguishable in the trail, which is the point.
 */
export async function dismissReportsBulk(
  db: Database,
  input: { reportIds: string[]; actorUserId: string; reason: string },
): Promise<BulkDismissResult> {
  const ids = [...new Set(input.reportIds.map((id) => id.trim()).filter(Boolean))].slice(0, 200);
  if (ids.length === 0) return { ok: false, problem: "no_reports" };

  const rows = await db
    .select({ id: reports.id, status: reports.status, targetId: reports.targetId })
    .from(reports)
    .where(inArray(reports.id, ids));

  const plan = planBulkDismiss(rows, { reportIds: ids, reason: input.reason });
  if (!plan.ok) return { ok: false, problem: plan.problem };

  const targets = new Map(rows.map((row) => [row.id, row.targetId]));
  const auditIds: string[] = [];
  for (const reportId of plan.dismiss) {
    const result = await applyEnforcement(db, {
      action: "report.dismiss",
      targetId: targets.get(reportId) ?? "",
      actorUserId: input.actorUserId,
      reason: input.reason.trim(),
      reportId,
    });
    auditIds.push(result.auditId);
  }

  return { ok: true, dismissed: plan.dismiss.length, skipped: plan.skipped, auditIds };
}
