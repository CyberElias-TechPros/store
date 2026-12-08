// Rehearse on in-memory SQLite only. Keep already-applied migration files immutable.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";

// These four migrations shipped in an unpromoted build. They are retired, not
// rolled back: rehearse against copies of both schemas and never reuse their IDs.
const retired = new Set([
  "migrations/0017_product_creation_key.sql",
  "migrations/0018_analytics_rollup_health.sql",
  "migrations/0019_product_creation_fingerprint.sql",
  "migrations/0020_store_opening_hours.sql",
]);
const retiredIds = new Set([...retired].map((name) => name.split("_")[0]));
const baseline = process.argv[2];
if (baseline && !/^[0-9a-f]{40}$/i.test(baseline)) {
  throw new Error("Usage: node scripts/check-migrations.mjs [base commit SHA]");
}
const current = readdirSync("migrations")
  .filter((name) => /^\d+_.*\.sql$/.test(name))
  .sort()
  .map((name) => `migrations/${name}`);
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const prior = baseline
  ? git("ls-tree", "--name-only", `${baseline}:migrations`)
      .trim()
      .split("\n")
      .filter((name) => /^\d+_.*\.sql$/.test(name))
      .sort()
      .map((name) => `migrations/${name}`)
  : current.slice(0, -1);
const lastPrior = prior.at(-1);
const currentSet = new Set(current);
const priorSet = new Set(prior);
for (const name of current) {
  assert(!retiredIds.has(name.split("_")[0]), `Retired migration ID reused: ${name}`);
}
for (const name of prior) {
  if (retired.has(name)) continue;
  assert(currentSet.has(name), `Already deployed migration was removed: ${name}`);
  if (baseline)
    assert.equal(
      readFileSync(name, "utf8"),
      git("show", `${baseline}:${name}`),
      `Already deployed migration was edited: ${name}`,
    );
}
const pending = current.filter((name) => !priorSet.has(name));
for (const name of pending)
  assert(!lastPrior || name > lastPrior, `Migration must sort after the existing chain: ${name}`);

const migrate = (db, files, sha) => {
  for (const name of files) {
    db.exec("BEGIN");
    try {
      db.exec(sha ? git("show", `${sha}:${name}`) : readFileSync(name, "utf8"));
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw new Error(`Could not apply ${name}`, { cause: error });
    }
  }
};
const probe = (db) => {
  assert.equal(db.prepare("PRAGMA quick_check").get().quick_check, "ok");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.exec("INSERT INTO products_fts(products_fts) VALUES('integrity-check')");
};
const snapshot = (db) => db.prepare("SELECT id, slug, status FROM products ORDER BY id").all();
const seed = (db, sha) => {
  for (const name of ["001-categories.sql", "002-storefront.sql"]) {
    const path = `database/seed/${name}`;
    db.exec(sha ? git("show", `${sha}:${path}`) : readFileSync(path, "utf8"));
  }
  assert(snapshot(db).length > 0, "Release rehearsal needs representative listings");
};
const fresh = new DatabaseSync(":memory:");
try {
  migrate(fresh, current);
  seed(fresh);
  probe(fresh);
  console.log(`Fresh schema: ${current.length} migrations; catalogue and integrity checks passed.`);
} finally {
  fresh.close();
}
const upgrade = new DatabaseSync(":memory:");
try {
  migrate(upgrade, prior, baseline);
  seed(upgrade, baseline);
  const before = snapshot(upgrade);
  migrate(upgrade, pending);
  assert.deepEqual(
    snapshot(upgrade),
    before,
    "Upgrade removed, renamed or changed visibility of a seeded listing",
  );
  probe(upgrade);
  console.log(
    `Upgrade: ${prior.length} applied + ${pending.length} new; ${before.length} listings preserved.`,
  );
} finally {
  upgrade.close();
}
