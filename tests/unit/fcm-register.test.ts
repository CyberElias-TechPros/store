import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api } from "~/api/app";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";
import { openPreviewBucket } from "../../server/shims/r2-fs";

/**
 * `POST /api/v1/mobile/fcm/register`, end to end, against the real Hono app and
 * the migrated + seeded preview database.
 *
 * This endpoint has no UI. The Android app calls it from two places — cold
 * start (`BizzApplication`) and token rotation (`BizzFirebaseMessagingService`)
 * — and swallows the failure with `runCatching`, so a broken backend is
 * invisible until a vendor notices they missed an enquiry. That is exactly the
 * shape of bug that needs a test rather than a smoke-check: it has to hold
 * without anyone watching it.
 *
 * What is pinned here:
 *  - the app's contract: bearer session in, `{token}` body, `{registered:true}` out
 *  - idempotence: a cold start is not a new row
 *  - *re-homing*: a phone that signs into a second shop stops pushing to the
 *    first. This is the one that would silently leak a stranger's enquiries.
 *  - the guards: no session, malformed and oversized tokens
 */

const ORIGIN = "https://bizz.name.ng";
/** Not a real token, but shaped like one: FCM tokens are opaque and 150+ chars. */
const DEVICE_A =
  "fZa1bC3dE5fG7hI9jK1lM3nO5pQ7rS9tU1vW3xY5zA7bC9dE1fG3hI5jK7lM9nO1pQ3rS5tU7vW9xY1zA3bC5dE7fG9hI1jK3lM5nO7pQ9rS1tU3vW5xY7z";
const DEVICE_B =
  "eYb2cD4eF6gH8iJ0kL2mN4oP6qR8sT0uV2wX4yZ6aB8cD0eF2gH4iJ6kL8mN0oP2qR4sT6uV8wX0yZ2aB4cD6eF8gH0iJ2kL4mN6oP8qR0sT2uV4wX6yZ8a";
/** A vendor phone that is handed to a second business — see the re-homing test. */
const SHARED_DEVICE = "sHaReD0dEvIcE1tOkEn3xAmPlE5fOr7tWo9uSeRs1oN2tHe3sAmE4pHoNe5aNd6tWo7sHoPs9";

type Envelope<T> =
  { success: true; data: T } | { success: false; error: { code: string; message: string } };

let dir: string;
let env: CloudflareEnvironment;
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;

async function call<T>(path: string, body?: unknown, bearer?: string) {
  const request = new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "okhttp/4.12.0",
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const response = await api.fetch(request, env, ctx);
  return { status: response.status, json: (await response.json()) as Envelope<T> };
}

/** Sign in the seeded vendor with the app's real flow: magic link → exchange. */
async function signIn(email: string): Promise<string> {
  const requested = await call<{ devLink?: string }>("/api/v1/mobile/auth/magic-link", { email });
  if (!requested.json.success) throw new Error(requested.json.error.message);
  const token = new URL(requested.json.data.devLink!).searchParams.get("token")!;
  const exchanged = await call<{ sessionToken: string }>("/api/v1/mobile/auth/exchange", { token });
  if (!exchanged.json.success) throw new Error(exchanged.json.error.message);
  return exchanged.json.data.sessionToken;
}

/** Read the table directly — the API only says `registered`, which we set. */
async function rows(table = "fcm_tokens") {
  const result = await (env.DB as D1Database)
    .prepare(`SELECT user_id, token FROM ${table} ORDER BY created_at, id`)
    .all<{ user_id: string; token: string }>();
  return result.results ?? [];
}

const MARY = "00000000-0000-4000-8000-000000000001"; // vendor@example.com
const CHIDI = "00000000-0000-4000-8000-000000000002"; // chidi@chidielectronics.test

let mary: string;
let chidi: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "fcm-register-"));
  env = {
    TOKEN_SIGNING_KEY: "test-signing-key-0123456789abcdef",
    DB: await openPreviewDatabase(join(dir, "store.db")),
    MEDIA: openPreviewBucket(join(dir, "media")),
  } as unknown as CloudflareEnvironment;
  [mary, chidi] = [await signIn("vendor@example.com"), await signIn("chidi@chidielectronics.test")];
});

afterAll(() => {
  const db = env.DB as { close?: () => void };
  try {
    db.close?.();
  } catch {
    // Already closed, or the shim does not own the handle.
  }
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    // Best effort: a temp directory the OS will reclaim.
  }
});

