/**
 * The request board — the demand side of the catalogue.
 *
 * A catalogue answers "what do these shops have?". Most Nigerian shopping starts
 * with the other question: "who has a size 42 white sneaker in Surulere this
 * weekend?" Today that question is posted in a WhatsApp group and buried within
 * the hour. This module gives it a page, a link, and an expiry.
 *
 * Three deliberate choices:
 *
 *   1. **No account to ask.** The requester leaves an email; that is the
 *      minimum needed to deliver a vendor's answer. Bizz already fought this
 *      battle once (reviewers can post without signing in) and the friction is
 *      what kills a demand-side feature.
 *   2. **No public contact details.** The email and the token are never listed.
 *      Vendors answer *inside* Bizz, which is what keeps the responses on the
 *      record and the requester's inbox out of a scraped page.
 *   3. **Requests expire.** An answer to a two-week-old request is noise. Default
 *      is 14 days, and the listing surfaces filter on `open` plus a live expiry.
 */

import { and, desc, eq, gte, isNull, or, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { categories, cities, merchants, requestResponses, requests, stores } from "~/lib/db/schema";
import { badRequest, notFound } from "~/lib/http";
import { uuidv7 } from "~/lib/domain/ids";
import { randomToken } from "~/lib/crypto";
import { BRAND_NAME, BRAND_DOMAIN } from "~/lib/brand";
import { formatMoney } from "~/lib/domain/money";
import { notifyStoreOwner, sendDirectEmail, notify } from "~/modules/notifications/service";

export const REQUEST_KINDS = ["goods", "vehicle", "property", "service", "job"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

const DEFAULT_EXPIRY_DAYS = 14;

/** Practical email check: one @, a dot in the domain, no whitespace. */
export function isPlausibleEmail(raw: string): boolean {
  const value = raw.trim();
  if (value.length < 6 || value.length > 254) return false;
  if (/\s/.test(value)) return false;
  const [local, domain] = value.split("@");
  if (!local || !domain) return false;
  return domain!.includes(".") && !domain!.startsWith(".") && !domain!.endsWith(".");
}

export type CreateRequestInput = {
  title: string;
  description?: string | null;
  kind?: string | null;
  categoryId?: string | null;
  cityId?: number | null;
  budgetMinor?: number | null;
  currency?: string | null;
  buyerName?: string | null;
  contactEmail: string;
  expiryDays?: number;
};

export type CreatedRequest = {
  id: string;
  token: string;
  url: string;
  expiresAt: Date;
};

export async function createRequest(
  db: Database,
  input: CreateRequestInput,
  opts: { origin: string },
): Promise<CreatedRequest> {
  const title = input.title.trim().slice(0, 140);
  if (title.length < 8)
    throw badRequest("Say a little more about what you need (at least 8 characters).");
  if (!isPlausibleEmail(input.contactEmail))
    throw badRequest("That email address does not look right.");

  const kind = (REQUEST_KINDS as readonly string[]).includes(input.kind ?? "")
    ? (input.kind as RequestKind)
    : "goods";

  const days = Math.min(Math.max(input.expiryDays ?? DEFAULT_EXPIRY_DAYS, 1), 60);
  const now = Date.now();
  const expiresAt = new Date(now + days * 86_400_000);
  const token = randomToken();
  const id = uuidv7();

  await db.insert(requests).values({
    id,
    publicToken: token,
    title,
    description: input.description?.trim().slice(0, 2000) || null,
    kind,
    categoryId: input.categoryId ?? null,
    cityId: input.cityId ?? null,
    budgetMinor:
      Number.isFinite(input.budgetMinor ?? NaN) && (input.budgetMinor ?? 0) > 0
        ? Math.round(input.budgetMinor!)
        : null,
    currency: input.currency?.trim().slice(0, 3).toUpperCase() || "NGN",
    buyerName: input.buyerName?.trim().slice(0, 120) || null,
    contactEmail: input.contactEmail.trim().toLowerCase(),
    status: "open",
    expiresAt,
  });

  return { id, token, url: `${opts.origin}/requests/${token}`, expiresAt };
}

export type OpenRequest = {
  id: string;
  token: string;
  title: string;
  description: string | null;
  kind: string;
  cityName: string | null;
  categoryName: string | null;
  budgetMinor: number | null;
  currency: string;
  responsesCount: number;
  createdAt: Date;
  expiresAt: Date | null;
};

/** Requests a buyer could still act on: open, and not past their expiry. */
export async function listOpenRequests(
  db: Database,
  opts: { limit?: number; cityId?: number; categoryId?: string; kind?: string } = {},
): Promise<OpenRequest[]> {
  const now = new Date();
  const filters = [
    eq(requests.status, "open"),
    or(isNull(requests.expiresAt), gte(requests.expiresAt, now))!,
  ];
  if (opts.cityId) filters.push(eq(requests.cityId, opts.cityId));
  if (opts.categoryId) filters.push(eq(requests.categoryId, opts.categoryId));
  if (opts.kind) filters.push(eq(requests.kind, opts.kind as RequestKind));

  const rows = await db
    .select({
      id: requests.id,
      token: requests.publicToken,
      title: requests.title,
      description: requests.description,
      kind: requests.kind,
      budgetMinor: requests.budgetMinor,
      currency: requests.currency,
      responsesCount: requests.responsesCount,
      createdAt: requests.createdAt,
      expiresAt: requests.expiresAt,
      cityName: cities.name,
      categoryName: categories.name,
    })
    .from(requests)
    .leftJoin(cities, eq(requests.cityId, cities.id))
    .leftJoin(categories, eq(requests.categoryId, categories.id))
    .where(and(...filters))
    .orderBy(desc(requests.createdAt))
    .limit(Math.min(opts.limit ?? 40, 100));

  return rows;
}

export type RequestResponseRow = {
  id: string;
  storeSlug: string;
  storeTitle: string;
  storeVerified: boolean;
  storeCity: string | null;
  message: string;
  priceMinor: number | null;
  status: "sent" | "accepted" | "declined";
  createdAt: Date;
};

export type RequestDetail = OpenRequest & {
  buyerName: string | null;
  /** Only present for the requester's own view; stripped for the public one. */
  contactEmail?: string;
  responses: RequestResponseRow[];
};

export async function getRequestByToken(
  db: Database,
  token: string,
  opts: { includeContact?: boolean } = {},
): Promise<RequestDetail | null> {
  if (!token || token.length < 10) return null;
  const rows = await db
    .select({
      request: requests,
      cityName: cities.name,
      categoryName: categories.name,
    })
    .from(requests)
    .leftJoin(cities, eq(requests.cityId, cities.id))
    .leftJoin(categories, eq(requests.categoryId, categories.id))
    .where(eq(requests.publicToken, token))
    .limit(1);
  const row = rows[0];
  if (!row) return null;

  const responses = await db
    .select({
      id: requestResponses.id,
      message: requestResponses.message,
      priceMinor: requestResponses.priceMinor,
      status: requestResponses.status,
      createdAt: requestResponses.createdAt,
      storeSlug: stores.slug,
      storeTitle: stores.title,
      storeVerified: stores.verified,
      storeCity: stores.city,
    })
    .from(requestResponses)
    .innerJoin(stores, eq(requestResponses.storeId, stores.id))
    .where(and(eq(requestResponses.requestId, row.request.id), eq(stores.status, "published")))
    .orderBy(desc(requestResponses.createdAt))
    .limit(50);

  return {
    id: row.request.id,
    token: row.request.publicToken,
    title: row.request.title,
    description: row.request.description,
    kind: row.request.kind,
    cityName: row.cityName,
    categoryName: row.categoryName,
    budgetMinor: row.request.budgetMinor,
    currency: row.request.currency,
    responsesCount: row.request.responsesCount,
    createdAt: row.request.createdAt,
    expiresAt: row.request.expiresAt,
    buyerName: row.request.buyerName,
    ...(opts.includeContact ? { contactEmail: row.request.contactEmail } : {}),
    responses,
  };
}

export type RespondInput = {
  userId: string;
  token: string;
  message: string;
  priceMinor?: number | null;
};

/**
 * A vendor answers a request.
 *
 * One answer per store per request (a unique index enforces it), because five
 * messages from one shop is how a board becomes unusable. Re-answering updates
 * the existing message rather than failing, which is what a vendor correcting a
 * typo expects.
 */
export async function respondToRequest(
  db: Database,
  input: RespondInput,
  opts: { env: unknown; origin: string },
): Promise<{ responseId: string }> {
  const message = input.message.trim().slice(0, 1200);
  if (message.length < 10) throw badRequest("Write a real answer — at least 10 characters.");

  // Resolve the vendor's shop first, then the request: two small indexed
  // lookups beat one clever join, and "which shop is answering" stays obvious.
  const shopRows = await db
    .select({ storeId: stores.id, storeSlug: stores.slug, storeTitle: stores.title })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(and(eq(merchants.ownerUserId, input.userId), eq(stores.status, "published")))
    .orderBy(stores.createdAt)
    .limit(1);
  const shop = shopRows[0];
  if (!shop) throw notFound("Open a shop before answering a request.");

  const requestRows = await db
    .select()
    .from(requests)
    .where(eq(requests.publicToken, input.token))
    .limit(1);
  const request = requestRows[0];
  if (!request) throw notFound("That request does not exist.");
  if (request.status !== "open") throw badRequest("This request is closed.");
  if (request.expiresAt && request.expiresAt.getTime() < Date.now()) {
    throw badRequest("This request has expired.");
  }
  const row = {
    request,
    storeId: shop.storeId,
    storeSlug: shop.storeSlug,
    storeTitle: shop.storeTitle,
  };

  const existing = await db
    .select({ id: requestResponses.id })
    .from(requestResponses)
    .where(
      and(
        eq(requestResponses.requestId, row.request.id),
        eq(requestResponses.storeId, row.storeId),
      ),
    )
    .limit(1);

  const price =
    Number.isFinite(input.priceMinor ?? NaN) && (input.priceMinor ?? 0) > 0
      ? Math.round(input.priceMinor!)
      : null;

  let responseId: string;
  if (existing[0]) {
    responseId = existing[0].id;
    await db
      .update(requestResponses)
      .set({ message, priceMinor: price })
      .where(eq(requestResponses.id, responseId));
  } else {
    responseId = uuidv7();
    await db.insert(requestResponses).values({
      id: responseId,
      requestId: row.request.id,
      storeId: row.storeId,
      message,
      priceMinor: price,
      status: "sent",
    });
    await db
      .update(requests)
      .set({ responsesCount: sql`${requests.responsesCount} + 1` })
      .where(eq(requests.id, row.request.id));
  }

  // Tell the requester, once, by email. Repeat edits do not re-send: the answer
  // is on their link and a second mail about the same shop is noise.
  if (!existing[0]) {
    const storeUrl = `${opts.origin}/store/${row.storeSlug}`;
    const viewUrl = `${opts.origin}/requests/${row.request.publicToken}`;
    await sendDirectEmail(opts.env, {
      to: row.request.contactEmail,
      subject: `${row.storeTitle} answered your request`,
      text: [
        `You asked: "${row.request.title}"`,
        "",
        `${row.storeTitle} replied:`,
        message,
        price ? `\nPrice: ${formatMoney(price, row.request.currency)}` : "",
        "",
        `See the shop: ${storeUrl}`,
        `See every reply: ${viewUrl}`,
        "",
        `Reply to them on ${BRAND_NAME} — the shop's WhatsApp is on their page.`,
        `Never pay before you are satisfied: ${opts.origin}/buyer-safety`,
      ]
        .filter(Boolean)
        .join("\n"),
    });
  }

  return { responseId };
}

/**
 * Open requests this vendor could plausibly answer: same metro, or no metro
 * stated at all. Used for the "buyers looking for…" card in the dashboard and
 * for the notification a vendor gets when a matching request is posted.
 */
export async function listRequestsForVendor(
  db: Database,
  userId: string,
  opts: { limit?: number } = {},
): Promise<OpenRequest[]> {
  const owned = await db
    .select({ cityId: stores.cityId })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(merchants.ownerUserId, userId));
  if (owned.length === 0) return [];

  const cityIds = [
    ...new Set(owned.map((row) => row.cityId).filter((id): id is number => id !== null)),
  ];
  const now = new Date();
  const rows = await db
    .select({
      id: requests.id,
      token: requests.publicToken,
      title: requests.title,
      description: requests.description,
      kind: requests.kind,
      budgetMinor: requests.budgetMinor,
      currency: requests.currency,
      responsesCount: requests.responsesCount,
      createdAt: requests.createdAt,
      expiresAt: requests.expiresAt,
      cityName: cities.name,
      categoryName: categories.name,
    })
    .from(requests)
    .leftJoin(cities, eq(requests.cityId, cities.id))
    .leftJoin(categories, eq(requests.categoryId, categories.id))
    .where(
      and(
        eq(requests.status, "open"),
        or(isNull(requests.expiresAt), gte(requests.expiresAt, now))!,
        cityIds.length > 0
          ? or(
              isNull(requests.cityId),
              sql`${requests.cityId} IN (${sql.join(
                cityIds.map((id) => sql`${id}`),
                sql`, `,
              )})`,
            )!
          : isNull(requests.cityId),
      ),
    )
    .orderBy(desc(requests.createdAt))
    .limit(Math.min(opts.limit ?? 10, 50));

  return rows;
}

export async function closeRequest(
  db: Database,
  token: string,
  opts: { email?: string } = {},
): Promise<boolean> {
  const rows = await db
    .select({ id: requests.id, contactEmail: requests.contactEmail })
    .from(requests)
    .where(eq(requests.publicToken, token))
    .limit(1);
  const row = rows[0];
  if (!row) return false;
  // Closing is authorised by the token itself (it is unguessable and only the
  // requester has it) plus a matching email when one is supplied.
  if (opts.email && opts.email.trim().toLowerCase() !== row.contactEmail) return false;
  await db.update(requests).set({ status: "closed" }).where(eq(requests.id, row.id));
  return true;
}

/**
 * Notify vendors whose metro matches a newly posted request.
 *
 * Capped hard: a request is not worth waking every seller in Lagos, and the
 * value of the feature is a handful of *relevant* answers. It also gives the
 * notification bell something genuinely useful to hold, which is what makes the
 * app worth opening even on a day with no chats.
 */
export async function announceRequestToVendors(
  db: Database,
  env: unknown,
  request: { id: string; token: string; title: string; cityId: number | null },
): Promise<number> {
  const candidates = await db
    .select({ storeId: stores.id, ownerId: merchants.ownerUserId })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(
      and(
        eq(stores.status, "published"),
        request.cityId ? eq(stores.cityId, request.cityId) : sql`1 = 1`,
      ),
    )
    .limit(200);

  const seen = new Set<string>();
  let sent = 0;
  for (const candidate of candidates) {
    if (seen.has(candidate.ownerId)) continue;
    seen.add(candidate.ownerId);
    const result = await notify(db, env, {
      userId: candidate.ownerId,
      kind: "request_match",
      title: "A buyer is looking for something you sell",
      body: request.title,
      href: `/requests/${request.token}`,
      dedupeKey: `request:${request.id}:${candidate.ownerId}`,
      origin: `https://${BRAND_DOMAIN}`,
    });
    if (result.created) sent += 1;
    if (sent >= 25) break;
  }
  return sent;
}

/** Fire-and-forget wrapper so a notification failure cannot fail a post. */
export async function announceRequest(
  db: Database,
  env: unknown,
  request: { id: string; token: string; title: string; cityId: number | null },
): Promise<void> {
  try {
    await announceRequestToVendors(db, env, request);
  } catch (err) {
    console.error("announceRequest failed", err);
  }
}

export { notifyStoreOwner };
