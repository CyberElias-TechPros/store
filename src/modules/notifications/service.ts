/**
 * The notification spine.
 *
 * Everything in the expansion blueprint that has to *reach* somebody goes
 * through `notify()`: a new enquiry, a restock, a request-board match, a booking
 * request, a verification decision. One function, three channels, one durable
 * record.
 *
 * ### Why in-app is the source of truth
 *
 * Push is best-effort and email is a provider's problem; neither is a record.
 * The row in `notifications` is. A vendor who misses the email still sees the
 * badge when they open the dashboard, and a buyer who misses the email still
 * sees the alert on the site. That ordering is deliberate: it means a mail
 * outage degrades the product instead of breaking it.
 *
 * ### Channels, and the SMS decision
 *
 * In-app always. Email when `users.notify_email` is on (default on) and the
 * caller did not suppress it. Push when `users.notify_push` is on and the device
 * has a token. **No SMS**: at Nigerian bulk rates an SMS costs real money per
 * message, breaks on "Do Not Disturb" and cannot carry a link properly — and a
 * persistent notification plus an email reaches the same person for the price of
 * one database row.
 *
 * ### Idempotence
 *
 * `dedupeKey` is required in practice for anything event-shaped ("enquiry:abc",
 * "restock:prod:2026-12-10"). The unique index refuses a second row for the same
 * event, so a retried webhook or a double-submitted form cannot produce a
 * duplicate alert — and the second caller learns it lost the race from
 * `created: false` rather than by sending a duplicate email.
 */

import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { merchants, notifications, stores, users } from "~/lib/db/schema";
import { BRAND_DOMAIN, BRAND_NAME } from "~/lib/brand";
import { uuidv7 } from "~/lib/domain/ids";
import { createEmailSender, type EmailMessage } from "~/modules/auth/mailer";
import { sendUserPush } from "~/modules/enquiries/fcm";

export type NotificationKind =
  | "enquiry"
  | "outcome_due"
  | "review"
  | "report"
  | "boost_ending"
  | "restock"
  | "request_match"
  | "booking"
  | "verification"
  | "receipt"
  /** Something new matched a search the buyer saved (migration 0029). */
  | "saved_search_match"
  | "system";

export const NOTIFICATION_KINDS: readonly NotificationKind[] = [
  "enquiry",
  "outcome_due",
  "review",
  "report",
  "boost_ending",
  "restock",
  "request_match",
  "booking",
  "verification",
  "receipt",
  "saved_search_match",
  "system",
] as const;

export type NotifyInput = {
  userId: string;
  kind: NotificationKind;
  title: string;
  body?: string | null;
  /** Relative link, e.g. `/dashboard/requests`. Absolute links are rejected. */
  href?: string | null;
  dedupeKey?: string | null;
  /** Suppress the email even when the user has email on (in-app still records). */
  email?: false;
  push?: false;
  /**
   * Absolute origin for the link inside the email. Callers on a request path
   * pass their own so a preview deployment does not mail production links.
   */
  origin?: string;
};

export type NotifyResult = { id: string; created: boolean };

/** Only relative hrefs: an absolute link in an email row is a phishing vector. */
export function safeHref(href: string | null | undefined): string | null {
  if (!href) return null;
  if (!href.startsWith("/") || href.startsWith("//")) return null;
  return href;
}

/**
 * The plain-text body of a notification email.
 *
 * Plain text on purpose: it renders everywhere, it cannot carry a tracking
 * pixel, and the repo has no templating layer worth adding for four sentences.
 * Every message ends with the same two lines, so the opt-out is never buried.
 */
