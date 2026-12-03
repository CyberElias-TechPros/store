import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "../src/lib/db/schema";
import { runAfkitDropshippingSync } from "../src/modules/dropshipping/sync";

async function main() {
  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;

  if (!url) {
    throw new Error("TURSO_DATABASE_URL is required");
  }

  const client = createClient({ url, authToken });
  const db = drizzle(client, { schema }) as unknown as Parameters<typeof runAfkitDropshippingSync>[0];

  const result = await runAfkitDropshippingSync(db);
  console.log(`Afkit dropshipping sync complete: ${result.synced} products synced.`);
}

main().catch((err) => {
  console.error("Dropshipping sync failed:", err);
  process.exit(1);
});
