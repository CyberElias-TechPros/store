/**
 * When to ask a seller about delivery, returns and brand — and when to stop.
 *
 * The readiness report is a list of questions only the seller can answer, so it
 * is useful exactly once. Turned into a permanent banner it becomes the thing
 * every dashboard earns a reputation for: a checklist that never goes away, on
 * every screen, for a seller with thirty listings and no time.
 *
 * So the nudge has three states, and this module owns them:
 *
 *   complete   nothing to ask. No card.
 *   snoozed    dismissed by this browser in the last seven days. No card.
 *   asking     there is a real question and it has not been waved away.
 *
 * The dismissal lives in a cookie rather than a column because it is a UI
 * preference, not a fact about the shop: it should not follow a seller to a
 * second device, it should not need a migration, and "I have seen this" has no
 * business in an audit trail. The cost of the choice is stated plainly — a
 * seller who clears cookies is asked once more, which is the failure mode of a
 * reminder, not of a contract.
 */

export const READINESS_NUDGE_COOKIE = "readiness_seen";
export const READINESS_NUDGE_DAYS = 7;
const MAX_AGE_SECONDS = READINESS_NUDGE_DAYS * 24 * 60 * 60;

export type NudgeState = "complete" | "snoozed" | "asking";

export function serializeReadinessNudge(storeId: string, opts: { secure: boolean }): string {
  const parts = [
    `${READINESS_NUDGE_COOKIE}=${encodeURIComponent(storeId)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${MAX_AGE_SECONDS}`,
  ];
  if (opts.secure) parts.push("Secure");
  return parts.join("; ");
}

/** The stores dismissed in this browser, by id. */
export function readReadinessNudge(header: string | null | undefined): string[] {
  if (!header) return [];
  const out: string[] = [];
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== READINESS_NUDGE_COOKIE) continue;
    const value = rest.join("=");
    if (!value) continue;
    try {
      out.push(decodeURIComponent(value));
    } catch {
      // A corrupt cookie is "nothing dismissed", not a 500 on the dashboard.
    }
  }
  return out;
}

/**
 * Whether to show the card at all.
 *
 * `score` is the published-catalogue completeness from `merchant-readiness.ts`.
 * A store with nothing published has no score to improve and gets no card —
 * onboarding already owns that moment, and two prompts for one first listing is
 * how a seller learns to ignore both.
 */
export function readinessNudge(input: {
  score: number;
  publishedCount: number;
  storeId: string;
  dismissedStoreIds: string[];
}): NudgeState {
  if (input.publishedCount === 0) return "complete";
  if (input.dismissedStoreIds.includes(input.storeId)) return "snoozed";
  if (input.score >= 100) return "complete";
  return "asking";
}
