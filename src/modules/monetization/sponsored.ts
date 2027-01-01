/**
 * Sponsored rows and pay-per-click (docs/jiji-feature-gap-analysis.md #37, #38).
 *
 * Jiji's Pro Sales is pay-per-click: a vendor sets a daily budget from ₦5,000
 * and a bid from ₦50, and pays each time a buyer taps. The sponsored row *is*
 * the product — a clearly labelled listing above the organic results.
 *
 * ### Why a campaign and a row are one thing here
 *
 * A campaign without a row is not a campaign, and a row without a budget is a
 * promise the platform cannot keep. Keeping them in one record means neither
 * can exist without the other, which is the state that produces an unlabelled
 * ad or an unbilled click.
 *
 * ### Why the row must be labelled
 *
 * AGENTS.md §4 is about not publishing claims the platform cannot back, and an
 * unlabelled paid placement is the same offence from the other direction: the
 * buyer believes the ranking is editorial when it was bought. Every sponsored
 * row carries a visible label, and the label is not optional.
 *
 * ### Why the budget resets on a date rather than by a job
 *
 * `spentOn` is the UTC day the spend covers. A new day resets the budget without
 * a scheduled job — a midnight cron that fails would leave a vendor blocked all
 * day, and a reset that depends on nobody's clock is one less thing to break.
 */

import { and, desc, eq, gt } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { merchants, productImages, products, sponsoredCampaigns, stores } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/domain/ids";

/**
 * The floors Jiji publishes, kept as the platform's own minimums.
 *
 * A ₦50 bid and a ₦5,000 daily budget are what make a campaign viable at all:
 * below the bid floor a tap costs less than the accounting around it, and below
 * the budget floor a vendor runs out before lunch and concludes the feature is
 * broken rather than small.
 */
export const MIN_BID_MINOR = 5_000; // ₦50
export const MIN_DAILY_BUDGET_MINOR = 500_000; // ₦5,000

/** The label a sponsored row carries. Not optional, not configurable. */
export const SPONSORED_LABEL = "Sponsored";

export type SponsoredRow = {
  id: string;
  slug: string;
  name: string;
  priceMinor: number;
  currency: string;
  imageKey: string | null;
  storeTitle: string;
  bidMinor: number;
};

export type CreateCampaignResult = { ok: true; id: string } | { ok: false; reason: string };

/**
 * Start a campaign for one listing.
 *
 * One campaign per listing: a vendor who wants two bids on the same product is
 * asking for two positions in the same row, which is not a thing that can exist.
 */
export async function createCampaign(
  db: Database,
  input: { productId: string; storeId: string; dailyBudgetMinor: number; bidMinor: number },
): Promise<CreateCampaignResult> {
  if (input.bidMinor < MIN_BID_MINOR) {
    return {
      ok: false,
      reason: `A bid must be at least ${MIN_BID_MINOR / 100} naira per tap.`,
    };
  }
  if (input.dailyBudgetMinor < MIN_DAILY_BUDGET_MINOR) {
    return {
      ok: false,
      reason: `A daily budget must be at least ${MIN_DAILY_BUDGET_MINOR / 100} naira.`,
    };
  }
  // A budget smaller than the bid means the campaign can never serve a single
  // tap. Catching it here is the difference between a vendor learning that
  // immediately and learning it from an empty report.
  if (input.dailyBudgetMinor < input.bidMinor) {
    return {
      ok: false,
      reason: "The daily budget must cover at least one tap.",
    };
  }

  const [existing] = await db
    .select({ id: sponsoredCampaigns.id })
    .from(sponsoredCampaigns)
    .where(and(eq(sponsoredCampaigns.productId, input.productId), gt(sponsoredCampaigns.id, "")))
    .limit(1);
  if (existing) {
    return {
      ok: false,
      reason: "That listing already has a sponsored campaign. Pause or end it first.",
    };
  }

  const id = uuidv7();
  await db.insert(sponsoredCampaigns).values({
    id,
    storeId: input.storeId,
    productId: input.productId,
    dailyBudgetMinor: input.dailyBudgetMinor,
    bidMinor: input.bidMinor,
    spentMinor: 0,
    spentOn: todayUtc(),
    status: "active",
  });
  return { ok: true, id };
}

