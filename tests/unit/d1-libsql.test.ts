import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { LibsqlD1Database, openTursoDatabase } from "../../server/shims/d1-libsql";

/**
 * The Turso backend behind the D1-shaped contract the app's drizzle driver
 * talks to. Runs against an in-memory libSQL database (`libsql` native binding
 * ships with @libsql/client), so it exercises the real client — not a mock —
 * without a network or a Turso account.
 */
describe("d1-libsql shim (in-memory libSQL)", () => {
  let client: Client;
  let db: LibsqlD1Database;

  beforeAll(() => {
    client = createClient({ url: ":memory:", intMode: "number" });
    db = new LibsqlD1Database(client);
  });

  afterAll(() => {
    client.close();
  });

  it("runs statements with bound params and reports D1-shaped results", async () => {
    await db.exec("CREATE TABLE t (id TEXT PRIMARY KEY, n INTEGER, b BLOB)");

    const insert = await db
      .prepare("INSERT INTO t (id, n, b) VALUES (?, ?, ?)")
      .bind("a", 1, new Uint8Array([1, 2]))
      .run();
    expect(insert.success).toBe(true);
    expect(insert.meta.changes).toBe(1);
    expect(insert.results).toEqual([]);

    const all = await db
      .prepare("SELECT id, n, typeof(b) AS kind FROM t")
      .all<{ id: string; n: number; kind: string }>();
    expect(all.results).toEqual([{ id: "a", n: 1, kind: "blob" }]);
    expect(all.meta.rows_read).toBe(1);

    expect(await db.prepare("SELECT n FROM t WHERE id = ?").bind("a").first<number>("n")).toBe(1);
    expect(await db.prepare("SELECT n FROM t WHERE id = ?").bind("nope").first()).toBeNull();

    const raw = await db.prepare("SELECT id, n FROM t").raw<[string, number]>();
    expect(raw).toEqual([["a", 1]]);
  });

  it("treats booleans and undefined like D1 does (0/1 and NULL)", async () => {
    await db.prepare("INSERT INTO t (id, n) VALUES (?, ?)").bind("b", true).run();
    await db.prepare("INSERT INTO t (id, n) VALUES (?, ?)").bind("c", undefined).run();
    const rows = await db
      .prepare("SELECT id, n FROM t WHERE id IN ('b', 'c') ORDER BY id")
      .all<{ id: string; n: number | null }>();
    expect(rows.results).toEqual([
      { id: "b", n: 1 },
      { id: "c", n: null },
    ]);
  });

  it("runs a batch as one unit", async () => {
    const results = await db.batch([
      db.prepare("INSERT INTO t (id, n) VALUES ('d', 4)"),
      db.prepare("SELECT count(*) AS c FROM t"),
    ]);
    expect(results).toHaveLength(2);
    expect(results[1].results[0]).toEqual({ c: 4 });
  });

  it("applies the project's migrations and seeds the launch categories on first open", async () => {
    const opened = (await openTursoDatabase(":memory:", undefined)) as LibsqlD1Database;
    const categories = await opened
      .prepare("SELECT count(*) AS n FROM categories")
      .first<{ n: number }>();
    expect(categories?.n).toBe(48);

    // The taxonomy is grouped and typed: six sections, every row with a kind.
    const groups = await opened
      .prepare("SELECT count(DISTINCT group_slug) AS n FROM categories WHERE kind <> ''")
      .first<{ n: number }>();
    expect(groups?.n).toBe(6);

    // The canonical places are reference data: seeded on first connect, with
    // Port Harcourt reachable from the spellings vendors use.
    const places = await opened
      .prepare(
        "SELECT (SELECT count(*) FROM countries) AS countries, (SELECT count(*) FROM states WHERE country_code = 'NG' AND parent_id IS NULL) AS ng_states, (SELECT name FROM cities WHERE id = (SELECT city_id FROM city_aliases WHERE country_code = 'NG' AND key = 'ph')) AS ph",
      )
      .first<{ countries: number; ng_states: number; ph: string }>();
    expect(places).toMatchObject({ countries: 250, ng_states: 37, ph: "Port Harcourt" });

    // Every table the app reads exists, including the FTS5 index and its triggers.
    const tables = await opened
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'trigger') ORDER BY name")
      .all<{ name: string }>();
    const names = tables.results.map((row) => row.name);
    for (const expected of [
      "users",
      "stores",
      "products",
      "products_fts",
      "enquiries",
      "d1_migrations",
    ]) {
      expect(names).toContain(expected);
    }

    // Any fresh database ends up with the full, tracked migration set — which
    // is what lets the server open a brand-new Turso database on first boot.
    const reopened = (await openTursoDatabase(":memory:", undefined)) as LibsqlD1Database;
    const applied = await reopened
      .prepare("SELECT count(*) AS n FROM d1_migrations")
      .first<{ n: number }>();
    expect(applied?.n).toBeGreaterThanOrEqual(5);
  });

  it("re-applies a seed when its content changes and leaves the data alone when it does not", async () => {
    // A file-backed database, so a second open sees what the first recorded —
    // which is the production situation: one Turso database, many cold starts.
    const dir = mkdtempSync(join(tmpdir(), "d1-libsql-"));
    const url = `file:${join(dir, "store.db")}`;
    try {
      const first = (await openTursoDatabase(url, undefined)) as LibsqlD1Database;
      const seeds = await first
        .prepare("SELECT name, length(hash) AS len FROM d1_seeds ORDER BY name")
        .all<{ name: string; len: number }>();
      expect(seeds.results).toEqual([
        { name: "001-categories.sql", len: 16 },
        { name: "004-locations.sql", len: 16 },
      ]);

      // The database last saw an older taxonomy (the hash differs): the seed
      // runs again and the upsert restores the current name without touching
      // the id — so nothing pointing at the category moves.
      await first
        .prepare("UPDATE categories SET name = 'Old Fashion' WHERE slug = 'fashion'")
        .run();
      await first
        .prepare("UPDATE d1_seeds SET hash = 'stale' WHERE name = '001-categories.sql'")
        .run();
      const second = (await openTursoDatabase(url, undefined)) as LibsqlD1Database;
      const restored = await second
        .prepare("SELECT id, name FROM categories WHERE slug = 'fashion'")
        .first<{ id: string; name: string }>();
      expect(restored).toEqual({
        id: "0199b000000000000000000000000001",
        name: "Fashion & Clothing",
      });

      // Same content as last time: the seed is skipped, so an edit made in
      // the database since (an operator's rename, say) survives the restart.
      await second
        .prepare("UPDATE categories SET name = 'Fashion (edited)' WHERE slug = 'fashion'")
        .run();
      const third = (await openTursoDatabase(url, undefined)) as LibsqlD1Database;
      const kept = await third
        .prepare("SELECT name FROM categories WHERE slug = 'fashion'")
        .first<{ name: string }>();
      expect(kept?.name).toBe("Fashion (edited)");

      // A database from before `d1_seeds` existed (categories present, no
      // bookkeeping) gets the current seeds once — the case production was in.
      await third.prepare("DROP TABLE d1_seeds").run();
      await third.prepare("DELETE FROM categories WHERE kind <> 'goods'").run();
      const fourth = (await openTursoDatabase(url, undefined)) as LibsqlD1Database;
      const counts = await fourth
        .prepare(
          "SELECT (SELECT count(*) FROM categories) AS categories, (SELECT count(*) FROM d1_seeds) AS seeds",
        )
        .first<{ categories: number; seeds: number }>();
      expect(counts).toEqual({ categories: 48, seeds: 2 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