export function notificationEmail(input: {
  title: string;
  body?: string | null;
  href?: string | null;
  origin?: string;
  to: string;
}): EmailMessage {
  const origin = (input.origin ?? `https://${BRAND_DOMAIN}`).replace(/\/+$/, "");
  const link = input.href ? `${origin}${input.href}` : `${origin}/dashboard`;
  const lines = [
    input.title,
    "",
    input.body ?? "",
    "",
    `Open it on ${BRAND_NAME}: ${link}`,
    "",
    `You are getting this because you have a ${BRAND_NAME} account.`,
    `Change what you hear about: ${origin}/dashboard/notifications`,
    `Sign-in address: ${input.to}`,
  ];
  return {
    to: input.to,
    subject: `${BRAND_NAME}: ${input.title}`,
    text: lines.filter((line, i) => !(i === 2 && line === "")).join("\n"),
  };
}

/**
 * Insert the record, then fan out to the channels that are switched on.
 *
 * Never throws. A failed email or a rejected push is logged and swallowed: the
 * caller is usually inside a redirect or a form post that has to complete, and
 * notification delivery is not a reason to fail it. The row is already written,
 * so the user still finds out when they next open the site.
 */
export async function notify(
  db: Database,
  env: CloudflareEnvironment | unknown,
  input: NotifyInput,
): Promise<NotifyResult> {
  const id = uuidv7();
  const href = safeHref(input.href);

  let created: boolean;
  try {
    const inserted = await db
      .insert(notifications)
      .values({
        id,
        userId: input.userId,
        kind: input.kind,
        title: input.title.slice(0, 200),
        body: input.body?.slice(0, 2000) ?? null,
        href,
        dedupeKey: input.dedupeKey?.slice(0, 200) ?? null,
      })
      // No conflict target: a partial unique index cannot be named portably
      // here, and `ON CONFLICT DO NOTHING` covers every constraint on the row —
      // including a retried dedupe key.
      .onConflictDoNothing()
      .returning({ id: notifications.id });
    created = inserted.length > 0;
  } catch (err) {
    console.error("notify: insert failed", err);
    return { id, created: false };
  }

  // A duplicate event is a no-op: the first delivery already happened, and
  // repeating it is exactly the spam this design exists to avoid.
  if (!created) return { id, created: false };

  const prefs = await readPrefs(db, input.userId);
  if (!prefs) return { id, created: true };

  if (prefs.email && input.email !== false) {
    const sent = await sendNotificationEmail(db, env, input);
    if (sent) {
      await db
        .update(notifications)
        .set({ emailedAt: new Date() })
        .where(eq(notifications.id, id))
        .catch(() => undefined);
    }
  }

  if (prefs.push && input.push !== false) {
    await sendUserPush(db, env, input.userId, {
      title: input.title,
      body: input.body ?? undefined,
      // FCM data values must be strings; the app uses `href` to deep link.
      data: href ? { href } : undefined,
    });
  }

  return { id, created: true };
}

async function readPrefs(
  db: Database,
  userId: string,
): Promise<{ email: boolean; push: boolean; address: string } | null> {
  const rows = await db
    .select({
      email: users.notifyEmail,
      push: users.notifyPush,
      address: users.email,
      status: users.status,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  // A suspended account does not get mail. The record stays for the console.
  if (row.status !== "active") return null;
  // A deleted account's address is `deleted-…@deleted.invalid`; never mail it.
  if (row.address.endsWith("@deleted.invalid")) return null;
  return { email: row.email, push: row.push, address: row.address };
}

async function sendNotificationEmail(
  db: Database,
  env: CloudflareEnvironment | unknown,
  input: NotifyInput,
): Promise<boolean> {
  const rows = await db
    .select({ address: users.email })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1);
  const address = rows[0]?.address;
  if (!address) return false;

  try {
    const message = notificationEmail({
      title: input.title,
      body: input.body,
      href: input.href,
      origin: input.origin,
      to: address,
    });
    return await createEmailSender(env as Parameters<typeof createEmailSender>[0]).send(message);
  } catch (err) {
    console.error("notify: email failed", err);
    return false;
  }
}

/** Every user id that owns a store. Used when the caller has a store, not a user. */
export async function ownerIdsForStore(db: Database, storeId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: merchants.ownerUserId })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(stores.id, storeId));
  return rows.map((row) => row.userId);
}

