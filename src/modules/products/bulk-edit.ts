/**
 * Multi-select publish, pause and price edit — the second half of
 * docs/jiji-feature-gap-analysis.md #12.
 *
 * The CSV import (`bulk.ts`) gets a catalogue *in*. This gets a catalogue
 * *managed*: a vendor who wants to pause twenty seasonal listings, or raise
 * every price by ten percent, should not open twenty forms and find twenty
 * different save buttons.
 *
 * ### Why every row is validated rather than trusted
 *
 * A bulk edit is not a bulk write. Each selected id is run through the same
 * `patchProductSchema` a single edit goes through, and the same ownership check
 * — a vendor cannot select another shop's listing by pasting its id, and a
 * listing that is `hidden` by moderation cannot be republished by its owner
 * through the back door. Anything that fails is reported per row and the rest
 * still applies, exactly as the import does.
 *
 * ### Why the price edit is a percentage, not an amount
 *
 * A vendor with forty listings does not know what each one should cost to the
 * kobo; they know "raise everything 10%". An absolute amount would need forty
 * numbers typed into one field. The percentage is applied per listing, so a
 * ₦1,500 item becomes ₦1,650 and not ₦1,500 + 10%.
 */

import { eq } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { products } from "~/lib/db/schema";
import { patchProductSchema, type PatchProductInput } from "./schema";
import { patchProduct, requireOwnedProduct } from "./service";

/** The operations the catalogue page offers, as an operator would name them. */
export const BULK_ACTIONS = ["publish", "pause", "price"] as const;
export type BulkAction = (typeof BULK_ACTIONS)[number];

export function isBulkAction(value: string): value is BulkAction {
  return (BULK_ACTIONS as readonly string[]).includes(value);
}

export type BulkEditRequest = {
  action: BulkAction;
  productIds: string[];
  /** For `price`: the percentage to apply, e.g. 10 for +10%. */
  pricePercent?: number;
};

export type BulkEditOutcome = {
  /** How many rows the operation actually changed. */
  applied: number;
  /** Rows that were skipped, with the reason — never a silent drop. */
  skipped: { id: string; reason: string }[];
};

/** A vendor cannot select more than this in one go; it is a catalogue page. */
export const BULK_EDIT_MAX = 200;

/**
 * Apply one bulk operation across the selected listings.
 *
 * Returns what it did rather than throwing on the first bad row: a vendor who
 * selected thirty listings and has one moderation-hidden one should get
 * twenty-nine updated and one explained, not an error and thirty unchanged
 * rows.
 */
export async function bulkEditProducts(
  db: Database,
  userId: string,
  request: BulkEditRequest,
): Promise<BulkEditOutcome> {
  // De-duplicate first: a double-submitted form must not apply a percentage
  // twice, which would compound the price rather than set it.
  const ids = [...new Set(request.productIds)].slice(0, BULK_EDIT_MAX);

  if (request.action === "price") {
    const percent = request.pricePercent;
    if (typeof percent !== "number" || !Number.isFinite(percent) || Math.abs(percent) > 1000) {
      return {
        applied: 0,
        skipped: ids.map((id) => ({
          id,
          reason: "Enter a percentage between -1000 and 1000.",
        })),
      };
    }
    if (percent === 0) {
      return {
        applied: 0,
        skipped: ids.map((id) => ({ id, reason: "A 0% change does nothing." })),
      };
    }
  }

  const skipped: BulkEditOutcome["skipped"] = [];
  let applied = 0;

  for (const id of ids) {
    const outcome = await applyOne(db, userId, id, request);
    if (outcome.ok) applied++;
    else skipped.push({ id, reason: outcome.reason });
  }
  return { applied, skipped };
}

/** One listing's worth of a bulk operation. */
async function applyOne(
  db: Database,
  userId: string,
  productId: string,
  request: BulkEditRequest,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  // The authoritative ownership check, and the same one a single edit uses. A
  // bulk edit must not be a second, looser door into the same table.
  let owned: { status: string };
  try {
    const row = await requireOwnedProduct(db, userId, productId);
    owned = { status: row.status };
  } catch {
    return { ok: false, reason: "That listing is not yours, so it was not changed." };
  }

  // A listing hidden by moderation cannot be republished by its owner, and
  // `patchProductSchema` refuses a `hidden` status for exactly that reason. The
  // refusal is reported per row rather than raised, so one hidden listing does
  // not stop twenty-nine legitimate ones.
  if (request.action === "publish" && owned.status === "hidden") {
    return {
      ok: false,
      reason: "Hidden by moderation. Appeal it from the listing page instead.",
    };
  }

  let patch: PatchProductInput;
  if (request.action === "publish") {
    patch = { status: "published" };
  } else if (request.action === "pause") {
    patch = { status: "draft" };
  } else {
    const percent = request.pricePercent ?? 0;
    // Read the current price for *this* listing: a percentage is relative, so a
    // bulk price edit cannot be applied without it. `requireOwnedProduct` does
    // not select it, and widening that shared query for one caller would cost
    // every single-edit path the column it does not need.
    const [current] = await db
      .select({ priceMinor: products.priceMinor })
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);
    if (!current) {
      return { ok: false, reason: "That listing no longer exists." };
    }
    // A price cannot reach zero through a percentage: a ₦0 listing publishes and
    // a buyer opens a chat about a free product. A −100% edit is refused rather
    // than producing one.
    const next = Math.round(current.priceMinor * (1 + percent / 100));
    if (next <= 0) {
      return {
        ok: false,
        reason: "That percentage would make the price zero. Edit the price by hand.",
      };
    }
    patch = { priceMinor: next };
  }

  const parsed = patchProductSchema.safeParse(patch);
  if (!parsed.success) {
    return {
      ok: false,
      reason: parsed.error.issues[0]?.message ?? "That change is not valid.",
    };
  }

  try {
    await patchProduct(db, userId, productId, parsed.data);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "That listing could not be changed.",
    };
  }
}
