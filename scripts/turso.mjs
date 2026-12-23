#!/usr/bin/env node
/**
 * Turso/libSQL database helper for the Vercel deployment.
 *
 *   node --env-file=.env.local scripts/turso.mjs migrate          # apply migrations/*.sql
 *   node --env-file=.env.local scripts/turso.mjs migrate --allow-destructive
 *   node --env-file=.env.local scripts/turso.mjs seed-categories  # launch categories (idempotent)
 *   node --env-file=.env.local scripts/turso.mjs seed-locations [GH KE…]  # places + store backfill
 *   node --env-file=.env.local scripts/turso.mjs status           # row counts per table
 *
 * `migrate-deploy` is the build-time entry point: it applies pending migrations
 * only inside a Vercel **production** build and does nothing anywhere else, so a
 * preview, a CI build and a laptop are all safe by construction.
 *
 * Needs TURSO_DATABASE_URL (libsql://…) and, for a hosted database,
 * TURSO_AUTH_TOKEN. Production checks the migration ledger at startup and
 * cannot migrate or seed itself. Run the release revision's migration and
 * reference seed commands against the verified target before promotion.
 *
 * Works against a local file too: TURSO_DATABASE_URL=file:./local.db.
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { destructiveStatements } from "./migration-safety.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function flag(name) {
  const hit = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
}

const url = flag("url") ?? process.env.TURSO_DATABASE_URL;
const authToken = flag("token") ?? process.env.TURSO_AUTH_TOKEN;
const allowDestructive = process.argv.includes("--allow-destructive");

const { createClient } = await import("@libsql/client");

let client;
/**
 * Open on demand, not at import: `migrate-deploy` has to be able to decide that
 * it has nothing to do without credentials and without a connection.
 */
function connection() {
  if (!url) {
    console.error("Set TURSO_DATABASE_URL (or pass --url=libsql://…) — see docs/runbook.md.");
    process.exit(2);
  }
  client ??= createClient({ url, authToken, intMode: "number" });
  return client;
}

