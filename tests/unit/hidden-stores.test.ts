import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, type Database } from "~/lib/db";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";
import { merchants, stores, users } from "~/lib/db/schema";
import {
  MAX_HIDDEN_STORES,
  hiddenStoreIds,
  hiddenStoresOf,
  listHiddenStores,
  setHidden,
} from "~/modules/enquiries/hidden-stores";

/**
 * "Hide this store" (#22) — the buyer's own filter.
 *
 * The rule that decides these tests: hiding a store is a statement about one
 * buyer's view, not a judgement on the vendor. So it must be reversible, must
 * not require a moderator, and must never affect what anyone else sees.
 */

let dir: string;
let db: Database;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bizz-hidden-"));
  const env = {
    DB: await openPreviewDatabase(join(dir, "store.db")),
  } as unknown as CloudflareEnvironment;
  db = getDb(env);

  await db.insert(users).values([
    { id: "hs-user", email: "hs-user@example.com" },
    { id: "other-user", email: "other-user@example.com" },
  ]);
  await db.insert(merchants).values([
    { id: "hs-m1", ownerUserId: "hs-user", businessName: "Shop One", status: "active" },
    { id: "hs-m2", ownerUserId: "other-user", businessName: "Shop Two", status: "active" },
  ]);
  await db.insert(stores).values([
    {
      id: "hs-s1",
      merchantId: "hs-m1",
      whatsappE164: "+2348000000001",
      slug: "shop-one",
      title: "Shop One",
      status: "published",
      rulesAcceptedAt: new Date(),
    },
    {
      id: "hs-s2",
      merchantId: "hs-m2",
      whatsappE164: "+2348000000002",
      slug: "shop-two",
      title: "Shop Two",
      status: "published",
      rulesAcceptedAt: new Date(),
    },
  ]);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("hiddenStoresOf", () => {
  it("reads an empty list as nothing hidden", () => {
    expect(hiddenStoresOf({ hiddenStoreIdsJson: null })).toEqual([]);
    expect(hiddenStoresOf({ hiddenStoreIdsJson: "[]" })).toEqual([]);
  });

  it("reads a list", () => {
    expect(hiddenStoresOf({ hiddenStoreIdsJson: '["hs-s1","hs-s2"]' })).toEqual(["hs-s1", "hs-s2"]);
  });

  it("survives corrupt json rather than throwing on a search page", () => {
    // This is read while rendering results. A throw here would take down the
    // whole page for one buyer whose column got mangled.
    expect(hiddenStoresOf({ hiddenStoreIdsJson: "not json" })).toEqual([]);
    expect(hiddenStoresOf({ hiddenStoreIdsJson: '{"a":1}' })).toEqual([]);
    expect(hiddenStoresOf({ hiddenStoreIdsJson: '["hs-s1", 3, null]' })).toEqual(["hs-s1"]);
  });
});

describe("setHidden", () => {
  it("hides and unhides", async () => {
    await db.update(users).set({ hiddenStoreIdsJson: null });
    expect(await setHidden(db, "hs-user", "hs-s1", true)).toEqual({ ok: true, hidden: true });
    expect(await hiddenStoreIds(db, "hs-user")).toEqual(["hs-s1"]);

    expect(await setHidden(db, "hs-user", "hs-s1", false)).toEqual({ ok: true, hidden: false });
    expect(await hiddenStoreIds(db, "hs-user")).toEqual([]);
  });

  it("is idempotent — hiding twice does not duplicate the id", async () => {
    await db.update(users).set({ hiddenStoreIdsJson: null });
    await setHidden(db, "hs-user", "hs-s1", true);
    await setHidden(db, "hs-user", "hs-s1", true);
    expect(await hiddenStoreIds(db, "hs-user")).toEqual(["hs-s1"]);
  });

  it("unhiding something that was not hidden is a no-op, not an error", async () => {
    await db.update(users).set({ hiddenStoreIdsJson: null });
    const result = await setHidden(db, "hs-user", "hs-s2", false);
    expect(result.ok).toBe(true);
    expect(await hiddenStoreIds(db, "hs-user")).toEqual([]);
  });

  it("refuses past the ceiling rather than growing the array forever", async () => {
    const tooMany = Array.from({ length: MAX_HIDDEN_STORES }, (_, i) => `store-${i}`);
    await db.update(users).set({ hiddenStoreIdsJson: JSON.stringify(tooMany) });
    const result = await setHidden(db, "hs-user", "one-more", true);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/unhide one first/i);
  });

  it("hides a store for one buyer without touching anyone else", async () => {
    await db.update(users).set({ hiddenStoreIdsJson: null });
    await setHidden(db, "hs-user", "hs-s1", true);
    // Another buyer, and the anonymous case, see an unfiltered list.
    expect(await hiddenStoreIds(db, "some-other-user")).toEqual([]);
    expect(await hiddenStoreIds(db, null)).toEqual([]);
  });
});

describe("listHiddenStores", () => {
  it("lists what is hidden, with the store's name so the buyer can recognise it", async () => {
    await db.update(users).set({ hiddenStoreIdsJson: null });
    await setHidden(db, "hs-user", "hs-s1", true);
    const list = await listHiddenStores(db, "hs-user");
    expect(list.map((entry) => entry.storeTitle)).toEqual(["Shop One"]);
  });

  it("is empty for a buyer who has hidden nothing", async () => {
    await db.update(users).set({ hiddenStoreIdsJson: null });
    expect(await listHiddenStores(db, "hs-user")).toEqual([]);
  });
});
