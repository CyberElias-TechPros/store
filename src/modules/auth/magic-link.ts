import { and, eq, gt, isNull } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { magicLinks, users } from "~/lib/db/schema";
import { randomToken, sha256Hex } from "~/lib/crypto";
import { BRAND_NAME } from "~/lib/brand";
import { uuidv7 } from "~/lib/domain/ids";
import type { EmailSender } from "./mailer";

const MAGIC_LINK_TTL_MS = 30 * 60 * 1000; // 30 minutes

export type MagicLinkResult = { ok: true; devLink?: string } | { ok: false; reason: "SEND_FAILED" };

/** Where the emailed link lands: the web's `/auth/verify` or the app's `/verify/app`. */
export const WEB_VERIFY_PATH = "/auth/verify";
export const APP_VERIFY_PATH = "/verify/app";

/** Create a single-use magic link and email it. */
export async function requestMagicLink(
  db: Database,
  email: string,
  origin: string,
  mailer: EmailSender,
  opts: { exposeDevLink?: boolean; verifyPath?: string } = {},
): Promise<MagicLinkResult> {
  const normalized = email.trim().toLowerCase();
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + MAGIC_LINK_TTL_MS);

  await db.insert(magicLinks).values({
    id: uuidv7(),
    email: normalized,
    tokenHash,
    expiresAt,
  });

  // The app's landing page (`/verify/app`) is an App Link the Android app
  // claims, so on a phone with Bizz installed the tap opens the app; without
  // it, the page offers the web flow over the same one-time token.
  const link = `${origin}${opts.verifyPath ?? WEB_VERIFY_PATH}?token=${token}`;
  const sent = await mailer.send({
    to: normalized,
    // The brand in the subject is not decoration. On Android — where most of
    // these are opened — the subject is one of the two lines in the heads-up
    // notification, and an unbranded "Your sign-in link" arriving from an
    // unfamiliar sender is indistinguishable from a phishing attempt. Naming the
    // site in the subject is what makes it recognisable at a glance.
    subject: `Your ${BRAND_NAME} sign-in link`,
    text: [
      `Sign in to ${BRAND_NAME}:`,
      "",
      link,
      "",
      "This link expires in 30 minutes and can only be used once.",
      "If you didn't request it, you can ignore this email — nothing has changed.",
    ].join("\n"),
  });

  if (!sent) return { ok: false, reason: "SEND_FAILED" };
  return { ok: true, ...(opts.exposeDevLink ? { devLink: link } : {}) };
}

export type ConsumeResult =
  { ok: true; email: string } | { ok: false; reason: "INVALID" | "EXPIRED" | "USED" };

/** Validate and consume a magic link token (single use). */
export async function consumeMagicLink(db: Database, token: string): Promise<ConsumeResult> {
  const tokenHash = await sha256Hex(token);
  const rows = await db
    .select()
    .from(magicLinks)
    .where(eq(magicLinks.tokenHash, tokenHash))
    .limit(1);
  const row = rows[0];
  if (!row) return { ok: false, reason: "INVALID" };

  const verdict = evaluateMagicLink({
    expiresAt: row.expiresAt,
    consumedAt: row.consumedAt,
    now: new Date(),
  });
  if (!verdict.ok) return verdict;

  // The app and the browser can both try the same token. Only the first
  // conditional write can win, even when both reads saw an unused row.
  const now = new Date();
  const consumed = await db
    .update(magicLinks)
    .set({ consumedAt: now })
    .where(
      and(eq(magicLinks.id, row.id), isNull(magicLinks.consumedAt), gt(magicLinks.expiresAt, now)),
    )
    .returning({ email: magicLinks.email });
  if (consumed[0]) return { ok: true, email: consumed[0].email };
  return { ok: false, reason: row.expiresAt <= now ? "EXPIRED" : "USED" };
}

/** Pure state machine for magic link validity (unit-tested). */
export function evaluateMagicLink(row: {
  expiresAt: Date;
  consumedAt: Date | null;
  now: Date;
}): { ok: true } | { ok: false; reason: "EXPIRED" | "USED" } {
  if (row.consumedAt !== null) return { ok: false, reason: "USED" };
  if (row.expiresAt.getTime() <= row.now.getTime()) return { ok: false, reason: "EXPIRED" };
  return { ok: true };
}

/** Find or create a user by email. Returns null if the account is suspended. */
export async function upsertUserByEmail(
  db: Database,
  email: string,
  opts: { bootstrapAdminEmail?: string | null } = {},
): Promise<{ id: string; email: string; role: "vendor" | "admin" } | null> {
  const normalized = email.trim().toLowerCase();
  const isBootstrapAdmin = opts.bootstrapAdminEmail === normalized;
  const existing = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
  if (existing[0]) {
    if (existing[0].status !== "active") return null;
    if (isBootstrapAdmin && existing[0].role !== "admin") {
      await db.update(users).set({ role: "admin" }).where(eq(users.id, existing[0].id));
      return { id: existing[0].id, email: existing[0].email, role: "admin" };
    }
    return { id: existing[0].id, email: existing[0].email, role: existing[0].role };
  }
  const id = uuidv7();
  await db
    .insert(users)
    .values({ id, email: normalized, role: isBootstrapAdmin ? "admin" : "vendor" });
  return { id, email: normalized, role: isBootstrapAdmin ? "admin" : "vendor" };
}
