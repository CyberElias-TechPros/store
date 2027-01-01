import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, type Database } from "~/lib/db";
import { merchants, products, sponsoredCampaigns, stores, users } from "~/lib/db/schema";
import {
  MIN_BID_MINOR,
  MIN_DAILY_BUDGET_MINOR,
  SPONSORED_LABEL,
  canServe,
  chargeTap,
  createCampaign,
  listCampaignsForStore,
  listSponsoredRows,
  setCampaignStatus,
  todayUtc,
} from "~/modules/monetization/sponsored";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * Sponsored rows and pay-per-click (#37, #38).
 *
 * The rule that decides most of these tests: the platform does not bill for a
 * position it has stopped selling, and it does not show an unlabelled one.
 */

let dir: string;
let db: Database;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bizz-sponsored-"));
  const env = {
    DB: await openPreviewDatabase(join(dir, "store.db")),
  } as unknown as CloudflareEnvironment;
  db = getDb(env);

  await db.insert(users).values([{ id: "sp-user", email: "sp-user@example.com" }]);
  await db.insert(merchants).values({
    id: "sp-m1",
    ownerUserId: "sp-user",
    businessName: "Sponsored Store",
    status: "active",
  });
  await db.insert(stores).values({
    id: "sp-s1",
    merchantId: "sp-m1",
    whatsappE164: "+2348000000000",
    slug: "sponsored-store",
    title: "Sponsored Store",
    status: "published",
    rulesAcceptedAt: new Date(),
  });
  await db.insert(products).values(
    Array.from({ length: 6 }, (_, i) => ({
      id: `sp-p${i}`,
      storeId: "sp-s1",
      slug: `sp-p${i}`,
      name: `Listing ${i}`,
      priceMinor: 100_000,
      status: "published" as const,
    })),
  );
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function reset() {
  await db.delete(sponsoredCampaigns);
}

const good = {
  dailyBudgetMinor: MIN_DAILY_BUDGET_MINOR,
  bidMinor: MIN_BID_MINOR,
};

describe("the floors", () => {
  it("keeps Jiji's published minimums", () => {
    // Below the bid floor a tap costs less than the accounting around it, and
    // below the budget floor a vendor runs out before lunch and concludes the
    // feature is broken rather than small.
    expect(MIN_BID_MINOR).toBe(5_000);
    expect(MIN_DAILY_BUDGET_MINOR).toBe(500_000);
  });

  it("carries a label that is not configurable", () => {
    // An unlabelled paid placement is the same offence as an invented claim,
    // from the other direction: the buyer believes the ranking is editorial.
    expect(SPONSORED_LABEL).toBe("Sponsored");
  });
});

describe("createCampaign", () => {
  it("refuses a bid below the floor", async () => {
    await reset();
    const result = await createCampaign(db, {
      productId: "sp-p0",
      storeId: "sp-s1",
      dailyBudgetMinor: MIN_DAILY_BUDGET_MINOR,
      bidMinor: MIN_BID_MINOR - 1,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/at least/i);
  });

  it("refuses a budget below the floor", async () => {
    await reset();
    const result = await createCampaign(db, {
      productId: "sp-p0",
      storeId: "sp-s1",
      dailyBudgetMinor: MIN_DAILY_BUDGET_MINOR - 1,
      bidMinor: MIN_BID_MINOR,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/daily budget/i);
  });

  it("refuses a budget that cannot cover one tap", async () => {
    await reset();
    const result = await createCampaign(db, {
      productId: "sp-p0",
      storeId: "sp-s1",
      dailyBudgetMinor: MIN_DAILY_BUDGET_MINOR,
      bidMinor: MIN_BID_MINOR * 2,
    });
    expect(result.ok).toBe(true);
    // A bid above the whole budget would mean the campaign can never serve.
    // Both figures clear their own floor, so this is the *combination* that
    // fails — the budget floor check must not be the one that catches it.
    const impossible = await createCampaign(db, {
      productId: "sp-p1",
      storeId: "sp-s1",
      dailyBudgetMinor: MIN_DAILY_BUDGET_MINOR,
      bidMinor: MIN_DAILY_BUDGET_MINOR + 1,
    });
    expect(impossible.ok).toBe(false);
    if (!impossible.ok) expect(impossible.reason).toMatch(/cover at least one tap/i);
  });

  it("refuses a second campaign on the same listing", async () => {
    await reset();
    const first = await createCampaign(db, {
      productId: "sp-p0",
      storeId: "sp-s1",
      ...good,
    });
    expect(first.ok).toBe(true);
    const second = await createCampaign(db, {
      productId: "sp-p0",
      storeId: "sp-s1",
      ...good,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toMatch(/already has/i);
  });
});

describe("canServe", () => {
  it("serves while the budget lasts", () => {
    const today = todayUtc();
    expect(
      canServe({
        dailyBudgetMinor: 500_000,
        spentMinor: 0,
        spentOn: today,
        status: "active",
      }),
    ).toBe(true);
  });

  it("stops at the budget", () => {
    const today = todayUtc();
    expect(
      canServe({
        dailyBudgetMinor: 500_000,
        spentMinor: 500_000,
        spentOn: today,
        status: "active",
      }),
    ).toBe(false);
  });

  it("ignores spend recorded on an earlier day, so a new day resets without a job", () => {
    // A midnight cron that fails would leave a vendor blocked all day, and a
    // reset that depends on nobody's clock is one less thing to break.
    expect(
      canServe(
        {
          dailyBudgetMinor: 500_000,
          spentMinor: 500_000,
          spentOn: "2020-01-01",
          status: "active",
        },
        todayUtc(),
      ),
    ).toBe(true);
  });

  it("never serves a paused campaign", () => {
    const today = todayUtc();
    expect(
      canServe({
        dailyBudgetMinor: 500_000,
        spentMinor: 0,
        spentOn: today,
        status: "paused",
      }),
    ).toBe(false);
  });
});

describe("chargeTap", () => {
  it("charges the bid and reports what is left", async () => {
    await reset();
    const created = await createCampaign(db, {
      productId: "sp-p0",
      storeId: "sp-s1",
      // Both clear their floors: a ₦5,000 budget and a ₦500 tap, so exactly
      // ten taps exhaust the day.
      dailyBudgetMinor: 500_000,
      bidMinor: 50_000,
    });
    if (!created.ok) throw new Error("setup");
    const result = await chargeTap(db, created.id);
    expect(result.charged).toBe(true);
    expect(result.remainingMinor).toBe(450_000);
  });

  it("marks the campaign exhausted at exactly the budget", async () => {
    await reset();
    const created = await createCampaign(db, {
      productId: "sp-p0",
      storeId: "sp-s1",
      dailyBudgetMinor: 500_000,
      bidMinor: 50_000,
    });
    if (!created.ok) throw new Error("setup");
    for (let i = 0; i < 10; i++) {
      await chargeTap(db, created.id);
    }
    // The tenth tap takes the spend to exactly the budget.
    const eleventh = await chargeTap(db, created.id);
    expect(eleventh.charged).toBe(false);
    expect(eleventh.remainingMinor).toBe(0);
    const [row] = await db
      .select({ status: sponsoredCampaigns.status, spent: sponsoredCampaigns.spentMinor })
      .from(sponsoredCampaigns);
    expect(row!.status).toBe("exhausted");
    expect(row!.spent).toBe(500_000);
  });

  it("does not charge a paused campaign", async () => {
    await reset();
    const created = await createCampaign(db, {
      productId: "sp-p0",
      storeId: "sp-s1",
      ...good,
    });
    if (!created.ok) throw new Error("setup");
    await setCampaignStatus(db, created.id, "paused", "sp-user");
    const result = await chargeTap(db, created.id);
    // The tap is served but not charged: the platform does not bill for a
    // position it has stopped selling.
    expect(result.charged).toBe(false);
  });
});

describe("listSponsoredRows", () => {
  it("ranks by bid, which is what the auction sells", async () => {
    await reset();
    const low = await createCampaign(db, {
      productId: "sp-p0",
      storeId: "sp-s1",
      dailyBudgetMinor: 500_000,
      bidMinor: MIN_BID_MINOR,
    });
    const high = await createCampaign(db, {
      productId: "sp-p1",
      storeId: "sp-s1",
      dailyBudgetMinor: 500_000,
      bidMinor: MIN_BID_MINOR * 5,
    });
    if (!low.ok || !high.ok) throw new Error("setup");
    const rows = await listSponsoredRows(db);
    expect(rows.map((r) => r.id)).toEqual(["sp-p1", "sp-p0"]);
  });

  it("excludes an exhausted campaign, so it does not hold a row it cannot pay for", async () => {
    await reset();
    const created = await createCampaign(db, {
      productId: "sp-p0",
      storeId: "sp-s1",
      dailyBudgetMinor: MIN_DAILY_BUDGET_MINOR,
      bidMinor: MIN_BID_MINOR,
    });
    if (!created.ok) throw new Error("setup");
    await chargeTap(db, created.id);
    await db.update(sponsoredCampaigns).set({ status: "exhausted" });
    expect(await listSponsoredRows(db)).toEqual([]);
  });

  it("honours the limit", async () => {
    await reset();
    for (let i = 0; i < 4; i++) {
      await createCampaign(db, {
        productId: `sp-p${i}`,
        storeId: "sp-s1",
        dailyBudgetMinor: 500_000,
        bidMinor: MIN_BID_MINOR,
      });
    }
    expect(await listSponsoredRows(db, { limit: 2 })).toHaveLength(2);
  });
});

describe("setCampaignStatus and the vendor's list", () => {
  it("pauses and resumes", async () => {
    await reset();
    const created = await createCampaign(db, {
      productId: "sp-p0",
      storeId: "sp-s1",
      ...good,
    });
    if (!created.ok) throw new Error("setup");
    expect(await setCampaignStatus(db, created.id, "paused", "sp-user")).toBe(true);
    expect(await listSponsoredRows(db)).toEqual([]);
    await setCampaignStatus(db, created.id, "active", "sp-user");
    expect(await listSponsoredRows(db)).toHaveLength(1);
  });

  it("lists a store's campaigns with the spend against the budget", async () => {
    await reset();
    const created = await createCampaign(db, {
      productId: "sp-p0",
      storeId: "sp-s1",
      dailyBudgetMinor: 500_000,
      bidMinor: 50_000,
    });
    if (!created.ok) throw new Error("setup");
    await chargeTap(db, created.id);
    const campaigns = await listCampaignsForStore(db, "sp-s1");
    expect(campaigns).toHaveLength(1);
    expect(campaigns[0]!.spentMinor).toBe(50_000);
    expect(campaigns[0]!.dailyBudgetMinor).toBe(500_000);
  });
});
