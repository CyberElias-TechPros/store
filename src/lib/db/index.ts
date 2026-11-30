import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

/** Database accessor — one logical marketplace database (plan D1/D5). */
export function getDb(env: Pick<CloudflareEnvironment, "DB">) {
  return drizzle(env.DB, { schema });
}

export type Database = ReturnType<typeof getDb>;
