import { eq } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { storeManagers } from "~/lib/db/schema";

/**
 * The manager assigned to a vendor's store (docs/jiji-feature-gap-analysis.md #41).
 *
 * The spec sells "a personal manager" as a reward on the top plan tiers. The gap
 * analysis was right that this is a staffing decision rather than a build — but
 * the *record* of who is assigned is not, and without it a vendor has nobody to
 * contact and the platform cannot say whether the promise was kept.
 *
 * So this is deliberately narrow: who looks after a store, and how to reach them.
 * It creates no inbox and routes no messages. Those are the staffing decision,
 * and pretending otherwise would be selling a feature that does not exist.
 */

export type AssignedManager = {
  managerUserId: string;
  contact: string;
  note: string | null;
};

/**
 * The manager a vendor should contact, or null.
 *
 * Null renders nothing at all. A store with no manager assigned must not
 * advertise one: "contact your manager" with no manager behind it is the same
 * offence as an invented claim, and a vendor who follows it finds a dead end.
 */
export async function getStoreManager(
  db: Database,
  storeId: string,
): Promise<AssignedManager | null> {
  const [row] = await db
    .select({
      managerUserId: storeManagers.managerUserId,
      contact: storeManagers.contact,
      note: storeManagers.note,
    })
    .from(storeManagers)
    .where(eq(storeManagers.storeId, storeId))
    .limit(1);
  return row ?? null;
}

/** Assign, or replace, the manager of one store. */
export async function assignStoreManager(
  db: Database,
  input: { storeId: string; managerUserId: string; contact: string; note?: string | null },
): Promise<void> {
  const now = new Date();
  const [existing] = await db
    .select({ id: storeManagers.id })
    .from(storeManagers)
    .where(eq(storeManagers.storeId, input.storeId))
    .limit(1);

  if (existing) {
    await db
      .update(storeManagers)
      .set({
        managerUserId: input.managerUserId,
        contact: input.contact,
        note: input.note ?? null,
        updatedAt: now,
      })
      .where(eq(storeManagers.id, existing.id));
    return;
  }

  await db.insert(storeManagers).values({
    id: `mgr-${input.storeId}`,
    storeId: input.storeId,
    managerUserId: input.managerUserId,
    contact: input.contact,
    note: input.note ?? null,
    createdAt: now,
    updatedAt: now,
  });
}

/**
 * Remove the assignment, so a store stops advertising a manager who has left.
 *
 * Deleting rather than leaving a stale row matters: a vendor who rings a number
 * for someone who has moved on learns the platform does not know its own staff.
 */
export async function unassignStoreManager(db: Database, storeId: string): Promise<boolean> {
  // `returning()` rather than a driver's row count: the count field is not the
  // same name on every driver this codebase runs against, and an `undefined`
  // compared to zero reads as "a row was deleted" when nothing was.
  const removed = await db
    .delete(storeManagers)
    .where(eq(storeManagers.storeId, storeId))
    .returning({ id: storeManagers.id });
  return removed.length > 0;
}

/** Every store one manager looks after, for the staff member's own list. */
export async function storesManagedBy(
  db: Database,
  managerUserId: string,
): Promise<{ storeId: string; contact: string }[]> {
  return db
    .select({ storeId: storeManagers.storeId, contact: storeManagers.contact })
    .from(storeManagers)
    .where(eq(storeManagers.managerUserId, managerUserId));
}
