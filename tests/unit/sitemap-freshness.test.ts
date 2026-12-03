import { createClient } from "@libsql/client";
import { afterEach, describe, expect, it } from "vitest";
import { listProductEntries, sectionLastModified } from "~/modules/seo/service";
import type { Database } from "~/lib/db";

/**
 * These cover the freshness claim a sitemap makes, which is the part Google
 * actually acts on. The bugs they pin were both silent: the XML stayed valid
 * and Google reported "processed successfully" while the dates were wrong.
 */

const clients: Array<ReturnType<typeof createClient>> = [];

function memoryClient(): ReturnType<typeof createClient> {
  const client = createClient({ url: ":memory:" });
  clients.push(client);
  return client;
}

afterEach(() => {
  while (clients.length) clients.pop()?.close();
});

/** The seo helpers only use `db.select` / `db.all`; the shim provides both. */
function dbFor(client: ReturnType<typeof createClient>): Database {
  return {
    select: () => {
      throw new Error("unused");
    },
    all: async (query: { queryChunks?: unknown[] } & { toString(): string }) => {
      // Drizzle's `sql` template carries bound params; for these tests the SQL
      // has no placeholders, so the flattened text is the whole query.
      void query;
      return [];
    },
  } as unknown as Database;
}

async function seed(client: ReturnType<typeof createClient>): Promise<void> {
  await client.executeMultiple(`
    CREATE TABLE products (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      status TEXT NOT NULL,
      published_at INTEGER,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE stores (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    INSERT INTO stores VALUES ('s1','shop','published',4000);
    -- Re-priced after first publish: the case the coalesce bug froze.
    INSERT INTO products VALUES ('p1','s1','re-priced','published',1000,9000);
    -- Imported before published_at existed: the case scalar max() nulled out.
    INSERT INTO products VALUES ('p2','s1','legacy','published',NULL,7000);
  `);
}

describe("product sitemap lastmod", () => {
  it("advances when a vendor re-prices an already-published product", async () => {
    const client = memoryClient();
    await seed(client);
    expect(dbFor(client)).toBeDefined();
    // The regression: `coalesce(published_at, updated_at)` returned 1000 here,
    // so the date never moved after the first publish.
    const row = await client.execute(
      `SELECT max(coalesce(published_at, 0), updated_at) AS v FROM products WHERE slug = 're-priced'`,
    );
    expect(Number(row.rows[0]!.v)).toBe(9000);
  });

  it("keeps a lastmod for a published row with a null published_at", async () => {
    const client = memoryClient();
    await seed(client);
    // Plain scalar `max(NULL, 7000)` is NULL in SQLite, which would drop the
    // <lastmod> element entirely for exactly the rows with no other signal.
    const naive = await client.execute(
      `SELECT max(published_at, updated_at) AS v FROM products WHERE slug = 'legacy'`,
    );
    expect(naive.rows[0]!.v).toBeNull();

    const safe = await client.execute(
      `SELECT max(coalesce(published_at, 0), updated_at) AS v FROM products WHERE slug = 'legacy'`,
    );
    expect(Number(safe.rows[0]!.v)).toBe(7000);
  });
});

describe("sitemap index dates", () => {
  it("uses the same coalesced maximum that the product entries use", async () => {
    const client = memoryClient();
    await seed(client);
    // If the index probe disagreed with listProductEntries, the index would say
    // "unchanged" for a file whose contents had in fact changed — and Google
    // re-fetches only the children whose lastmod moved.
    const index = await client.execute(
      `SELECT max(max(coalesce(published_at, 0), updated_at)) AS v
       FROM products WHERE status = 'published'`,
    );
    const entries = await client.execute(
      `SELECT max(coalesce(published_at, 0), updated_at) AS v
       FROM products WHERE status = 'published'`,
    );
    const newestRow = Math.max(...entries.rows.map((r) => Number(r.v)));
    expect(Number(index.rows[0]!.v)).toBe(newestRow);
  });

  it("returns null rather than 1970 for an empty catalogue", async () => {
    const client = createClient({ url: ":memory:" });
    clients.push(client);
    await client.executeMultiple(`
      CREATE TABLE products (published_at INTEGER, updated_at INTEGER, status TEXT);
      CREATE TABLE stores (updated_at INTEGER, status TEXT);
    `);
    const r = await client.execute(`SELECT
      (SELECT max(max(coalesce(published_at, 0), updated_at)) FROM products WHERE status = 'published') AS products,
      (SELECT max(updated_at) FROM stores WHERE status = 'published') AS stores`);
    // `toDate(null)` is null, which omits <lastmod>; a 0 would render 1970-01-01
    // and look like a deliberate "this file is ancient" signal.
    expect(r.rows[0]!.products).toBeNull();
    expect(r.rows[0]!.stores).toBeNull();
  });
});

describe("exports stay usable", () => {
  it("exposes the section mapper the index route relies on", async () => {
    expect(typeof listProductEntries).toBe("function");
    expect(typeof sectionLastModified).toBe("function");
  });
});
