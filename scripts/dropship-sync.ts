import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "../src/lib/db/schema";
import { runAfkitDropshippingSync } from "../src/modules/dropshipping/sync";
import { mintCronToken } from "../src/modules/ops/sync-token";

/**
 * Runs the 12-hour Afkit -> Cyber Elias dropshipping sync.
 *
 *   npx tsx scripts/dropship-sync.ts            # directly against Turso
 *   npx tsx scripts/dropship-sync.ts --via-api  # ask the deployment to do it
 *
 * The two modes exist because the credentials live in different places. Vercel
 * owns the Turso URL and token; GitHub Actions owns neither unless somebody
 * pastes them into repository secrets. `--via-api` avoids that copy entirely:
 * it mints the same day-window token the server verifies (from
 * `TOKEN_SIGNING_KEY`, which is the one secret Actions does need) and calls
 * `POST /api/v1/admin/cron/dropship-sync`. The database password stays in Vercel.
 */

async function viaApi(): Promise<number> {
  const secret = process.env.TOKEN_SIGNING_KEY;
  const base = (process.env.PUBLIC_URL ?? "https://bizz.name.ng").replace(/\/+$/, "");
  if (!secret) throw new Error("TOKEN_SIGNING_KEY is required for --via-api");

  const token = await mintCronToken(secret);
  const res = await fetch(`${base}/api/v1/admin/cron/dropship-sync`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "user-agent": "bizz-dropship-sync/1.0 (+github-actions)",
    },
  });

  const body = (await res.json().catch(() => null)) as {
    success?: boolean;
    data?: { synced?: number };
    error?: { message?: string };
  } | null;

  if (!res.ok || !body?.success) {
    throw new Error(
      `Sync endpoint failed (HTTP ${res.status}): ${body?.error?.message ?? "no message"}`,
    );
  }

  return body.data?.synced ?? 0;
}

async function viaTurso(): Promise<number> {
  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;

  if (!url) {
    throw new Error("TURSO_DATABASE_URL is required (or set TOKEN_SIGNING_KEY and use --via-api)");
  }

  const client = createClient({ url, authToken });
  const db = drizzle(client, { schema }) as unknown as Parameters<
    typeof runAfkitDropshippingSync
  >[0];

  const result = await runAfkitDropshippingSync(db);
  return result.synced;
}

async function main() {
  const synced = process.argv.includes("--via-api") ? await viaApi() : await viaTurso();
  console.log(`Afkit dropshipping sync complete: ${synced} products synced.`);
}

main().catch((err) => {
  console.error("Dropshipping sync failed:", err);
  process.exit(1);
});
