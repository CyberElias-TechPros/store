/**
 * A D1-shaped database backed by Node's built-in SQLite (`node:sqlite`).
 *
 * Why this exists: every loader, action and API route reaches the database
 * through `getDb(env)` → `drizzle(env.DB)` with the `drizzle-orm/d1` driver,
 * and `env.DB` is a Cloudflare binding that does not exist on Vercel. Rather
 * than fork 30 route files, this module offers the same contract from the
 * Vercel side. Drizzle's D1 driver only calls `prepare` → `bind` →
 * `all | run | raw`, plus `batch`, so that is the whole surface implemented.
 *
 * It is a *preview* database. Vercel's filesystem is read-only except `/tmp`,
 * which is per function instance and discarded on the next cold start, so the
 * file is migrated and seeded on first use and lives exactly as long as the
 * instance. Writes survive while the instance is warm and vanish afterwards —
 * fine for looking at the product, wrong for anything that must persist. The
 * production database is D1 behind the Cloudflare Worker (see docs/runbook.md).
 *
 * Migrations and seeds are inlined at build time (`?raw`), so the function
 * bundle needs no file tracing to find them.
 */

import { mkdirSync } from "node:fs";
import { basename, dirname } from "node:path";
import type { DatabaseSync, StatementSync } from "node:sqlite";

type BindValue =
  null | undefined | number | bigint | boolean | string | ArrayBuffer | ArrayBufferView;
type Row = Record<string, unknown>;

interface D1Meta {
  duration: number;
  size_after: number;
  rows_read: number;
  rows_written: number;
  last_row_id: number;
  changed_db: boolean;
  changes: number;
}

interface D1Result<T = Row> {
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

const SEEDS = import.meta.glob("../../database/seed/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** Loaded inside `openPreviewDatabase` so the warning filter below is in place first. */
type NodeSqlite = typeof import("node:sqlite");

/** `node:sqlite` prints one ExperimentalWarning on import; drop only that one. */
function silenceSqliteExperimentalWarning(): void {
  const warnings = process.listeners("warning");
  process.removeAllListeners("warning");
  process.on("warning", (warning) => {
    if (warning.name === "ExperimentalWarning" && warning.message.includes("SQLite")) return;
    for (const listener of warnings) listener(warning);
  });
}

/** D1 accepts booleans and ArrayBuffers; node:sqlite wants 0/1 and Uint8Array. */
function toSqliteParam(value: BindValue): null | number | bigint | string | Uint8Array {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return value;
}

/** node:sqlite hands back BigInt and Uint8Array; D1 hands back Number and ArrayBuffer. */
function normalizeValue(value: unknown): unknown {
  if (typeof value === "bigint") return Number(value);
  if (value instanceof Uint8Array) {
    return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
  }
  return value;
}

function normalizeRow<T>(row: Row | unknown[]): T {
  if (Array.isArray(row)) return row.map(normalizeValue) as T;
  const out: Row = {};
  for (const [key, value] of Object.entries(row)) out[key] = normalizeValue(value);
  return out as T;
}

function buildMeta(
  changes: number,
  lastRowId: number,
  rowsRead: number,
  startedAt: number,
): D1Meta {
  return {
    duration: performance.now() - startedAt,
    size_after: 0,
    rows_read: rowsRead,
    rows_written: changes,
    last_row_id: lastRowId,
    changed_db: changes > 0,
    changes,
  };
}

class SqliteStatement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly params: BindValue[] = [],
  ) {}

  bind(...values: BindValue[]): SqliteStatement {
    return new SqliteStatement(this.db, this.sql, values);
  }

  private prepare(): StatementSync {
    const statement = this.db.prepare(this.sql);
    statement.setReadBigInts(true);
    return statement;
  }

  private args(): (null | number | bigint | string | Uint8Array)[] {
    return this.params.map(toSqliteParam);
  }

  async all<T = Row>(): Promise<D1Result<T>> {
    return this.allSync<T>();
  }

