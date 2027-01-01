import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, type Database } from "~/lib/db";
import { users } from "~/lib/db/schema";
import {
  FLAG_DEFINITIONS,
  FLAG_KEYS,
  flagDefinition,
  isFlagKey,
  listFlags,
  readFlag,
  readFlags,
  setFlag,
} from "~/modules/platform/flags";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * The switch an operator flips when a partner is signed.
 *
 * Nine Jiji-shaped features were left unbuilt because each needs something Bizz
 * does not have yet. That is a reason to defer, not to design the absence in —
 * so each surface sits behind one of these, and the switch is the whole
 * feature until the partner exists.
 */

let dir: string;
let db: Database;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bizz-flags-"));
  const env = {
    DB: await openPreviewDatabase(join(dir, "store.db")),
  } as unknown as CloudflareEnvironment;
  db = getDb(env);
  await db.insert(users).values([
    { id: "flag-admin", email: "flag-admin@example.com" },
    { id: "flag-other", email: "flag-other@example.com" },
  ]);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("the declared set", () => {
  it("gives every key a definition, and every definition a key", () => {
    expect([...FLAG_DEFINITIONS.map((definition) => definition.key)].sort()).toEqual(
      [...FLAG_KEYS].sort(),
    );
  });

  it("never defaults a partner-gated flag on", () => {
    // A flag that defaults on ships a surface with nothing behind it: an
    // "Escrow protected" badge on a sale the platform cannot protect, which
    // AGENTS.md §4 forbids publishing.
    const partnerGated = FLAG_DEFINITIONS.filter((definition) => !definition.safeWithoutPartner);
    expect(partnerGated.length).toBeGreaterThan(0);
    for (const definition of partnerGated) {
      expect(definition.defaultOn, `${definition.key} must not default on`).toBe(false);
    }
  });

  it("names what each flag needs, because 'on' and 'working' are different", () => {
    for (const definition of FLAG_DEFINITIONS) {
      expect(definition.requires.length).toBeGreaterThan(10);
      expect(definition.description.length).toBeGreaterThan(10);
    }
  });

  it("recognises only its own keys", () => {
    expect(isFlagKey("sms_alerts")).toBe(true);
    expect(isFlagKey("not_a_flag")).toBe(false);
    expect(isFlagKey("")).toBe(false);
  });

  it("refuses to describe a key it does not know", () => {
    expect(() => flagDefinition("not_a_flag" as never)).toThrow(/Unknown feature flag/);
  });
});

describe("readFlags and readFlag", () => {
  it("falls back to the declared default when no row exists", async () => {
    // This is what lets migration 0030 land before the admin has ever opened
    // the page: a missing row is not an error, it is the declaration.
    const flags = await readFlags(db);
    expect(flags.deals_shelf).toBe(true);
    expect(flags.sms_alerts).toBe(false);
  });

  it("reads a single flag without reading the others", async () => {
    await setFlag(db, "platform_chat", true, "flag-admin");
    expect(await readFlag(db, "platform_chat")).toBe(true);
    expect(await readFlag(db, "sms_alerts")).toBe(false);
    // Put it back so the next assertion block sees the declared default.
    await setFlag(db, "platform_chat", false, "flag-admin");
  });
});

describe("setFlag", () => {
  it("switches a flag on and reads it back", async () => {
    expect(await setFlag(db, "escrow_referral", true, "flag-admin")).toBe(true);
    expect(await readFlag(db, "escrow_referral")).toBe(true);
    expect((await readFlags(db)).escrow_referral).toBe(true);
  });

  it("switches it off again, which is the same operation", async () => {
    await setFlag(db, "escrow_referral", false, "flag-admin");
    expect(await readFlag(db, "escrow_referral")).toBe(false);
  });

  it("is idempotent, so an operator can re-confirm a decision", async () => {
    await setFlag(db, "car_loan", true, "flag-admin");
    await setFlag(db, "car_loan", true, "flag-admin");
    expect(await readFlag(db, "car_loan")).toBe(true);
    await setFlag(db, "car_loan", false, "flag-admin");
  });

  it("records who switched it and when", async () => {
    const at = new Date("2026-12-30T09:00:00.000Z");
    await setFlag(db, "kyc_verification", true, "flag-other", at);
    const row = (await listFlags(db)).find((flag) => flag.key === "kyc_verification");
    expect(row?.updatedBy).toBe("flag-other");
    expect(row?.updatedAt?.toISOString()).toBe("2026-12-30T09:00:00.000Z");
    expect(row?.usingDefault).toBe(false);
  });

  it("leaves a flag it was not asked about untouched", async () => {
    await setFlag(db, "sms_alerts", true, "flag-admin");
    expect(await readFlag(db, "car_inspection")).toBe(false);
    expect(await readFlag(db, "sms_alerts")).toBe(true);
    await setFlag(db, "sms_alerts", false, "flag-admin");
  });
});

describe("listFlags", () => {
  it("returns every declared flag whether or not a row exists", async () => {
    const rows = await listFlags(db);
    expect(rows).toHaveLength(FLAG_KEYS.length);
    expect(rows.map((row) => row.key)).toEqual([...FLAG_KEYS]);
  });

  it("says which values are declarations rather than operator choices", async () => {
    const rows = await listFlags(db);
    const untouched = rows.filter((row) => row.usingDefault);
    expect(untouched.length).toBeGreaterThan(0);
    for (const row of untouched) {
      expect(row.enabled).toBe(flagDefinition(row.key).defaultOn);
      expect(row.updatedBy).toBeNull();
    }
  });

  it("carries the definition's explanation beside each value", async () => {
    const rows = await listFlags(db);
    const escrow = rows.find((row) => row.key === "escrow_referral");
    expect(escrow?.label).toBe("Safe payment referral");
    expect(escrow?.requires).toMatch(/escrow provider/i);
    expect(escrow?.safeWithoutPartner).toBe(false);
  });
});
