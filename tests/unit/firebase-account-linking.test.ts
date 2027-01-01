import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "~/lib/db/schema";
import type { Database } from "~/lib/db";
import { upsertUserByEmail } from "~/modules/auth/magic-link";
import { createSession } from "~/modules/auth/session";

/**
 * What `/auth/firebase` does *after* it trusts an identity: resolve the email
 * to a `users` row and mint a session.
 *
 * The JWT rules are covered in `firebase-auth.test.ts`; this file covers the
 * account-linking promise — that a Firebase sign-in and a magic-link sign-in
 * with the same address land on one account, not two. It runs against a real
 * in-memory libSQL database so the SQL (including the unique constraint on
 * `email`) actually executes.
 */
describe("Firebase sign-in account resolution", () => {
  let client: Client;
  let db: Database;

  beforeAll(async () => {
    client = createClient({ url: ":memory:", intMode: "number" });
    db = drizzle(client, { schema }) as unknown as Database;
    await client.executeMultiple(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL DEFAULT 'vendor',
        status TEXT NOT NULL DEFAULT 'active',
        points_balance INTEGER NOT NULL DEFAULT 0,
        referral_code TEXT UNIQUE,
        referred_by TEXT,
        hidden_store_ids_json TEXT,
        notify_email INTEGER NOT NULL DEFAULT 1,
        notify_push INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE user_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL,
        revoked_at INTEGER,
        user_agent_hash TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  });

  afterAll(() => client.close());

  it("creates an account for a first-time Google sign-in and issues a session", async () => {
    const user = await upsertUserByEmail(db, "New.Vendor@Example.com", {});
    expect(user?.email).toBe("new.vendor@example.com");

    const session = await createSession(db, user!.id, {});
    expect(session.token).toBeTruthy();
    expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("reuses the existing row when the same person later uses Google", async () => {
    const viaMagicLink = await upsertUserByEmail(db, "vendor@example.com", {});
    // Later, the same person taps "Continue with Google" — different casing,
    // different provider, same human.
    const viaGoogle = await upsertUserByEmail(db, "VENDOR@Example.com", {});

    expect(viaGoogle?.id).toBe(viaMagicLink?.id);
  });

  it("refuses a suspended account", async () => {
    const user = await upsertUserByEmail(db, "suspended@example.com", {});
    await client.execute({
      sql: "UPDATE users SET status = 'suspended' WHERE id = ?",
      args: [user!.id],
    });

    // The route turns `null` into a 403 SUSPENDED; this is the same gate.
    expect(await upsertUserByEmail(db, "suspended@example.com", {})).toBeNull();
  });
});
