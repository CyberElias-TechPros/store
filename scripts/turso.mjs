#!/usr/bin/env node
/**
 * Turso/libSQL database helper for the Vercel deployment.
 *
 *   node --env-file=.env.local scripts/turso.mjs migrate          # apply migrations/*.sql
 *   node --env-file=.env.local scripts/turso.mjs seed-categories  # launch categories (idempotent)
 *   node --env-file=.env.local scripts/turso.mjs seed-locations [GH KE…]  # places + store backfill
 *   node --env-file=.env.local scripts/turso.mjs status           # row counts per table
 *
 * Needs TURSO_DATABASE_URL (libsql://…) and, for a hosted database,
 * TURSO_AUTH_TOKEN — the same two values the Vercel project uses. The server
 * applies migrations itself on first connect (server/shims/d1-libsql.ts), so
 * this script is for doing it *deliberately*: before the first deploy, when
 * inspecting a database, or when you would rather not have two cold-starting
 * instances race over `CREATE TABLE`. The bookkeeping is shared —
 * `d1_migrations` by file name, `d1_seeds` by content hash — so a migration or
 * seed applied here is not applied again at boot, and a seed file edited since
 * is (the server re-runs a seed whenever its text changes).
 *
 * Works against a local file too: TURSO_DATABASE_URL=file:./local.db.
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STATEMENT_BREAKPOINT = "--> statement-breakpoint";

function flag(name) {
  const hit = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
}

const url = flag("url") ?? process.env.TURSO_DATABASE_URL;
const authToken = flag("token") ?? process.env.TURSO_AUTH_TOKEN;
if (!url) {
  console.error("Set TURSO_DATABASE_URL (or pass --url=libsql://…) — see docs/runbook.md.");
  process.exit(2);
}

const { createClient } = await import("@libsql/client");
const client = createClient({ url, authToken, intMode: "number" });

async function migrate() {
  await client.executeMultiple(
    "CREATE TABLE IF NOT EXISTS d1_migrations (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "name TEXT NOT NULL UNIQUE, " +
      "applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  );
  const applied = new Set(
    (await client.execute("SELECT name FROM d1_migrations")).rows.map((r) => String(r[0])),
  );
  const dir = join(ROOT, "migrations");
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  let appliedNow = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(dir, file), "utf8");
    for (const statement of sql.split(STATEMENT_BREAKPOINT)) {
      if (statement.trim()) await client.executeMultiple(statement);
    }
    await client.execute({ sql: "INSERT INTO d1_migrations (name) VALUES (?)", args: [file] });
    appliedNow++;
    console.log(`applied  ${file}`);
  }
  console.log(
    appliedNow === 0
      ? `up to date (${files.length} migrations)`
      : `applied ${appliedNow} migration(s)`,
  );
}

/**
 * Note a seed as applied, the way the server does (server/shims/d1-libsql.ts
 * `seed`): keyed by file name, valued by a prefix of the content's SHA-256, so
 * the next cold start skips a file it has already seen and re-runs one that
 * changed. Same table, same hash — the two must agree or boot repeats the work.
 */
async function recordSeed(name, sql) {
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
  else if (command === "seed-categories") await seedCategories();
  else if (command === "seed-locations") await seedLocations(process.argv.slice(3));
  else if (command === "status") await status();
  else {
    console.error("Usage: scripts/turso.mjs <migrate|seed-categories|seed-locations [CC…]|status>");
    process.exit(2);
  }
} finally {
  client.close();
}