describe("POST /api/v1/mobile/fcm/register", () => {
  it("stores the device token against the caller", async () => {
    const { status, json } = await call("/api/v1/mobile/fcm/register", { token: DEVICE_A }, mary);
    expect(status).toBe(200);
    expect(json).toEqual({ success: true, data: { registered: true } });
    expect(await rows()).toEqual([{ user_id: MARY, token: DEVICE_A }]);
  });

  it("is idempotent: a cold start re-registers the same token without a second row", async () => {
    // Every app launch calls this, so this is the common path, not the edge.
    for (let launch = 0; launch < 3; launch++) {
      const { status, json } = await call("/api/v1/mobile/fcm/register", { token: DEVICE_A }, mary);
      expect(status).toBe(200);
      expect(json.success).toBe(true);
    }
    expect(await rows()).toHaveLength(1);
    expect(await rows()).toEqual([{ user_id: MARY, token: DEVICE_A }]);
  });

  it("keeps each device of a multi-device vendor as its own row", async () => {
    // A phone and a tablet are two tokens for one person — both must survive.
    const { status } = await call("/api/v1/mobile/fcm/register", { token: DEVICE_B }, mary);
    expect(status).toBe(200);
    expect(await rows()).toHaveLength(2);
  });

  it("re-homes a shared phone when another vendor signs in on it", async () => {
    /*
     * The failure this guards is not a duplicate row, it is a leak: if the
     * conflict target were (user_id, token), Chidi's registration would insert
     * a *new* row and Mary's would still be there — so Mary would keep
     * receiving pushes about Chidi's enquiries on a phone she no longer uses.
     */
    const { status } = await call("/api/v1/mobile/fcm/register", { token: SHARED_DEVICE }, chidi);
    expect(status).toBe(200);

    const beforeSignOut = await rows();
    expect(beforeSignOut).toContainEqual({ user_id: CHIDI, token: SHARED_DEVICE });

    // The shop changes hands: same phone, different vendor.
    const { status: second } = await call(
      "/api/v1/mobile/fcm/register",
      { token: SHARED_DEVICE },
      mary,
    );
    expect(second).toBe(200);

    const owned = (await rows()).filter((r) => r.token === SHARED_DEVICE);
    expect(owned).toHaveLength(1);
    expect(owned[0].user_id).toBe(MARY);
    expect(owned.some((r) => r.user_id === CHIDI)).toBe(false);
  });

  it("401s without a session, so a device cannot be attached to someone else's account", async () => {
    const anon = await call("/api/v1/mobile/fcm/register", { token: "a".repeat(64) });
    expect(anon.status).toBe(401);
    expect(anon.json.success).toBe(false);

    // And a forged bearer is no better than none.
    const forged = await call(
      "/api/v1/mobile/fcm/register",
      { token: "b".repeat(64) },
      "0".repeat(64),
    );
    expect(forged.status).toBe(401);
    // Two of Mary's own devices plus the re-homed shared phone — nothing added.
    expect(await rows()).toHaveLength(3);
  });

  it("400s on a body that is not a plausible token", async () => {
    const cases: unknown[] = [
      {},
      { token: "" },
      { token: "too-short" },
      { token: "x".repeat(513) }, // one over the cap
      { token: 12345 },
      { token: ["a".repeat(64)] },
      null,
      "not-an-object",
    ];
    for (const body of cases) {
      const { status, json } = await call("/api/v1/mobile/fcm/register", body, mary);
      expect(status, `body ${JSON.stringify(body)?.slice(0, 24)}`).toBe(400);
      expect(json.success).toBe(false);
    }
    // Nothing was written by any of the rejects.
    expect(await rows()).toHaveLength(3);
  });

  it("trims a token that arrives with stray whitespace", async () => {
    // Defensive: a copied token occasionally carries a trailing newline, and a
    // row keyed on the padded value would never match what FCM sends back.
    const padded = "  cLeAnMe0tOkEn1fOr2tRiMmInG3tEsT4vAlUe5x6y7z8  ";
    const { status } = await call("/api/v1/mobile/fcm/register", { token: padded }, chidi);
    expect(status).toBe(200);
    const stored = (await rows()).map((r) => r.token);
    expect(stored).toContain("cLeAnMe0tOkEn1fOr2tRiMmInG3tEsT4vAlUe5x6y7z8");
    expect(stored.some((t) => t !== t.trim())).toBe(false);
  });

  it("drops a closed shop's tokens, because the account row is anonymised not deleted", async () => {
    /*
     * `deleteVendorAccount` *anonymises* the `users` row — it does not delete it,
     * so `ON DELETE CASCADE` never fires and the cascade alone is not enough.
     * Without the explicit delete, a vendor who closes their shop keeps getting
     * push for it on a phone they may still be holding. This drives the real
     * service, not a hand-written DELETE, so the guarantee is tested where it
     * actually has to hold.
     */
    const { deleteVendorAccount } = await import("~/modules/account/service");
    const db = (await import("~/lib/db")).getDb(env);

    await call("/api/v1/mobile/fcm/register", { token: SHARED_DEVICE }, mary);
    expect((await rows()).some((r) => r.user_id === MARY)).toBe(true);

    const outcome = await deleteVendorAccount({ db, userId: MARY });
    expect(outcome.ok).toBe(true);

    const remaining = await rows();
    expect(remaining.filter((r) => r.user_id === MARY)).toEqual([]);
    // A suspended, anonymised row still exists — proving the cascade could not
    // have done this, and that the explicit delete is what cleaned up.
    const { users } = await import("~/lib/db/schema");
    const { eq } = await import("drizzle-orm");
    const stillThere = await db.select().from(users).where(eq(users.id, MARY));
    expect(stillThere[0]?.status).toBe("suspended");
    expect(stillThere[0]?.email).toMatch(/@deleted\.invalid$/);
  });
});