/** The common case: something happened at a store, tell whoever owns it. */
export async function notifyStoreOwner(
  db: Database,
  env: CloudflareEnvironment | unknown,
  storeId: string,
  input: Omit<NotifyInput, "userId">,
): Promise<NotifyResult[]> {
  const owners = await ownerIdsForStore(db, storeId);
  return Promise.all(owners.map((userId) => notify(db, env, { ...input, userId })));
}

export type NotificationRow = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: Date | null;
  createdAt: Date;
};

export async function listNotifications(
  db: Database,
  userId: string,
  opts: { limit?: number; unreadOnly?: boolean } = {},
): Promise<NotificationRow[]> {
  const limit = Math.min(Math.max(opts.limit ?? 30, 1), 100);
  const where = opts.unreadOnly
    ? and(eq(notifications.userId, userId), isNull(notifications.readAt))
    : eq(notifications.userId, userId);
  return db
    .select({
      id: notifications.id,
      kind: notifications.kind,
      title: notifications.title,
      body: notifications.body,
      href: notifications.href,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(where)
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
}

export async function unreadNotificationCount(db: Database, userId: string): Promise<number> {
  const [row] = await db
    .select({ value: sql<number>`count(*)` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return Number(row?.value ?? 0);
}

/**
 * Mark one read. Scoped by `user_id` in the WHERE clause rather than checked
 * afterwards, so an id from another account is a no-op instead of a 403 that
 * confirms the id exists.
 */
export async function markNotificationRead(
  db: Database,
  userId: string,
  id: string,
): Promise<boolean> {
  const rows = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(eq(notifications.id, id), eq(notifications.userId, userId), isNull(notifications.readAt)),
    )
    .returning({ id: notifications.id });
  return rows.length > 0;
}

export async function markAllNotificationsRead(db: Database, userId: string): Promise<number> {
  const rows = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))
    .returning({ id: notifications.id });
  return rows.length;
}

export async function getNotificationPrefs(
  db: Database,
  userId: string,
): Promise<{ email: boolean; push: boolean }> {
  const rows = await db
    .select({ email: users.notifyEmail, push: users.notifyPush })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return { email: rows[0]?.email ?? true, push: rows[0]?.push ?? true };
}

export async function setNotificationPrefs(
  db: Database,
  userId: string,
  prefs: { email?: boolean; push?: boolean },
): Promise<void> {
  const patch: { notifyEmail?: boolean; notifyPush?: boolean } = {};
  if (typeof prefs.email === "boolean") patch.notifyEmail = prefs.email;
  if (typeof prefs.push === "boolean") patch.notifyPush = prefs.push;
  if (Object.keys(patch).length === 0) return;
  await db.update(users).set(patch).where(eq(users.id, userId));
}

/**
 * Email somebody who is not a Bizz user.
 *
 * The request board and the booking flow both answer people who have no account
 * — that is the point of them. They cannot go through `notify()`, which is
 * user-scoped and writes a durable row, so they get this: a plain send with the
 * same provider rotation and the same never-throw contract.
 *
 * There is no unsubscribe link here because there is no subscription: the
 * message is a direct reply to something the person just did, and it is sent
 * once.
 */
export async function sendDirectEmail(
  env: CloudflareEnvironment | unknown,
  message: { to: string; subject: string; text: string },
): Promise<boolean> {
  try {
    return await createEmailSender(env as Parameters<typeof createEmailSender>[0]).send({
      to: message.to,
      subject: `${BRAND_NAME}: ${message.subject}`,
      text: `${message.text}\n\n— ${BRAND_NAME}\n${`https://${BRAND_DOMAIN}`}`,
    });
  } catch (err) {
    console.error("sendDirectEmail failed", err);
    return false;
  }
}
