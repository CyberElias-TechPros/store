/**
 * Receipts — the first half of "records".
 *
 * A sale happens in a WhatsApp chat. The vendor wants something to send
 * afterwards that says what was bought, for how much, from whom, and that the
 * shop is a real shop. This module produces exactly that, and nothing more:
 *
 *   - Bizz does not witness the sale. The vendor enters it. That is why there is
 *     no webhook, no PSP reconciliation and no claim of an "order" anywhere.
 *   - Totals are **stored**, not recomputed on read: a later price edit must not
 *     rewrite a receipt somebody already has.
 *   - The receipt is public at an unguessable token and nowhere else. It carries
 *     the shop's name, verification state and terms — which is how the Trust
 *     Passport (§3.1 of the blueprint) reaches a buyer who never opened the site.
 *
 * Invoices and NRS e-invoicing build on this shape; the fields the Nigerian
 * standard needs (seller Tax ID, buyer details, line items, VAT, IRN/QR) are
 * already represented or one column away, and the phased deadline for
 * emerging taxpayers is 1 July 2027.
 */

import { and, desc, eq, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { merchants, receipts, stores } from "~/lib/db/schema";
import { badRequest, notFound } from "~/lib/http";
import { uuidv7 } from "~/lib/domain/ids";
import { csvCell } from "~/lib/csv";
import { formatMoney } from "~/lib/domain/money";
import { randomToken } from "~/lib/crypto";

export type ReceiptItem = { name: string; quantity: number; unitMinor: number };

export type ReceiptInput = {
  userId: string;
  storeId: string;
  buyerName?: string | null;
  buyerPhone?: string | null;
  items: ReceiptItem[];
  deliveryMinor?: number;
  note?: string | null;
};

/** Coerce whatever a form or JSON body sent into items Bizz is willing to store. */
export function normaliseItems(raw: unknown): ReceiptItem[] {
  if (!Array.isArray(raw)) return [];
  const items: ReceiptItem[] = [];
  for (const entry of raw.slice(0, 30)) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const name = String(record.name ?? "")
      .trim()
      .slice(0, 200);
    const quantityRaw = Number(record.quantity ?? 1);
    const unitRaw = Number(record.unitMinor ?? record.unit ?? NaN);
    if (!name) continue;
    if (!Number.isFinite(unitRaw) || unitRaw < 0) continue;
    const quantity = Number.isFinite(quantityRaw)
      ? Math.min(Math.max(Math.round(quantityRaw), 1), 999)
      : 1;
    items.push({
      name,
      quantity,
      unitMinor: Math.round(unitRaw),
    });
  }
  return items;
}

export function receiptTotals(
  items: ReceiptItem[],
  deliveryMinor = 0,
): { subtotalMinor: number; deliveryMinor: number; totalMinor: number } {
  const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unitMinor, 0);
  const delivery = Math.max(0, Math.round(deliveryMinor));
  return { subtotalMinor: subtotal, deliveryMinor: delivery, totalMinor: subtotal + delivery };
}

/**
 * `BZ-2026-0001`, per store per year.
 *
 * Read-then-write, which is safe enough to be simple because the unique index
 * on `(store_id, number)` is the real guard: if two tabs race, one insert loses
 * and `createReceipt` retries with the next number. A monotonic sequence would
 * need a counter row and a write per receipt for no benefit at this volume.
 */
export function formatReceiptNumber(year: number, sequence: number): string {
  return `BZ-${year}-${String(sequence).padStart(4, "0")}`;
}

export function parseSequence(number: string): number | null {
  const match = /^BZ-\d{4}-(\d{4,})$/.exec(number);
  return match ? Number(match[1]) : null;
}

async function nextNumber(db: Database, storeId: string, year: number): Promise<string> {
  const rows = await db
    .select({ number: receipts.number })
    .from(receipts)
    .where(and(eq(receipts.storeId, storeId), sql`${receipts.number} LIKE ${`BZ-${year}-%`}`))
    .orderBy(desc(receipts.number))
    .limit(1);
  const last = rows[0]?.number ? parseSequence(rows[0].number) : null;
  return formatReceiptNumber(year, (last ?? 0) + 1);
}

export type CreatedReceipt = {
  id: string;
  number: string;
  publicToken: string;
  totalMinor: number;
  currency: string;
  issuedAt: Date;
};

/**
 * Issue a receipt for one store the caller owns.
 *
 * Retries three times on the unique index. Three is deliberate: a genuine
 * collision is one tab behind another, so it resolves on the second attempt,
 * and a loop that keeps trying would turn a bug into a hang.
 */
