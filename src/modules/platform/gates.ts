/**
 * The surfaces a flag turns on, in one place.
 *
 * `flags.ts` answers "is this on?". This module answers the question a route
 * actually asks: "which of these should I render?", in one query, so a page that
 * gates three things does not issue three reads.
 *
 * Kept separate from `flags.ts` because the two are read differently: flags are
 * an admin concern (who changed what, when), gates are a storefront concern
 * (what does this visitor see). Mixing them would put an admin audit trail in
 * the middle of a public page's loader.
 */

import type { Database } from "~/lib/db";
import { readFlags, type FlagKey } from "./flags";

/**
 * The flags that gate a public storefront surface, in the order they are read.
 *
 * One `readFlags` call returns all of them, so adding a surface costs a key
 * here and a conditional in a template rather than another query.
 */
export const SURFACE_FLAGS: readonly FlagKey[] = [
  "kyc_verification",
  "escrow_referral",
  "car_inspection",
  "car_loan",
  "platform_chat",
  "deals_shelf",
  "store_locator",
] as const;

/**
 * Read the flags a page needs.
 *
 * `readFlags` already reads the whole table in one query, so narrowing here is
 * about naming what a page depends on, not about saving a round trip — a reader
 * of `product.$slug.tsx` should be able to see at a glance which switches that
 * page answers to.
 */
export async function readSurfaceFlags(
  db: Database,
): Promise<Record<(typeof SURFACE_FLAGS)[number], boolean>> {
  const all = await readFlags(db);
  return Object.fromEntries(SURFACE_FLAGS.map((key) => [key, all[key]])) as Record<
    (typeof SURFACE_FLAGS)[number],
    boolean
  >;
}
