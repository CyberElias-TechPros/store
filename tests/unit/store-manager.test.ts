import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, type Database } from "~/lib/db";
import { merchants, stores, users } from "~/lib/db/schema";
import {
  assignStoreManager,
  getStoreManager,
  storesManagedBy,
  unassignStoreManager,
} from "~/modules/stores/manager";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * The manager assigned to a vendor's store (#41).
 *
 * The rule that decides these tests: a store with no manager must not advertise
 * one. "Contact your manager" with nobody behind it is the same offence as an
 * invented claim, and a vendor who follows it finds a dead end.
 */

let dir: string;
let db: Database;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bizz-manager-"));
  const env = {
    DB: await openPreviewDatabase(join(dir, "store.db")),
  } as unknown as CloudflareEnvironment;
  db = getDb(env);

  await db.insert(users).values([
    { id: "sm-vendor", email: "sm-vendor@example.com" },
    { id: "sm-manager", email: "sm-manager@example.com" },
    { id: "sm-other", email: "sm-other@example.com" },
  ]);
  await db.insert(merchants).values({
    id: "sm-m1",
    ownerUserId: "sm-vendor",
    businessName: "Managed Shop",
    status: "active",
  });
  await db.insert(stores).values({
    id: "sm-s1",
    merchantId: "sm-m1",
    whatsappE164: "+2348000000000",
    slug: "managed-shop",
    title: "Managed Shop",
    status: "published",
    rulesAcceptedAt: new Date(),
  });
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("getStoreManager", () => {
  it("is null before anyone is assigned, so nothing renders", async () => {
    expect(await getStoreManager(db, "sm-s1")).toBeNull();
  });

  it("returns the contact once assigned", async () => {
    await assignStoreManager(db, {
      storeId: "sm-s1",
      managerUserId: "sm-manager",
      contact: "ama@bizz.example",
      note: "Mon–Fri, 9am–5pm",
    });
    const manager = await getStoreManager(db, "sm-s1");
    expect(manager?.contact).toBe("ama@bizz.example");
    expect(manager?.note).toBe("Mon–Fri, 9am–5pm");
  });

  it("replaces the assignment rather than adding a second one", async () => {
    // One manager per store. Two rows would make the vendor's card ambiguous
    // about who to actually ring.
    await assignStoreManager(db, {
      storeId: "sm-s1",
      managerUserId: "sm-other",
      contact: "tunde@bizz.example",
    });
    const manager = await getStoreManager(db, "sm-s1");
    expect(manager?.contact).toBe("tunde@bizz.example");
    expect(await storesManagedBy(db, "sm-manager")).toEqual([]);
  });
});

describe("unassignStoreManager", () => {
  it("removes the assignment so a departed manager stops being advertised", async () => {
    // A vendor who rings a number for someone who has moved on learns the
    // platform does not know its own staff.
    expect(await unassignStoreManager(db, "sm-s1")).toBe(true);
    expect(await getStoreManager(db, "sm-s1")).toBeNull();
  });

  it("is false when there was nothing to remove", async () => {
    expect(await unassignStoreManager(db, "sm-s1")).toBe(false);
  });
});

describe("storesManagedBy", () => {
  it("lists what one manager looks after", async () => {
    await assignStoreManager(db, {
      storeId: "sm-s1",
      managerUserId: "sm-manager",
      contact: "ama@bizz.example",
    });
    expect(await storesManagedBy(db, "sm-manager")).toEqual([
      { storeId: "sm-s1", contact: "ama@bizz.example" },
    ]);
  });
});
