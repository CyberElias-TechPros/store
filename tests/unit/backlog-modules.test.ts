import { describe, expect, it } from "vitest";
import {
  READINESS_NUDGE_COOKIE,
  READINESS_NUDGE_DAYS,
  readReadinessNudge,
  readinessNudge,
  serializeReadinessNudge,
} from "../../src/modules/seo/readiness-nudge";
import {
  photoIdentity,
  sweepCatalogue,
  sweepHeadline,
  type SweepRow,
} from "../../src/modules/seo/catalogue-sweep";
import { draftIsStale } from "../../src/modules/seo/draft-guard";
import { EXPORT_SECTIONS, redactSecrets } from "../../src/modules/account/export";

describe("readiness nudge", () => {
  const base = { score: 75, publishedCount: 3, storeId: "store-1", dismissedStoreIds: [] };

  it("asks when a published catalogue has something to fix", () => {
    expect(readinessNudge(base)).toBe("asking");
  });

  it("stays quiet about a complete catalogue", () => {
    expect(readinessNudge({ ...base, score: 100 })).toBe("complete");
  });

  it("stays quiet before the first listing", () => {
    // Onboarding already owns that moment; two prompts for one first listing is
    // how a seller learns to ignore both.
    expect(readinessNudge({ ...base, publishedCount: 0 })).toBe("complete");
  });

  it("respects a dismissal, and only for the store that was dismissed", () => {
    expect(readinessNudge({ ...base, dismissedStoreIds: ["store-1"] })).toBe("snoozed");
    expect(readinessNudge({ ...base, dismissedStoreIds: ["store-2"] })).toBe("asking");
  });

  it("writes a seven-day, http-only cookie and reads it back", () => {
    const cookie = serializeReadinessNudge("store-1", { secure: true });
    expect(cookie).toContain(`${READINESS_NUDGE_COOKIE}=store-1`);
    expect(cookie).toContain(`Max-Age=${READINESS_NUDGE_DAYS * 24 * 60 * 60}`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(readReadinessNudge(`a=b; ${cookie}`)).toEqual(["store-1"]);
  });

  it("treats another site's cookie and a corrupt value as nothing dismissed", () => {
    expect(readReadinessNudge("session=abc; other=store-1")).toEqual([]);
    expect(readReadinessNudge(`${READINESS_NUDGE_COOKIE}=%E0%A4%A`)).toEqual([]);
    expect(readReadinessNudge(null)).toEqual([]);
  });
});

describe("catalogue sweep", () => {
  const row = (over: Partial<SweepRow>): SweapRowFix => ({
    id: over.id ?? "p1",
    slug: over.slug ?? "jeans-shorts",
    name: over.name ?? "Jeans shorts, 32 waist, blue",
    storeId: over.storeId ?? "s1",
    listingType: over.listingType ?? "goods",
    description:
      over.description ??
      "Blue denim shorts, 32 waist, worn twice, no marks or tears. Pickup in Yaba or delivery within Lagos.",
    categoryId: over.categoryId ?? "cat-fashion",
    attributes: over.attributes ?? { condition: "used" },
    image: over.image ?? "products/s1/shorts",
  });
  type SweapRowFix = SweepRow;

  it("flags a title that describes a range, not an item", () => {
    const report = sweepCatalogue([
      row({ id: "p9", slug: "sizes", name: "Available in different sizes" }),
    ]);
    expect(report.counts.placeholder_title).toBe(1);
    expect(report.entries[0].proposal.kind).toBe("ask_seller");
    expect(report.entries[0].issues[0].evidence).toContain("Available in different sizes");
  });

  it("proposes a merge when two listings share a photo", () => {
    const report = sweepCatalogue([row({ id: "a", slug: "a" }), row({ id: "b", slug: "b" })]);
    expect(report.counts.duplicate_photo).toBe(2);
    expect(report.entries.every((entry) => entry.proposal.kind === "merge_duplicate")).toBe(true);
    const first = report.entries.find((entry) => entry.slug === "a");
    expect(first?.issues.some((issue) => issue.evidence === "same photo as b")).toBe(true);
  });

  it("leaves a clean listing out of the batch entirely", () => {
    const report = sweepCatalogue([row({})]);
    expect(report.entries).toHaveLength(0);
    expect(sweepHeadline(report)).toBe("Nothing structurally wrong in the catalogue.");
  });

  it("never applies a change — every entry asks for confirmation", () => {
    const report = sweepCatalogue([row({ id: "x", name: "Available in different sizes" })]);
    expect(report.entries.every((entry) => entry.requiresConfirmation === true)).toBe(true);
    expect(Object.keys(report.entries[0])).not.toContain("apply");
  });

  it("groups the batch by shop so one message covers eleven listings", () => {
    const report = sweepCatalogue([
      row({ id: "a", slug: "a", storeId: "s1", name: "Available in different sizes" }),
      row({ id: "b", slug: "b", storeId: "s1", image: null, name: "Plain tee" }),
      row({ id: "c", slug: "c", storeId: "s2", name: "Available in different sizes" }),
    ]);
    expect(report.byStore.map((group) => [group.storeId, group.entries.length])).toEqual([
      ["s1", 2],
      ["s2", 1],
    ]);
  });

  it("reads a photo key without its size suffix as the same photo", () => {
    expect(photoIdentity("products/s1/shorts-thumb.webp")).toBe("products/s1/shorts");
    expect(photoIdentity("products/s1/shorts.webp")).toBe("products/s1/shorts");
    expect(photoIdentity(null)).toBeNull();
  });

  it("does not confuse two different photos", () => {
    const report = sweepCatalogue([
      row({ id: "a", slug: "a", image: "products/s1/one" }),
      row({ id: "b", slug: "b", image: "products/s1/two" }),
    ]);
    expect(report.counts.duplicate_photo).toBe(0);
  });
});

describe("draft guard", () => {
  const stamp = new Date("2026-12-14T10:00:00.000Z");

  it("accepts a draft applied to the version it was written against", () => {
    expect(draftIsStale(stamp.toISOString(), stamp)).toBe(false);
    expect(draftIsStale(stamp, stamp.toISOString())).toBe(false);
  });

  it("refuses a draft written against an older row", () => {
    expect(draftIsStale("2026-12-14T09:59:59.999Z", stamp)).toBe(true);
  });

  it("refuses when either side is missing or unreadable", () => {
    expect(draftIsStale(undefined, stamp)).toBe(true);
    expect(draftIsStale("not a date", stamp)).toBe(true);
    expect(draftIsStale("2026-12-14T10:00:00.000Z", null)).toBe(true);
  });
});

describe("account export", () => {
  it("covers every table the privacy policy names", () => {
    const tables = new Set<string>(EXPORT_SECTIONS.map((section) => section.table));
    for (const table of [
      "users",
      "stores",
      "products",
      "enquiries",
      "product_reviews",
      "saved_items",
      "notifications",
      "requests",
      "bookings",
      "receipts",
      "points_ledger",
      "payment_transactions",
    ]) {
      expect(tables.has(table), table).toBe(true);
    }
  });

  it("strips live credentials but keeps the facts around them", () => {
    const redacted = redactSecrets({
      id: "e1",
      token: "secret-link",
      publicToken: "pub",
      dedupeKey: "restock:p1",
      reference: "pay-ref",
      outcome: "won",
      outcomeAmountMinor: 500000,
    });
    expect(redacted).toEqual({ id: "e1", outcome: "won", outcomeAmountMinor: 500000 });
  });

  it("states what it cannot include rather than pretending to be complete", async () => {
    // The limits are part of the contract: a buyer reading the file must be told
    // about the cookie trail and the aggregate counters.
    const source = await import("node:fs").then((fs) =>
      fs.readFileSync(new URL("../../src/modules/account/export.ts", import.meta.url), "utf8"),
    );
    expect(source).toContain("cannotInclude");
    expect(source).toMatch(/cookie in your browser/i);
    expect(source).toMatch(/aggregate counters/i);
  });
});
