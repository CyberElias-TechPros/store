import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

const connect = (binding: D1Database) => drizzle(binding, { schema });

export type Database = ReturnType<typeof connect>;

const opened = new WeakMap<D1Database, Database>();

/** Database accessor — one logical marketplace database (plan D1/D5). */
export function getDb(env: Pick<CloudflareEnvironment, "DB">): Database {
  let db = opened.get(env.DB);
  // Reading the schema again for every request is wasted work, and the queries
  // kept by `prepared` belong to this object.
  if (!db) opened.set(env.DB, (db = connect(env.DB)));
  return db;
}
