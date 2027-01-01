import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, type Database } from "~/lib/db";
import { merchants, products, storeChannels, stores, users } from "~/lib/db/schema";
import {
  SOCIAL_SHARE_CHANNELS,
  canShareProduct,
  isSocialShareChannel,
  shareCopy,
  shareTargetForProduct,
  shareTargetsForStore,
  socialShareEnabled,
} from "~/modules/channels/social-share";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * Auto-share a listing to the store's Facebook or Instagram (#15).
 *
 * The rule that decides these tests: publishing is opt-in on both ends. The
 * vendor has to have declared the channel, and the admin has to have switched
 * the feature on. A post going out to a vendor's page without both is worse
 * than no post at all.
 */

let dir: string;
let db: Database;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bizz-social-"));
  const env = {
    DB: await openPreviewDatabase(join(dir, "store.db")),
  } as unknown as CloudflareEnvironment;
  db = getDb(env);

  await db.insert(users).values([{ id: "ss-user", email: "ss-user@example.com" }]);
  await db.insert(merchants).values({
    id: "ss-m1",
    ownerUserId: "ss-user",
    businessName: "Social Store",
    status: "active",
  });
  await db.insert(stores).values({
    id: "ss-s1",
    merchantId: "ss-m1",
    whatsappE164: "+2348000000000",
    slug: "social-store",
    title: "Social Store",
    status: "published",
    rulesAcceptedAt: new Date(),
  });
  await db.insert(storeChannels).values([
    { id: "ss-c1", storeId: "ss-s1", kind: "instagram", value: "socialstore" },
    { id: "ss-c2", storeId: "ss-s1", kind: "facebook", value: "SocialStore", active: false },
    { id: "ss-c3", storeId: "ss-s1", kind: "email", value: "hello@example.com" },
  ]);
  await db.insert(products).values([
    {
      id: "ss-p1",
      storeId: "ss-s1",
      slug: "ss-p1",
      name: "Ankara dress",
      priceMinor: 250_000,
      status: "published" as const,
    },
    {
      id: "ss-p2",
      storeId: "ss-s1",
      slug: "ss-p2",
      name: "Draft listing",
      priceMinor: 100_000,
      status: "draft" as const,
    },
  ]);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("which channels a listing can be shared to", () => {
  it("is Facebook and Instagram only", () => {
    // Email and Telegram are one-to-one contacts, not a public feed, and the
    // platform cannot publish to the vendor's website at all. Offering either
    // would be offering a button that does nothing.
    expect(SOCIAL_SHARE_CHANNELS).toEqual(["facebook", "instagram"]);
    expect(isSocialShareChannel("facebook")).toBe(true);
    expect(isSocialShareChannel("instagram")).toBe(true);
    expect(isSocialShareChannel("email")).toBe(false);
    expect(isSocialShareChannel("website")).toBe(false);
  });

  it("only reads channels the vendor left switched on", async () => {
    const targets = await shareTargetsForStore(db, "ss-s1");
    // Facebook is declared but inactive: the vendor turned it off, and the
    // platform must respect that rather than treat a row as consent.
    expect(targets).toEqual([{ channel: "instagram", value: "socialstore" }]);
  });
});

describe("shareCopy", () => {
  it("names the product, the store and the link", () => {
    const copy = shareCopy({
      productName: "Ankara dress",
      storeTitle: "Social Store",
      priceLabel: "₦2,500",
      url: "https://bizz.example/products/ankara-dress",
    });
    expect(copy).toContain("Ankara dress");
    expect(copy).toContain("₦2,500");
    expect(copy).toContain("Social Store");
    // The listing URL is the whole point of the post: a share with no link back
    // sends nobody anywhere.
    expect(copy).toContain("https://bizz.example/products/ankara-dress");
  });
});

describe("canShareProduct", () => {
  it("refuses a draft", () => {
    // A draft is a listing the vendor has not finished writing, published under
    // their name to a public page.
    expect(canShareProduct({ status: "draft", storeId: "ss-s1" })).toBe(false);
    expect(canShareProduct({ status: "published", storeId: "ss-s1" })).toBe(true);
  });

  it("refuses a listing with no store", () => {
    expect(canShareProduct({ status: "published", storeId: "" })).toBe(false);
  });
});

describe("socialShareEnabled", () => {
  it("is off with no partner configured", () => {
    expect(socialShareEnabled({})).toBe(false);
  });

  it("is on once a token exists", () => {
    expect(socialShareEnabled({ SOCIAL_SHARE_TOKEN: "token" })).toBe(true);
  });
});

describe("shareTargetForProduct", () => {
  it("returns the listing and the channels to share it to", async () => {
    const target = await shareTargetForProduct(db, "ss-p1");
    expect(target?.productName).toBe("Ankara dress");
    expect(target?.storeTitle).toBe("Social Store");
    expect(target?.channels.map((c) => c.channel)).toEqual(["instagram"]);
  });

  it("is null when the store has no social channel at all", async () => {
    await db.delete(storeChannels);
    expect(await shareTargetForProduct(db, "ss-p1")).toBeNull();
    // Restore for the rest of the suite.
    await db.insert(storeChannels).values({
      id: "ss-c1",
      storeId: "ss-s1",
      kind: "instagram",
      value: "socialstore",
    });
  });
});
