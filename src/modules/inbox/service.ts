/**
 * The seller inbox — what happened after the chat opened.
 *
 * Bizz can see that a buyer tapped "Chat to buy". It cannot see the chat, the
 * price agreed, or whether anything was sold, and it never will: reading a
 * vendor's WhatsApp is both a privacy violation and a promise this product
 * makes in writing. So conversion data has to come from the one person who was
 * there, in two taps, immediately after the conversation.
 *
 * That is the whole module:
 *
 *   enquiry → outcome ("won", "lost", "no reply") → the numbers a vendor
 *   actually acts on (response time, win rate, repeat customers)
 *
 * ### Why the outcome vocabulary is closed
 *
 * Five values plus `null`. A free-text status field would produce "sold",
 * "Sold!", "paid", "bought" and a dashboard nobody can count. `null` is
 * deliberately not one of the five: "not recorded yet" is a nudge, while
 * "no reply" is a fact the vendor asserted.
 *
 * ### Why customers are derived, not typed
 *
 * The vendor should never face a CRM form after a sale. If they name the person
 * (or paste the number) while recording the outcome, the customer row is created
 * or matched by that number; the counters are then **recomputed** from the
 * enquiries, not incremented. A recompute is idempotent, so a double-submit or a
 * corrected outcome cannot drift the numbers the vendor is shown.
 */

import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { customers, enquiries, merchants, products, stores } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/domain/ids";
import { ApiError, badRequest, notFound } from "~/lib/http";

export const OUTCOMES = ["replied", "negotiating", "won", "lost", "no_reply"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** Outcomes that mean the vendor actually answered the person. */
const ANSWERED: ReadonlySet<Outcome> = new Set(["replied", "negotiating", "won", "lost"]);

export const OUTCOME_LABELS: Record<Outcome, string> = {
  replied: "Replied",
  negotiating: "Negotiating",
  won: "Sold",
  lost: "Lost",
  no_reply: "No reply",
};

/** Short, unmistakable labels for the two-tap control in the inbox. */
export const OUTCOME_HINTS: Record<Outcome, string> = {
  replied: "I answered but nothing agreed yet",
  negotiating: "Still talking about price or delivery",
  won: "They bought",
  lost: "They went elsewhere",
  no_reply: "They never answered me",
};

export function isOutcome(value: unknown): value is Outcome {
  return typeof value === "string" && (OUTCOMES as readonly string[]).includes(value);
}

/**
 * Minutes between the enquiry landing and the vendor first answering.
 *
 * `null` when the vendor never answered: a missing response is not a fast one,
 * and averaging it in as zero would flatter the number a buyer is asked to
 * trust.
 */
export function responseMinutes(enquiry: {
  createdAt: Date;
  respondedAt: Date | null;
}): number | null {
  if (!enquiry.respondedAt) return null;
  const delta = enquiry.respondedAt.getTime() - enquiry.createdAt.getTime();
  return delta < 0 ? 0 : Math.round(delta / 60_000);
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1]! + sorted[mid]!) / 2) : sorted[mid]!;
}

