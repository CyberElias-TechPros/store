/**
 * A D1-shaped database backed by Turso (libSQL) — the *persistent* option for
 * the Vercel deployment.
 *
 * `d1-sqlite.ts` gives Vercel a database that lives in `/tmp` and vanishes on
 * the next cold start: right for a preview, wrong for production. When the
 * project sets `TURSO_DATABASE_URL` (and `TURSO_AUTH_TOKEN`), `server/env.ts`
 * opens this instead, and the whole app — every loader, action and API route
 * through `getDb(env)` → `drizzle(env.DB)` with the D1 driver — keeps working
 * untouched, because the surface implemented here is the same one D1 offers:
 * `prepare` → `bind` → `all | run | raw | first`, plus `batch` and `exec`.
 *
 * Migrations are the same `migrations/*.sql` files Cloudflare applies, tracked
 * in a `d1_migrations` table by file name, applied on first connect. Nothing
 * in the application uses `db.transaction()` (drizzle's D1 session has none),
 * so a remote libSQL connection needs no transaction support beyond `batch`.
 *
 * Seeds: the category taxonomy (`database/seed/001-categories.sql`) and the
 * canonical places (`004-locations.sql`) are reference data the app cannot run
 * without, and both files are upserts written to be re-run. They are tracked
 * in a `d1_seeds` table by *content hash*, not by name: a seed is applied when
 * its text differs from what the database last saw, and skipped while it is
 * the same. So a deploy that renames a category or adds a city rolls that out
 * on its first connect, with no one holding the Turso credentials — which is
 * how production actually gets updated, since the repository has no
 * `TURSO_*` secrets. The demo storefront stays a local-only seed — production
 * should start empty.
 *
 * Cost note: every statement is an HTTPS round trip to Turso's edge, so the
 * queries that already batch their work (`getVendorTotals`, `getMarketplaceStats`)
 * stay fast; the N+1 patterns the D1 version tolerated should not be added.
 */

import { createHash } from "node:crypto";
import { basename } from "node:path";
import type { Client, InValue, ResultSet, Row } from "@libsql/client";

type BindValue =
  null | undefined | number | bigint | boolean | string | ArrayBuffer | ArrayBufferView;
type D1Row = Record<string, unknown>;

interface D1Meta {
  duration: number;
  size_after: number;
  rows_read: number;
  rows_written: number;
  last_row_id: number;
  changed_db: boolean;
  changes: number;
}

interface D1Result<T = D1Row> {
  success: boolean;
  results: T[];
  meta: D1Meta;
}

interface D1ExecResult {
  count: number;
  duration: number;
}

/** Drizzle's migration files separate statements with this marker. */
const STATEMENT_BREAKPOINT = "--> statement-breakpoint";