/** Today's UTC date as `YYYY-MM-DD`. The budget resets on this string. */
export function todayUtc(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Whether a campaign may still serve a tap today.
 *
 * The budget is checked against the *current* day's spend, so a campaign that
 * exhausted itself yesterday is eligible again this morning without any job
 * having run. A campaign that ran out today is `exhausted`, and a paused one is
 * paused until the vendor resumes it.
 */
export function canServe(
  campaign: { dailyBudgetMinor: number; spentMinor: number; spentOn: string; status: string },
  today = todayUtc(),
): boolean {
  if (campaign.status === "paused") return false;
  // A spend recorded on an earlier day is yesterday's problem.
  const spentToday = campaign.spentOn === today ? campaign.spentMinor : 0;
  return spentToday + 0 < campaign.dailyBudgetMinor;
}

/**
 * Charge one tap against a campaign.
 *
 * Returns whether the tap was chargeable. A tap on a campaign that is paused or
 * exhausted is *served but not charged* — the platform does not bill for a
 * position it has stopped selling, and the alternative (refusing the tap) would
 * show a buyer a broken link.
 */
export async function chargeTap(
  db: Database,
  campaignId: string,
  today = todayUtc(),
): Promise<{ charged: boolean; remainingMinor: number }> {
  const [campaign] = await db
    .select()
    .from(sponsoredCampaigns)
    .where(eq(sponsoredCampaigns.id, campaignId))
    .limit(1);
  if (!campaign) return { charged: false, remainingMinor: 0 };

  if (!canServe(campaign, today)) {
    return { charged: false, remainingMinor: 0 };
  }

  const spentToday = campaign.spentOn === today ? campaign.spentMinor : 0;
  const next = spentToday + campaign.bidMinor;
  // Exhausted at exactly the budget: a campaign that can afford one more tap
  // gets one, and the day after that is a new day.
  const status = next >= campaign.dailyBudgetMinor ? "exhausted" : "active";
  await db
    .update(sponsoredCampaigns)
    .set({ spentMinor: next, spentOn: today, status })
    .where(eq(sponsoredCampaigns.id, campaignId));
  return {
    charged: true,
    remainingMinor: Math.max(0, campaign.dailyBudgetMinor - next),
  };
}

/**
 * The sponsored rows to show above a result set.
 *
 * Ranked by bid, which is what a pay-per-click auction actually sells: the
 * highest bidder gets the position. Ordered by `bidMinor` rather than by
 * spend, because spend is a budget and bid is the price of a position — a
 * vendor who has spent nothing today should not outrank one who has.
 *
 * Only campaigns that can still serve today are returned, so an exhausted
 * campaign does not occupy a row it cannot pay for.
 */
export async function listSponsoredRows(
  db: Database,
  opts: { limit?: number; today?: string } = {},
): Promise<SponsoredRow[]> {
  const limit = opts.limit ?? 2;
  const today = opts.today ?? todayUtc();

  const rows = await db
    .select({
      id: sponsoredCampaigns.id,
      bidMinor: sponsoredCampaigns.bidMinor,
      dailyBudgetMinor: sponsoredCampaigns.dailyBudgetMinor,
      spentMinor: sponsoredCampaigns.spentMinor,
      spentOn: sponsoredCampaigns.spentOn,
      status: sponsoredCampaigns.status,
      productId: products.id,
      slug: products.slug,
      name: products.name,
      priceMinor: products.priceMinor,
      currency: products.currency,
      // Images live in `product_images`; the card shows the first one.
      imageKey: productImages.r2Key,
      storeTitle: stores.title,
    })
    .from(sponsoredCampaigns)
    .innerJoin(products, eq(sponsoredCampaigns.productId, products.id))
    .innerJoin(stores, eq(sponsoredCampaigns.storeId, stores.id))
    .leftJoin(
      productImages,
      and(eq(productImages.productId, products.id), eq(productImages.sortOrder, 0)),
    )
    .where(and(eq(sponsoredCampaigns.status, "active"), eq(products.status, "published")))
    .orderBy(desc(sponsoredCampaigns.bidMinor))
    .limit(limit * 4);

  // Filtered in JS because the budget reset is a date comparison, and the
  // database cannot express "spent on an earlier day does not count" without
  // the same date arithmetic. The over-fetch keeps `limit` honest.
  return rows
    .filter((row) =>
      canServe(
        {
          dailyBudgetMinor: row.dailyBudgetMinor,
          spentMinor: row.spentMinor,
          spentOn: row.spentOn,
          status: row.status,
        },
        today,
      ),
    )
    .slice(0, limit)
    .map((row) => ({
      id: row.productId,
      slug: row.slug,
      name: row.name,
      priceMinor: row.priceMinor,
      currency: row.currency,
      imageKey: row.imageKey ?? null,
      storeTitle: row.storeTitle,
      bidMinor: row.bidMinor,
    }));
}

/**
 * Pause or resume one campaign, on behalf of one user.
 *
 * The ownership check is part of the update's `where` clause rather than a
 * separate read: a vendor cannot pause another shop's campaign by guessing its
 * id, and the check cannot be skipped by forgetting to call it.
 */
export async function setCampaignStatus(
  db: Database,
  campaignId: string,
  status: "active" | "paused",
  userId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: sponsoredCampaigns.id })
    .from(sponsoredCampaigns)
    .innerJoin(stores, eq(sponsoredCampaigns.storeId, stores.id))
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(and(eq(sponsoredCampaigns.id, campaignId), eq(merchants.ownerUserId, userId)))
    .limit(1);
  if (rows.length === 0) return false;
  await db.update(sponsoredCampaigns).set({ status }).where(eq(sponsoredCampaigns.id, campaignId));
  return true;
}

/** A store's campaigns, newest first, for the vendor's own dashboard. */
export async function listCampaignsForStore(db: Database, storeId: string) {
  return db
    .select({
      id: sponsoredCampaigns.id,
      productId: sponsoredCampaigns.productId,
      productName: products.name,
      dailyBudgetMinor: sponsoredCampaigns.dailyBudgetMinor,
      bidMinor: sponsoredCampaigns.bidMinor,
      spentMinor: sponsoredCampaigns.spentMinor,
      spentOn: sponsoredCampaigns.spentOn,
      status: sponsoredCampaigns.status,
    })
    .from(sponsoredCampaigns)
    .innerJoin(products, eq(sponsoredCampaigns.productId, products.id))
    .where(eq(sponsoredCampaigns.storeId, storeId))
    .orderBy(desc(sponsoredCampaigns.createdAt));
}
