/**
 * Cron-callable sync authentication.
 *
 * The 12-hour dropshipping sync has to run somewhere. GitHub Actions is $0 but
 * needs the Turso credentials as repository secrets, and a workflow cannot write
 * secrets to its own repository — so there is no way for the workflow to be the
 * thing that holds the database password without a human pasting it in.
 *
 * The alternative used here removes that step entirely: the workflow calls the
 * deployed app (`POST /api/v1/admin/cron/dropship-sync`), which already has the
 * Turso credentials from Vercel, and proves it is allowed to by presenting a
 * signed token derived from `TOKEN_SIGNING_KEY` — a secret Vercel already has.
 * Nothing new has to be stored on the GitHub side, so the sync starts working
 * the moment this merges, with no copy-and-paste of production credentials.
 *
 * The token is minted, not generated randomly, so it can be reproduced by both
 * sides without a database table: `hex(HMAC-SHA256(key, "cron:" + date))`, where
 * `date` is the UTC day. Day granularity means a leaked token is useless after
 * today, and clock skew of a few minutes still works because yesterday and
 * tomorrow are accepted alongside today.
 */

import { hmacSha256Hex, timingSafeEqualHex } from "~/lib/crypto";

const DOMAIN = "cron:dropship";

function utcDay(offsetDays = 0): string {
  const now = new Date(Date.now() + offsetDays * 86_400_000);
  return now.toISOString().slice(0, 10);
}

/** Today, yesterday and tomorrow — the tolerance clock skew needs. */
export function acceptedCronDates(): string[] {
  return [utcDay(-1), utcDay(0), utcDay(1)];
}

/** Token a caller presents: valid for the current ±1 UTC day window. */
export async function mintCronToken(secret: string): Promise<string> {
  return hmacSha256Hex(secret, `${DOMAIN}:${utcDay()}`);
}

/** All tokens this server would accept right now. */
export async function acceptedCronTokens(secret: string): Promise<string[]> {
  return Promise.all(acceptedCronDates().map((day) => hmacSha256Hex(secret, `${DOMAIN}:${day}`)));
}

/**
 * Verifies a presented token. Returns the matching day so the API can log which
 * window was used, or `null` when nothing matches.
 */
export async function verifyCronToken(
  secret: string | undefined,
  presented: string | null,
): Promise<string | null> {
  if (!secret || !presented) return null;
  const days = acceptedCronDates();
  const expected = await acceptedCronTokens(secret);
  for (let i = 0; i < expected.length; i++) {
    if (timingSafeEqualHex(expected[i]!, presented.trim().toLowerCase())) return days[i]!;
  }
  return null;
}