const MIGRATIONS = import.meta.glob("../../migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/**
 * The reference-data seeds, in the order they must run: the category taxonomy,
 * then countries, states, Nigerian places and aliases (which ends with the
 * store backfill). Both are idempotent upserts — see each file's header.
 * `002-storefront.sql` (the demo shop) and `003-*` are deliberately not here.
 */
const SEEDS = import.meta.glob(
  ["../../database/seed/001-categories.sql", "../../database/seed/004-locations.sql"],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

/**
 * D1 accepts booleans and ArrayBuffers; libSQL wants numbers and Uint8Array.
 * (Booleans are accepted by @libsql/client too, but D1's 0/1 convention is
 * what the schema's integer columns expect, so normalise rather than trust.)
 */
function toLibsqlArg(value: BindValue): InValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return value;
}

/** `Row` is array-positioned; D1 clients want column-keyed objects. */
function rowToObject<T>(row: Row, columns: readonly string[]): T {
  const out: D1Row = {};
  for (let i = 0; i < columns.length; i++) out[columns[i]] = row[i];
  return out as T;
}

function toResult<T = D1Row>(rs: ResultSet, startedAt: number, withRows: boolean): D1Result<T> {
  const results = withRows ? rs.rows.map((row) => rowToObject<T>(row, rs.columns)) : [];
  const changes = rs.rowsAffected;
  return {
    success: true,
    results,
    meta: {
      duration: performance.now() - startedAt,
      size_after: 0,
      rows_read: rs.rows.length,
      rows_written: changes,
      last_row_id: Number(rs.lastInsertRowid ?? 0n),
      changed_db: changes > 0,
      changes,
    },
  };
}

class LibsqlStatement {
  constructor(
    private readonly client: Client,
    private readonly sql: string,
    private readonly params: BindValue[] = [],
  ) {}

  bind(...values: BindValue[]): LibsqlStatement {
    return new LibsqlStatement(this.client, this.sql, values);
  }

  private args(): InValue[] {
    return this.params.map(toLibsqlArg);
  }

  /** What `client.batch` wants: the statement with its bound arguments. */
  statement(): { sql: string; args: InValue[] } {
    return { sql: this.sql, args: this.args() };
  }

  private async execute(): Promise<ResultSet> {
    return this.client.execute(this.statement());
  }

  async all<T = D1Row>(): Promise<D1Result<T>> {
    const startedAt = performance.now();
    return toResult<T>(await this.execute(), startedAt, true);
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    const rs = await this.execute();
    return rs.rows.map((row) => Array.from(row) as unknown as T);
  }

  async run(): Promise<D1Result> {
    const startedAt = performance.now();
    return toResult(await this.execute(), startedAt, false);
  }

  async first<T = D1Row>(column?: string): Promise<T | null> {
    const { results } = await this.all<T>();
    const row = results[0];
    if (row === undefined) return null;
    return (column === undefined ? row : (row as D1Row)[column]) as T;
  }
}

class LibsqlD1Database {
  constructor(private readonly client: Client) {}

  prepare(query: string): LibsqlStatement {
    return new LibsqlStatement(this.client, query);
  }

  /** D1 runs a batch as one implicit transaction; so does libSQL's `batch`. */
  async batch(statements: LibsqlStatement[]): Promise<D1Result[]> {
    const startedAt = performance.now();
    const sets = await this.client.batch(
      statements.map((statement) => statement.statement()),
      "write",
    );
    return sets.map((rs) => toResult(rs, startedAt, true));
  }

  async exec(query: string): Promise<D1ExecResult> {
    const startedAt = performance.now();
    await this.client.executeMultiple(query);
    const count = query.split(";").filter((part) => part.trim().length > 0).length;
    return { count, duration: performance.now() - startedAt };
  }
}

function sortedEntries(files: Record<string, string>): [string, string][] {
  return Object.entries(files).sort(([a], [b]) => a.localeCompare(b));
}

/**
 * "table already exists" is the one race two cold-starting instances can hit
 * when both run the same migration at once; everything else is a real error.
 */
function isAlreadyExists(error: unknown): boolean {
  return /already exists/i.test(error instanceof Error ? error.message : String(error));
}

/** Apply the Drizzle migrations (tracked by file name, like `wrangler d1`). */
async function migrate(client: Client): Promise<void> {
  await client.executeMultiple(
    "CREATE TABLE IF NOT EXISTS d1_migrations (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "name TEXT NOT NULL UNIQUE, " +
      "applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  );
  const applied = new Set(
    (await client.execute("SELECT name FROM d1_migrations")).rows.map((row) => String(row[0])),
  );
  for (const [file, sql] of sortedEntries(MIGRATIONS)) {
    const name = basename(file);
    if (applied.has(name)) continue;
    for (const statement of sql.split(STATEMENT_BREAKPOINT)) {
      if (!statement.trim()) continue;
      try {
        await client.executeMultiple(statement);
      } catch (error) {
        if (isAlreadyExists(error)) continue;
        throw error;
      }
    }
    try {
      await client.execute({ sql: "INSERT INTO d1_migrations (name) VALUES (?)", args: [name] });
    } catch {
      // Another instance recorded it first — same migration, same end state.
    }
  }
}

/** What `d1_seeds` records for a seed file: enough of a SHA-256 to notice any edit. */
export function seedHash(sql: string): string {
  return createHash("sha256").update(sql).digest("hex").slice(0, 16);
}

/**
 * Apply every seed whose content the database has not seen yet.
 *
 * Before this table existed the shim seeded only into *empty* tables, so a
 * database that already had the launch categories never received a later
 * version of the file — production ran the listing-kinds migration and ended
 * up with "Vehicles" and "Property" groups that had no categories in them.
 * Tracking the hash instead means an edited seed ships with the next deploy
 * and an unchanged one costs one SELECT. A database from before the table
 * re-runs both seeds once; they are upserts, so that is a no-op for every row
 * that already matches.
 *
 * Two instances cold-starting together may both apply a seed: same upserts,
 * same end state, and the bookkeeping row is itself an upsert.
 *
 * A seed that fails is logged and *skipped*, never thrown: reference data is
 * nice to have current, but the site must keep serving with what the database
 * already holds. (The first version threw, `previewEnv()` memoised the
 * rejection, and production returned 500 on every route for five minutes.)
 * The hash is only recorded on success, so the next cold start tries again —
 * and the error is in the runtime log each time until it is fixed.
 */
async function seed(client: Client): Promise<void> {
  await client.executeMultiple(
    "CREATE TABLE IF NOT EXISTS d1_seeds (" +
      "name TEXT PRIMARY KEY, " +
      "hash TEXT NOT NULL, " +
      "applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  );
  const applied = new Map(
    (await client.execute("SELECT name, hash FROM d1_seeds")).rows.map((row) => [
      String(row[0]),
      String(row[1]),
    ]),
  );
  for (const [file, sql] of sortedEntries(SEEDS)) {
    const name = basename(file);
    const hash = seedHash(sql);
    if (applied.get(name) === hash) continue;
    try {
      await client.executeMultiple(sql);
      await client.execute({
        sql:
          "INSERT INTO d1_seeds (name, hash, applied_at) VALUES (?, ?, CURRENT_TIMESTAMP) " +
          "ON CONFLICT(name) DO UPDATE SET hash = excluded.hash, applied_at = excluded.applied_at",
        args: [name, hash],
      });
      console.log(`[db] seeded ${name} (${hash})`);
    } catch (error) {
      console.error(`[db] seed ${name} (${hash}) failed; serving without it:`, error);
    }
  }
}

/**
 * Open the Turso database, migrating and seeding on first use. Returns the
 * object to expose as `env.DB`. Memoisation is the caller's job (see
 * server/env.ts) so two first requests cannot both run the migrations.
 */
export async function openTursoDatabase(
  url: string,
  authToken: string | undefined,
): Promise<unknown> {
  const { createClient } = await import("@libsql/client");
  const client = createClient({ url, authToken, intMode: "number" });
  await migrate(client);
  await seed(client);
  console.log(`[db] Turso/libSQL backend at ${url}`);
  return new LibsqlD1Database(client);
}

/** Exported for the unit test, which runs the shim against an in-memory libSQL. */
export { LibsqlD1Database };
