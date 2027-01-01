import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, type Database } from "~/lib/db";
import { eq } from "drizzle-orm";
import { cities, deliveryProviders } from "~/lib/db/schema";
import {
  getDeliveryProvider,
  listDeliveryProviders,
  providerEtaLabel,
  providerFeeLabel,
  providerHref,
} from "~/modules/logistics/delivery-directory";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * The delivery provider directory (#31).
 *
 * The rule that decides these tests: this is a directory, not a service. The
 * platform publishes what a provider has published and links the buyer to them.
 * It sells nothing, takes no fee and holds no money — and it must never invent a
 * rate, a contact or a coverage area.
 */

let dir: string;
let db: Database;
let lagosId: number;
let abujaId: number;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bizz-delivery-"));
  const env = {
    DB: await openPreviewDatabase(join(dir, "store.db")),
  } as unknown as CloudflareEnvironment;
  db = getDb(env);

  // The preview database is seeded with the real Nigerian place dataset, so the
  // cities this test needs already exist. Look them up rather than inserting
  // rows with invented ids, which would collide with the seed and prove nothing
  // about the shape of real data.
  const seeded = await db
    .select({ id: cities.id, name: cities.name })
    .from(cities)
    .where(eq(cities.countryCode, "NG"))
    .limit(2);
  lagosId = seeded[0]!.id;
  abujaId = seeded[1]!.id;
  await db.insert(deliveryProviders).values([
    {
      id: "dp-1",
      name: "GIG Logistics",
      cityId: lagosId,
      contact: "+2348000000001",
      contactKind: "phone",
      baseFeeMinor: 250_000,
      etaDays: 2,
      coverageNote: "Lagos Island and Mainland",
    },
    {
      id: "dp-2",
      name: "Kwik Delivery",
      cityId: lagosId,
      contact: "+2348000000002",
      contactKind: "whatsapp",
      baseFeeMinor: 150_000,
      etaDays: 1,
    },
    {
      id: "dp-3",
      name: "Ask Courier",
      cityId: lagosId,
      contact: "hello@ask.example",
      contactKind: "website",
      // No published fee: the directory must say nothing rather than guess.
      baseFeeMinor: null,
      etaDays: null,
    },
    {
      id: "dp-4",
      name: "Retired Courier",
      cityId: lagosId,
      contact: "+2348000000004",
      contactKind: "phone",
      baseFeeMinor: 100_000,
      active: false,
    },
    {
      id: "dp-5",
      name: "Abuja Courier",
      cityId: abujaId,
      contact: "+2348000000005",
      contactKind: "phone",
      baseFeeMinor: 200_000,
    },
  ]);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("providerHref", () => {
  it("builds a tel: link from a phone number", () => {
    expect(providerHref("phone", "+2348000000001")).toBe("tel:+2348000000001");
  });

  it("builds a wa.me link from a WhatsApp number", () => {
    expect(providerHref("whatsapp", "+2348000000002")).toBe("https://wa.me/2348000000002");
  });

  it("uses a website as given", () => {
    expect(providerHref("website", "https://ask.example/book")).toBe("https://ask.example/book");
  });

  it("refuses an unusable contact rather than building a dead link", () => {
    // A dead link on a directory is worse than no link: it looks like a
    // provider exists when the address does not work.
    expect(providerHref("phone", "call me")).toBeNull();
    expect(providerHref("phone", "")).toBeNull();
    expect(providerHref("website", "ask.example")).toBeNull();
  });
});

describe("the labels", () => {
  it("shows a fee without kobo, because a published rate is a round figure", () => {
    expect(providerFeeLabel(250_000)).toBe("from ₦2,500");
  });

  it("shows nothing when no fee is published", () => {
    // "Ask them" is not a price. Inventing one would be the same offence as
    // inventing a listing's claim.
    expect(providerFeeLabel(null)).toBeNull();
  });

  it("words a one-day eta as next day", () => {
    expect(providerEtaLabel(1)).toBe("next day");
    expect(providerEtaLabel(3)).toBe("3 days");
    expect(providerEtaLabel(null)).toBeNull();
  });
});

describe("listDeliveryProviders", () => {
  it("lists only active providers, cheapest first", async () => {
    const providers = await listDeliveryProviders(db, { cityId: lagosId });
    expect(providers.map((p) => p.name)).toEqual(["Kwik Delivery", "GIG Logistics", "Ask Courier"]);
    // The retired provider is off, not deleted: the vendor who reported the
    // stale number still sees why it stopped appearing.
    expect(providers.some((p) => p.name === "Retired Courier")).toBe(false);
  });

  it("sorts a provider with no published fee last", async () => {
    const providers = await listDeliveryProviders(db, { cityId: lagosId });
    expect(providers.at(-1)!.name).toBe("Ask Courier");
    expect(providers.at(-1)!.feeLabel).toBeNull();
  });

  it("scopes to the metro asked for", async () => {
    const abuja = await listDeliveryProviders(db, { cityId: abujaId });
    expect(abuja.map((p) => p.name)).toEqual(["Abuja Courier"]);
  });

  it("does not invent a link for a provider whose contact cannot make one", async () => {
    await db.insert(deliveryProviders).values({
      id: "dp-6",
      name: "Broken Courier",
      cityId: lagosId,
      contact: "ring us on the number",
      contactKind: "phone",
      baseFeeMinor: 300_000,
    });
    const providers = await listDeliveryProviders(db, { cityId: lagosId });
    const broken = providers.find((p) => p.name === "Broken Courier");
    expect(broken?.href).toBeNull();
    await db.delete(deliveryProviders).where(eq(deliveryProviders.id, "dp-6"));
  });
});

describe("getDeliveryProvider", () => {
  it("returns one active provider", async () => {
    const provider = await getDeliveryProvider(db, "dp-1");
    expect(provider?.name).toBe("GIG Logistics");
    expect(provider?.coverageNote).toBe("Lagos Island and Mainland");
  });

  it("returns nothing for an inactive provider", async () => {
    expect(await getDeliveryProvider(db, "dp-4")).toBeNull();
  });
});
