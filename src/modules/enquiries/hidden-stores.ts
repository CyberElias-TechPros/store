import { eq, inArray } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { stores, users } from "~/lib/db/schema";

/**
 * "Hide this store" — the buyer's own filter (docs/jiji-feature-gap-analysis.md #22).
 *
 * The spec asked for a hide control. It is stored on the buyer rather than on
 * the store, because the thing being changed is what *one buyer* sees, and the
 * alternative — a report — asks a moderator to judge a store one shopper finds
 * noisy. Neither is right for "stop showing me this shop".
 *
 * It is stored as a JSON array on the user row rather than a table: the list is
 * small, it is only ever read whole (to filter a results page), and a join per
 * listing would be a cost on the hottest query in the product for a feature most
 * buyers never touch.
 */

/** A hard ceiling, so the array cannot grow without limit on a shared account. */
export const MAX_HIDDEN_STORES = 200;

export function hiddenStoresOf(user: { hiddenStoreIdsJson: string | null }): string[] {
  if (!user.hiddenStoreIdsJson) return [];
  try {
    const parsed: unknown = JSON.parse(user.hiddenStoreIdsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string");
  } catch {
    return [];
  }
}

/** The buyer's hidden stores, newest first — the order the list is shown in. */
export async function listHiddenStores(
  db: Database,
  userId: string,
): Promise<{ storeId: string; storeTitle: string; storeSlug: string; hiddenAt: string }[]> {
  const [user] = await db
    .select({ hiddenStoreIdsJson: users.hiddenStoreIdsJson })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const ids = hiddenStoresOf(user ?? { hiddenStoreIdsJson: null });
  if (ids.length === 0) return [];

  const rows = await db
    .select({ id: stores.id, title: stores.title, slug: stores.slug })
    .from(stores)
    .where(inList(ids));
  const byId = new Map(rows.map((row) => [row.id, row]));
  // The order of the array is the order they were hidden; the timestamp is not
  // stored per entry because the list is only ever shown whole.
  return ids
    .map((id) => byId.get(id))
    .filter((row): row is (typeof rows)[number] => row !== undefined)
    .map((row) => ({
      storeId: row.id,
      storeTitle: row.title,
      storeSlug: row.slug,
      hiddenAt: "",
    }));
}

export type HiddenResult = { ok: true; hidden: boolean } | { ok: false; reason: string };

/** Hide or unhide one store for one buyer. Idempotent, and refuses the ceiling. */
export async function setHidden(
  db: Database,
  userId: string,
  storeId: string,
  hidden: boolean,
): Promise<HiddenResult> {
  const [user] = await db
    .select({ hiddenStoreIdsJson: users.hiddenStoreIdsJson })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const current = hiddenStoresOf(user ?? { hiddenStoreIdsJson: null });

  const next = hidden
    ? current.includes(storeId)
      ? current
      : [storeId, ...current]
    : current.filter((id) => id !== storeId);

  if (hidden && next.length > MAX_HIDDEN_STORES) {
    return {
      ok: false,
      reason: `You can hide up to ${MAX_HIDDEN_STORES} stores. Unhide one first.`,
    };
  }

  await db
    .update(users)
    .set({ hiddenStoreIdsJson: JSON.stringify(next) })
    .where(eq(users.id, userId));
  return { ok: true, hidden };
}

/**
 * The set of a buyer's hidden store ids, for filtering a results page.
 *
 * Returned as an array so the caller can decide how to apply it: the SQL path
 * builds `NOT IN`, the JS path uses `includes`. One source of truth for the
 * list itself.
 */
export async function hiddenStoreIds(db: Database, userId: string | null): Promise<string[]> {
  if (!userId) return [];
  const [user] = await db
    .select({ hiddenStoreIdsJson: users.hiddenStoreIdsJson })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return hiddenStoresOf(user ?? { hiddenStoreIdsJson: null });
}

function inList(ids: string[]) {
  return inArray(stores.id, ids);
}