/** "under an hour" / "about 3 hours" / "about 2 days" — for the storefront. */
export function humaniseResponse(minutes: number | null): string | null {
  if (minutes === null) return null;
  if (minutes <= 15) return "usually replies within minutes";
  if (minutes < 60) return "usually replies within the hour";
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `usually replies in about ${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `usually replies in about ${days} day${days === 1 ? "" : "s"}`;
}

export type OutcomeSummary = {
  total: number;
  recorded: number;
  won: number;
  lost: number;
  noReply: number;
  negotiating: number;
  replied: number;
  /** won / (won + lost + noReply), the honest denominator. */
  winRate: number | null;
  wonAmountMinor: number;
};

export function summariseOutcomes(
  rows: Array<{ outcome: Outcome | null; outcomeAmountMinor: number | null }>,
): OutcomeSummary {
  const summary: OutcomeSummary = {
    total: rows.length,
    recorded: 0,
    won: 0,
    lost: 0,
    noReply: 0,
    negotiating: 0,
    replied: 0,
    winRate: null,
    wonAmountMinor: 0,
  };
  for (const row of rows) {
    if (!row.outcome) continue;
    summary.recorded += 1;
    if (row.outcome === "won") {
      summary.won += 1;
      summary.wonAmountMinor += row.outcomeAmountMinor ?? 0;
    }
    if (row.outcome === "lost") summary.lost += 1;
    if (row.outcome === "no_reply") summary.noReply += 1;
    if (row.outcome === "negotiating") summary.negotiating += 1;
    if (row.outcome === "replied") summary.replied += 1;
  }
  const decided = summary.won + summary.lost + summary.noReply;
  summary.winRate = decided === 0 ? null : summary.won / decided;
  return summary;
}

/**
 * Should this enquiry be nudged? Only when it is old enough that the vendor has
 * plausibly finished the conversation, and only while nobody has said what
 * happened. The nudge itself is deduped per enquiry per day by the caller.
 */
export function shouldNudgeOutcome(
  enquiry: { createdAt: Date; outcome: Outcome | null },
  now: Date = new Date(),
  afterHours = 6,
): boolean {
  if (enquiry.outcome) return false;
  return now.getTime() - enquiry.createdAt.getTime() >= afterHours * 60 * 60 * 1000;
}

export type RecordOutcomeInput = {
  userId: string;
  enquiryId: string;
  outcome: Outcome;
  note?: string | null;
  amountMinor?: number | null;
  /** Optional identity the vendor attaches while recording — never required. */
  customer?: { name?: string | null; phone?: string | null; tags?: string[] } | null;
};

export type RecordedOutcome = {
  enquiryId: string;
  outcome: Outcome;
  customerId: string | null;
  respondedAt: Date | null;
};

/**
 * Record what happened on one enquiry.
 *
 * Ownership is proved by a join to `merchants.owner_user_id`, never by a store
 * id in the request. An enquiry that exists but belongs to somebody else is a
 * 404, not a 403 — the same rule the admin console uses.
 */
export async function recordEnquiryOutcome(
  db: Database,
  input: RecordOutcomeInput,
): Promise<RecordedOutcome> {
  if (!isOutcome(input.outcome)) throw badRequest("Unknown outcome.");

  const rows = await db
    .select({
      id: enquiries.id,
      storeId: enquiries.storeId,
      createdAt: enquiries.createdAt,
      respondedAt: enquiries.respondedAt,
      customerId: enquiries.customerId,
    })
    .from(enquiries)
    .innerJoin(stores, eq(enquiries.storeId, stores.id))
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(and(eq(enquiries.id, input.enquiryId), eq(merchants.ownerUserId, input.userId)))
    .limit(1);

  const enquiry = rows[0];
  if (!enquiry) throw notFound("That enquiry does not exist.");

  const now = new Date();
  // First answer is a one-way door: correcting the outcome later must not
  // rewrite how fast the vendor replied, or the response-time badge becomes
  // something a vendor can improve by editing history.
  const respondedAt =
    enquiry.respondedAt ??
    (ANSWERED.has(input.outcome) && input.outcome !== "no_reply" ? now : null);

  let customerId = enquiry.customerId;
  if (enquiry.storeId && input.customer && (input.customer.name || input.customer.phone)) {
    customerId = await upsertCustomer(db, {
      storeId: enquiry.storeId,
      name: input.customer.name ?? null,
      phone: input.customer.phone ?? null,
      tags: input.customer.tags ?? [],
      at: enquiry.createdAt,
    });
  }

  const amount =
    input.outcome === "won" && Number.isFinite(input.amountMinor ?? NaN)
      ? Math.max(0, Math.round(input.amountMinor ?? 0))
      : null;

  await db
    .update(enquiries)
    .set({
      outcome: input.outcome,
      outcomeNote: input.note?.trim().slice(0, 500) || null,
      outcomeAmountMinor: amount,
      outcomeAt: now,
      respondedAt,
      customerId,
    })
    .where(eq(enquiries.id, enquiry.id));

  if (customerId) await recountCustomer(db, customerId);

  return { enquiryId: enquiry.id, outcome: input.outcome, customerId, respondedAt };
}

/** Normalise a Nigerian number to E.164 without assuming the caller's format. */
export function toCustomerPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d+]/g, "");
  if (!digits) return null;
  if (digits.startsWith("+"))
    return digits.slice(1).replace(/\D/g, "").length >= 10 ? digits : null;
  const local = digits.replace(/^0+/, "");
  if (local.length === 10) return `+234${local}`; // 0803… → +234803…
  if (local.length >= 11 && local.startsWith("234")) return `+${local}`;
  return digits.length >= 10 ? `+${digits}` : null;
}

/**
 * Create or match a customer for a store.
 *
 * Matched on the phone number when there is one, because that is the identity a
 * WhatsApp vendor actually has. Without a number a new row is created only when
 * a name is supplied, and duplicates are tolerated: merging two people called
 * "Ada" would be worse than showing them twice.
 */
export async function upsertCustomer(
  db: Database,
  input: {
    storeId: string;
    name: string | null;
    phone: string | null;
    tags: string[];
    at?: Date;
  },
): Promise<string> {
  const phone = toCustomerPhone(input.phone);
  const name = input.name?.trim().slice(0, 120) || null;
  const tags = normaliseTags(input.tags);

  if (phone) {
    const existing = await db
      .select({ id: customers.id, tags: customers.tags, name: customers.name })
      .from(customers)
      .where(and(eq(customers.storeId, input.storeId), eq(customers.phoneE164, phone)))
      .limit(1);

    if (existing[0]) {
      // Union the labels rather than replacing them: recording an outcome must
      // never silently drop a "VIP" tag the vendor applied last month.
      await db
        .update(customers)
        .set({
          name: existing[0].name ?? name,
          tags: mergeTags(existing[0].tags, tags),
          updatedAt: new Date(),
        })
        .where(eq(customers.id, existing[0].id));
      return existing[0].id;
    }
  }

  const id = uuidv7();
  await db.insert(customers).values({
    id,
    storeId: input.storeId,
    name,
    phoneE164: phone ?? null,
    tags: tags.length > 0 ? tags.join(",") : null,
    enquiriesCount: 0,
    wonCount: 0,
    lastEnquiryAt: input.at ?? null,
  });
  return id;
}

export function normaliseTags(tags: readonly string[] | null | undefined): string[] {
  if (!tags) return [];
  const seen = new Set<string>();
  for (const tag of tags) {
    const clean = tag.trim().toLowerCase().slice(0, 24);
    // Commas are the storage separator, so they cannot be part of a tag.
    if (clean && !clean.includes(",")) seen.add(clean);
  }
  return [...seen].slice(0, 12);
}

export function mergeTags(existing: string | null, incoming: string[]): string | null {
  const merged = normaliseTags([...(existing ?? "").split(","), ...incoming]);
  return merged.length > 0 ? merged.join(",") : null;
}

/**
 * Rewrite the customer's counters from the enquiries themselves.
 *
 * One query, not three increments: the enquiry log is the ledger, and a
 * customer row that disagrees with it is a bug that compounds.
 */
async function recountCustomer(db: Database, customerId: string): Promise<void> {
  await db.run(sql`
    UPDATE customers SET
      enquiries_count = (SELECT count(*) FROM enquiries WHERE customer_id = ${customerId}),
      won_count = (SELECT count(*) FROM enquiries WHERE customer_id = ${customerId} AND outcome = 'won'),
      last_enquiry_at = (SELECT max(created_at) FROM enquiries WHERE customer_id = ${customerId}),
      updated_at = ${Date.now()}
    WHERE id = ${customerId}
  `);
}

export type CustomerRow = {
  id: string;
  name: string | null;
  phoneE164: string | null;
  tags: string[];
  note: string | null;
  enquiriesCount: number;
  wonCount: number;
  lastEnquiryAt: Date | null;
};

export async function listCustomers(
  db: Database,
  userId: string,
  opts: { limit?: number; storeId?: string } = {},
): Promise<CustomerRow[]> {
  const owned = await db
    .select({ id: stores.id })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(merchants.ownerUserId, userId));
  const storeIds = owned.map((row) => row.id).filter((id) => !opts.storeId || id === opts.storeId);
  if (storeIds.length === 0) return [];

  const rows = await db
    .select()
    .from(customers)
    .where(inArray(customers.storeId, storeIds))
    .orderBy(desc(customers.lastEnquiryAt))
    .limit(Math.min(opts.limit ?? 100, 300));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    phoneE164: row.phoneE164,
    tags: (row.tags ?? "").split(",").filter(Boolean),
    note: row.note,
    enquiriesCount: row.enquiriesCount,
    wonCount: row.wonCount,
    lastEnquiryAt: row.lastEnquiryAt,
  }));
}

export async function setCustomerTags(
  db: Database,
  userId: string,
  customerId: string,
  tags: string[],
): Promise<CustomerRow> {
  const rows = await db
    .select({ customer: customers })
    .from(customers)
    .innerJoin(stores, eq(customers.storeId, stores.id))
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(and(eq(customers.id, customerId), eq(merchants.ownerUserId, userId)))
    .limit(1);
  const customer = rows[0]?.customer;
  if (!customer) throw notFound("That customer does not exist.");

  const normalised = normaliseTags(tags);
  await db
    .update(customers)
    .set({ tags: normalised.join(",") || null, updatedAt: new Date() })
    .where(eq(customers.id, customerId));

  return {
    id: customer.id,
    name: customer.name,
    phoneE164: customer.phoneE164,
    tags: normalised,
    note: customer.note,
    enquiriesCount: customer.enquiriesCount,
    wonCount: customer.wonCount,
    lastEnquiryAt: customer.lastEnquiryAt,
  };
}

export type InboxStats = {
  /** Median first-reply time over the window, in minutes. Null under 5 samples. */
  medianResponseMinutes: number | null;
  /** How many enquiries the window contains, and how many were answered. */
  enquiries: number;
  answered: number;
  summary: OutcomeSummary;
};

/**
 * The numbers the inbox header shows.
 *
 * A median needs at least five samples to mean anything; below that the UI says
 * "not enough data yet" rather than publishing a flattering 2-minute average
 * from one enthusiastic afternoon.
 */
export async function inboxStats(
  db: Database,
  userId: string,
  opts: { days?: number } = {},
): Promise<InboxStats> {
  const days = opts.days ?? 30;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({
      createdAt: enquiries.createdAt,
      respondedAt: enquiries.respondedAt,
      outcome: enquiries.outcome,
      outcomeAmountMinor: enquiries.outcomeAmountMinor,
    })
    .from(enquiries)
    .innerJoin(stores, eq(enquiries.storeId, stores.id))
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(and(eq(merchants.ownerUserId, userId), gte(enquiries.createdAt, since)));

  const times = rows
    .map((row) => responseMinutes(row))
    .filter((minutes): minutes is number => minutes !== null);

  return {
    medianResponseMinutes: times.length >= 5 ? median(times) : null,
    enquiries: rows.length,
    answered: times.length,
    summary: summariseOutcomes(rows),
  };
}

/**
 * Enquiries that are old enough to be over and still have no recorded outcome.
 *
 * Capped at 20 because this is a to-do list, not a backlog: a vendor who has
 * ignored the dashboard for a month should see the most recent loose ends, not
 * a number that makes them close the page.
 */
export async function dueFollowUps(
  db: Database,
  userId: string,
  opts: { afterHours?: number; limit?: number } = {},
): Promise<
  Array<{
    id: string;
    productName: string | null;
    createdAt: Date;
    customerId: string | null;
  }>
> {
  const cutoff = new Date(Date.now() - (opts.afterHours ?? 6) * 60 * 60 * 1000);
  const rows = await db
    .select({
      id: enquiries.id,
      productName: products.name,
      createdAt: enquiries.createdAt,
      customerId: enquiries.customerId,
    })
    .from(enquiries)
    .innerJoin(stores, eq(enquiries.storeId, stores.id))
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .leftJoin(products, eq(enquiries.productId, products.id))
    .where(
      and(
        eq(merchants.ownerUserId, userId),
        isNull(enquiries.outcome),
        sql`${enquiries.createdAt} <= ${cutoff.getTime()}`,
      ),
    )
    .orderBy(desc(enquiries.createdAt))
    .limit(Math.min(opts.limit ?? 20, 50));

  return rows;
}

/**
 * How this vendor compares with everybody else, for the benchmark card.
 *
 * Aggregate only, and only across stores that are actually active: a median
 * pulled down by abandoned shops would tell a working vendor they are doing
 * better than they are.
 */
export async function platformBenchmark(
  db: Database,
  opts: { days?: number } = {},
): Promise<{
  stores: number;
  medianEnquiriesPerStore: number | null;
  medianWinRate: number | null;
}> {
  const days = opts.days ?? 30;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({
      storeId: enquiries.storeId,
      outcome: enquiries.outcome,
    })
    .from(enquiries)
    .where(gte(enquiries.createdAt, since));

  const byStore = new Map<string, { total: number; won: number; lost: number; noReply: number }>();
  for (const row of rows) {
    // A deleted store leaves its enquiries behind; they are nobody's benchmark.
    if (!row.storeId) continue;
    const entry = byStore.get(row.storeId) ?? { total: 0, won: 0, lost: 0, noReply: 0 };
    entry.total += 1;
    if (row.outcome === "won") entry.won += 1;
    if (row.outcome === "lost") entry.lost += 1;
    if (row.outcome === "no_reply") entry.noReply += 1;
    byStore.set(row.storeId, entry);
  }

  const counts = [...byStore.values()].map((entry) => entry.total);
  const rates = [...byStore.values()]
    .filter((entry) => entry.won + entry.lost + entry.noReply > 0)
    .map((entry) => entry.won / (entry.won + entry.lost + entry.noReply));

  return {
    stores: byStore.size,
    medianEnquiriesPerStore: median(counts),
    medianWinRate:
      rates.length === 0 ? null : median(rates.map((rate) => Math.round(rate * 100)))! / 100,
  };
}

export function assertOutcome(value: unknown): Outcome {
  if (!isOutcome(value)) throw new ApiError(400, "VALIDATION_ERROR", "Unknown outcome.");
  return value;
}

/**
 * How this store's last 30 days compare with the platform's active stores.
 *
 * Returned as ratios rather than prose so the card can decide how to phrase a
 * small difference ("about average") versus a large one, and so the same
 * numbers can be tested without rendering.
 */
export function diffSummary(
  mine: InboxStats,
  everyone: {
    stores: number;
    medianEnquiriesPerStore: number | null;
    medianWinRate: number | null;
  },
): {
  enquiries: number;
  peerMedianEnquiries: number | null;
  enquiryRatio: number | null;
  winRate: number | null;
  peerMedianWinRate: number | null;
  peers: number;
} {
  const peerMedian = everyone.medianEnquiriesPerStore;
  return {
    enquiries: mine.enquiries,
    peerMedianEnquiries: peerMedian,
    enquiryRatio: peerMedian && peerMedian > 0 ? mine.enquiries / peerMedian : null,
    winRate: mine.summary.winRate,
    peerMedianWinRate: everyone.medianWinRate,
    peers: everyone.stores,
  };
}
