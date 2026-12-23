import type { Database } from "./index";

const byDatabase = new WeakMap<Database, Map<string, unknown>>();

/**
 * Build a query once per database and reuse it.
 *
 * Drizzle assembling SQL text costs more CPU than anything else in a public
 * page's loader, and the text is the same every time. `name` must identify the
 * text: include whatever decides which conditions are present. Values that
 * change go in as `sql.placeholder(...)`.
 */
export function prepared<T>(db: Database, name: string, build: (db: Database) => T): T {
  let queries = byDatabase.get(db);
  if (!queries) byDatabase.set(db, (queries = new Map()));
  let query = queries.get(name) as T | undefined;
  if (!query) queries.set(name, (query = build(db)));
  return query;
}