export async function createReceipt(db: Database, input: ReceiptInput): Promise<CreatedReceipt> {
  const owned = await db
    .select({ id: stores.id, currency: stores.currency })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(and(eq(stores.id, input.storeId), eq(merchants.ownerUserId, input.userId)))
    .limit(1);
  const store = owned[0];
  if (!store) throw notFound("That store does not exist.");

  const items = normaliseItems(input.items);
  if (items.length === 0) throw badRequest("A receipt needs at least one item with a price.");

  const totals = receiptTotals(items, input.deliveryMinor ?? 0);
  if (totals.totalMinor <= 0) throw badRequest("A receipt must be for a positive amount.");

  const now = new Date();
  for (let attempt = 0; attempt < 3; attempt++) {
    const number = await nextNumber(db, store.id, now.getUTCFullYear());
    const id = uuidv7();
    const publicToken = randomToken();
    try {
      await db.insert(receipts).values({
        id,
        storeId: store.id,
        number,
        publicToken,
        buyerName: input.buyerName?.trim().slice(0, 120) || null,
        buyerPhone: input.buyerPhone?.trim().slice(0, 32) || null,
        itemsJson: JSON.stringify(items),
        subtotalMinor: totals.subtotalMinor,
        deliveryMinor: totals.deliveryMinor,
        totalMinor: totals.totalMinor,
        currency: store.currency,
        note: input.note?.trim().slice(0, 500) || null,
        status: "issued",
        issuedAt: now,
      });
      return {
        id,
        number,
        publicToken,
        totalMinor: totals.totalMinor,
        currency: store.currency,
        issuedAt: now,
      };
    } catch (err) {
      // Only a serial collision is retryable. Anything else is a real failure
      // and should surface rather than quietly burn three attempts.
      if (!String(err).toLowerCase().includes("unique")) throw err;
    }
  }
  throw badRequest("Could not allocate a receipt number. Try again.");
}

export type ReceiptRecord = {
  id: string;
  number: string;
  publicToken: string;
  buyerName: string | null;
  buyerPhone: string | null;
  items: ReceiptItem[];
  subtotalMinor: number;
  deliveryMinor: number;
  totalMinor: number;
  currency: string;
  note: string | null;
  status: "issued" | "void";
  issuedAt: Date;
};

function toRecord(row: typeof receipts.$inferSelect): ReceiptRecord {
  let items: ReceiptItem[];
  try {
    items = normaliseItems(JSON.parse(row.itemsJson));
  } catch {
    items = [];
  }
  return {
    id: row.id,
    number: row.number,
    publicToken: row.publicToken,
    buyerName: row.buyerName,
    buyerPhone: row.buyerPhone,
    items,
    subtotalMinor: row.subtotalMinor,
    deliveryMinor: row.deliveryMinor,
    totalMinor: row.totalMinor,
    currency: row.currency,
    note: row.note,
    status: row.status,
    issuedAt: row.issuedAt,
  };
}

export async function listReceipts(
  db: Database,
  userId: string,
  opts: { storeId?: string; limit?: number } = {},
): Promise<ReceiptRecord[]> {
  const owned = await db
    .select({ id: stores.id })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(merchants.ownerUserId, userId));
  const ids = owned.map((row) => row.id).filter((id) => !opts.storeId || id === opts.storeId);
  if (ids.length === 0) return [];

  const rows = await db
    .select()
    .from(receipts)
    .where(
      sql`${receipts.storeId} IN (${sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    )
    .orderBy(desc(receipts.issuedAt))
    .limit(Math.min(opts.limit ?? 100, 500));
  return rows.map(toRecord);
}

/**
 * The public read. Voided receipts still resolve — a buyer holding a link should
 * see "void" rather than a 404, which would look like the shop deleted evidence.
 */
export async function getReceiptByToken(
  db: Database,
  token: string,
): Promise<
  | (ReceiptRecord & {
      store: {
        slug: string;
        title: string;
        verified: boolean;
        paymentTerms: string | null;
        whatsappE164: string;
      };
    })
  | null
> {
  if (!token || token.length < 10) return null;
  const rows = await db
    .select({ receipt: receipts, store: stores })
    .from(receipts)
    .innerJoin(stores, eq(receipts.storeId, stores.id))
    .where(eq(receipts.publicToken, token))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    ...toRecord(row.receipt),
    store: {
      slug: row.store.slug,
      title: row.store.title,
      verified: row.store.verified,
      paymentTerms: row.store.paymentTerms,
      whatsappE164: row.store.whatsappE164,
    },
  };
}

export async function voidReceipt(db: Database, userId: string, receiptId: string): Promise<void> {
  const rows = await db
    .select({ id: receipts.id })
    .from(receipts)
    .innerJoin(stores, eq(receipts.storeId, stores.id))
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(and(eq(receipts.id, receiptId), eq(merchants.ownerUserId, userId)))
    .limit(1);
  if (!rows[0]) throw notFound("That receipt does not exist.");
  await db.update(receipts).set({ status: "void" }).where(eq(receipts.id, receiptId));
}

/**
 * A CSV a bookkeeper can open.
 *
 * Amounts are exported in major units as plain decimals, because that is what
 * accounting software expects; the cell quoting comes from the shared helper so
 * a buyer named `=HYPERLINK(...)` cannot execute in Excel.
 */
export function receiptsToCsv(rows: ReceiptRecord[]): string {
  const header = [
    "number",
    "issued_at",
    "status",
    "buyer",
    "phone",
    "items",
    "subtotal",
    "delivery",
    "total",
    "currency",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const row of rows) {
    const major = (minor: number) => (minor / 100).toFixed(2);
    lines.push(
      [
        row.number,
        row.issuedAt.toISOString(),
        row.status,
        row.buyerName ?? "",
        row.buyerPhone ?? "",
        row.items
          .map(
            (item) =>
              `${item.quantity}x ${item.name} @ ${formatMoney(item.unitMinor, row.currency)}`,
          )
          .join("; "),
        major(row.subtotalMinor),
        major(row.deliveryMinor),
        major(row.totalMinor),
        row.currency,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\n");
}