  allSync<T = Row>(): D1Result<T> {
    const startedAt = performance.now();
    const rows = this.prepare().all(...this.args());
    const results = rows.map((row) => normalizeRow<T>(row as Row));
    return {
      success: true,
      results,
      meta: buildMeta(0, 0, results.length, startedAt),
    };
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    const statement = this.prepare();
    statement.setReturnArrays(true);
    return statement.all(...this.args()).map((row) => normalizeRow<T>(row as unknown as unknown[]));
  }

  async run(): Promise<D1Result> {
    const startedAt = performance.now();
    const { changes, lastInsertRowid } = this.prepare().run(...this.args());
    const count = Number(changes);
    return {
      success: true,
      results: [],
      meta: buildMeta(count, Number(lastInsertRowid), 0, startedAt),
    };
  }

  async first<T = Row>(column?: string): Promise<T | null> {
    const { results } = await this.all<T>();
    const row = results[0];
    if (row === undefined) return null;
    return (column === undefined ? row : (row as Row)[column]) as T;
  }
}

class SqliteD1Database {
  constructor(private readonly db: DatabaseSync) {}

  /**
   * Release the underlying node:sqlite handle. D1 has no close — a worker
   * connection lives for the request — but a test that opens an on-disk DB
   * must close it before deleting the file, and on Windows a directory
   * holding an open SQLite file refuses to be removed (EPERM).
   */
  close(): void {
    this.db.close();
  }

  prepare(query: string): SqliteStatement {
    return new SqliteStatement(this.db, query);
  }

  /** D1 runs a batch as one implicit transaction; so does this. */
  async batch(statements: SqliteStatement[]): Promise<D1Result[]> {
    this.db.exec("BEGIN");
    try {
      const results: D1Result[] = [];
      // No awaits inside a synchronous SQLite transaction: a second request
      // on this connection must not enter the batch before COMMIT.
      for (const statement of statements) results.push(statement.allSync());
      this.db.exec("COMMIT");
      return results;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  async exec(query: string): Promise<D1ExecResult> {
    const startedAt = performance.now();
    this.db.exec(query);
    const count = query.split(";").filter((part) => part.trim().length > 0).length;
    return { count, duration: performance.now() - startedAt };
  }
}

function sortedEntries(files: Record<string, string>): [string, string][] {
  return Object.entries(files).sort(([a], [b]) => a.localeCompare(b));
}

/** Apply the Drizzle migrations (tracked by file name, like `wrangler d1`). */
function migrate(db: DatabaseSync): void {
  db.exec(
    "CREATE TABLE IF NOT EXISTS d1_migrations (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "name TEXT NOT NULL UNIQUE, " +
      "applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  );
  const applied = new Set(
    (db.prepare("SELECT name FROM d1_migrations").all() as { name: string }[]).map(
      (row) => row.name,
    ),
  );
  for (const [file, sql] of sortedEntries(MIGRATIONS)) {
    const name = basename(file);
    if (applied.has(name)) continue;
    for (const statement of sql.split(STATEMENT_BREAKPOINT)) {
      if (statement.trim()) db.exec(statement);
    }
    db.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(name);
  }
}

/** Seed an empty storefront, the same files `npm run db:seed:local` runs. */
function seed(db: DatabaseSync): void {
  const { n } = db.prepare("SELECT count(*) AS n FROM stores").get() as { n: number };
  if (n > 0) return;
  for (const [, sql] of sortedEntries(SEEDS)) db.exec(sql);
}

/**
 * Open (and on first use, migrate + seed) the preview database at `file`.
 * Returns the object to expose as `env.DB`.
 */
export async function openPreviewDatabase(file: string): Promise<unknown> {
  silenceSqliteExperimentalWarning();
  const { DatabaseSync } = (await import("node:sqlite")) as NodeSqlite;
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL");
  migrate(db);
  seed(db);
  return new SqliteD1Database(db);
}