async function migrate() {
  const db = connection();
  await db.executeMultiple(
    "CREATE TABLE IF NOT EXISTS d1_migrations (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "name TEXT NOT NULL UNIQUE, " +
      "applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  );
  const applied = new Set(
    (await db.execute("SELECT name FROM d1_migrations")).rows.map((r) => String(r[0])),
  );
  const dir = join(ROOT, "migrations");
  const all = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const pending = all.filter((file) => !applied.has(file));

  // A deploy applies these without a human watching, so it may only add. The
  // previous release is still serving against the same schema while it runs.
  if (pending.length && !allowDestructive) {
    const unsafe = pending.flatMap((file) =>
      destructiveStatements(readFileSync(join(dir, file), "utf8")).map((label) => ({
        file,
        label,
      })),
    );
    if (unsafe.length) {
      console.error(
        "[db] refusing to apply statements that can lose data or break the live release:",
      );
      for (const { file, label } of unsafe) console.error(`[db]   ${file}  ${label}`);
      console.error(
        "[db] apply it deliberately, with a backup: node scripts/turso.mjs migrate --allow-destructive",
      );
      process.exitCode = 1;
      return;
    }
  }

  let appliedNow = 0;
  for (const file of pending) {
    const sql = readFileSync(join(dir, file), "utf8");
    const tx = await db.transaction("write");
    try {
      // Serialize cooperating operators and commit the migration receipt with
      // the SQL. A failed ALTER or interrupted release is safe to retry.
      const receipt = await tx.execute({
        sql: "SELECT 1 FROM d1_migrations WHERE name = ?",
        args: [file],
      });
      if (receipt.rows.length) {
        await tx.rollback();
        continue;
      }
      await tx.executeMultiple(sql);
      await tx.execute({ sql: "INSERT INTO d1_migrations (name) VALUES (?)", args: [file] });
      await tx.commit();
    } finally {
      if (!tx.closed) await tx.rollback();
    }
    appliedNow++;
    console.log(`applied  ${file}`);
  }
  console.log(
    appliedNow === 0
      ? `up to date (${all.length} migrations)`
      : `applied ${appliedNow} migration(s)`,
  );
}

/**
 * The build-time entry point. Vercel runs it before the app is compiled, so a
 * migration that cannot be applied fails the *build* and the previous deployment
 * keeps serving — the site never sees the pending state that turns into a 503.
 */
async function migrateDeploy() {
  // Same rule as server/runtime-settings.ts.
  const { RENDER, IS_PULL_REQUEST, VERCEL_ENV: mode } = process.env;
  const production = RENDER === "true" ? IS_PULL_REQUEST !== "true" : mode === "production";
  if (!production) {
    console.log(
      `[db] VERCEL_ENV=${mode ?? "unset"} — not a production deploy, no migrations applied`,
    );
    return;
  }
  if (!url) {
    console.warn(
      "[db] production build without TURSO_DATABASE_URL — skipping migrations; " +
        "the deploy will verify the ledger at boot and refuse to serve if anything is pending",
    );
    return;
  }
  await migrate();
  // The reference data travels with the release for the same reason the schema
  // does: a new category or city that the build forgot is a 500 on the page that
  // needed it. Seeds are hash-guarded and idempotent, so a repeat is a no-op.
  await seedCategories();
  await seedLocations([]);
}

/**
 * Note a seed as applied, the way the server does (server/shims/d1-libsql.ts
 * `seed`): keyed by file name, valued by a prefix of the content's SHA-256, so
 * the next cold start skips a file it has already seen and re-runs one that
 * changed. Same table, same hash — the two must agree or boot repeats the work.
 */
async function recordSeed(name, sql) {
  const client = connection();
  await client.executeMultiple(
    "CREATE TABLE IF NOT EXISTS d1_seeds (" +
      "name TEXT PRIMARY KEY, " +
      "hash TEXT NOT NULL, " +
      "applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  );
  await client.execute({
    sql:
      "INSERT INTO d1_seeds (name, hash, applied_at) VALUES (?, ?, CURRENT_TIMESTAMP) " +
      "ON CONFLICT(name) DO UPDATE SET hash = excluded.hash, applied_at = excluded.applied_at",
    args: [name, createHash("sha256").update(sql).digest("hex").slice(0, 16)],
  });
}

async function seedCategories() {
  const client = connection();
  const sql = readFileSync(join(ROOT, "database/seed/001-categories.sql"), "utf8");
  await client.executeMultiple(sql);
  await recordSeed("001-categories.sql", sql);
  const { rows } = await client.execute("SELECT count(*) FROM categories");
  console.log(`categories: ${rows[0][0]}`);
}

/**
 * Countries, states and the home market's cities (idempotent upserts), then
 * the store backfill at the end of the same file. Pass country codes to also
 * load their cities from database/seed/locations/<CC>.sql (generated with
 * `npm run locations:build -- --world`).
 */
async function seedLocations(codes) {
  const client = connection();
  const sql = readFileSync(join(ROOT, "database/seed/004-locations.sql"), "utf8");
  await client.executeMultiple(sql);
  await recordSeed("004-locations.sql", sql);
  for (const code of codes) {
    const file = join(ROOT, `database/seed/locations/${code.toUpperCase()}.sql`);
    if (!existsSync(file)) {
      console.error(`no ${file} — run: npm run locations:build -- --world`);
      process.exitCode = 1;
      continue;
    }
    await client.executeMultiple(readFileSync(file, "utf8"));
    console.log(`loaded cities: ${code.toUpperCase()}`);
  }
  if (codes.length) {
    // The backfill lives at the end of 004; run it again now the new cities exist.
    await client.executeMultiple(
      readFileSync(join(ROOT, "database/maintenance/backfill-store-locations.sql"), "utf8"),
    );
  }
  for (const table of ["countries", "states", "cities", "city_aliases"]) {
    const { rows } = await client.execute(`SELECT count(*) FROM ${table}`);
    console.log(`${table}: ${rows[0][0]}`);
  }
}

async function status() {
  const client = connection();
  const tables = (
    await client.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'products_fts_%' ORDER BY name",
    )
  ).rows.map((r) => String(r[0]));
  for (const table of tables) {
    const { rows } = await client.execute(`SELECT count(*) FROM "${table}"`);
    console.log(`${table.padEnd(24)} ${String(rows[0][0])}`);
  }
  const { rows } = await client.execute("SELECT name, applied_at FROM d1_migrations ORDER BY id");
  console.log(`\nmigrations applied: ${rows.length}`);
  if (tables.includes("d1_seeds")) {
    const seeds = await client.execute("SELECT name, hash, applied_at FROM d1_seeds ORDER BY name");
    for (const row of seeds.rows) console.log(`seed ${row[0]}  ${row[1]}  ${row[2]}`);
  }
}

const command = process.argv[2];
try {
  if (command === "migrate") await migrate();
  else if (command === "migrate-deploy") await migrateDeploy();
  else if (command === "seed-categories") await seedCategories();
  else if (command === "seed-locations") await seedLocations(process.argv.slice(3));
  else if (command === "status") await status();
  else {
    console.error(
      "Usage: scripts/turso.mjs <migrate [--allow-destructive]|migrate-deploy|seed-categories|seed-locations [CC…]|status>",
    );
    process.exit(2);
  }
} finally {
  client?.close();
}
