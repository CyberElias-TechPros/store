import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { kingschatOutbox, stores, type KingschatOutboxRow } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/domain/ids";

/**
 * The outbox drain, generalised over channels.
 *
 * `kingschat_outbox` was built because KingsChat's send API authenticates with
 * a *user* OAuth token (see the table's doc comment): the access token belongs
 * to whoever signed in, it expires, and a vendor opening a product must never
 * wait on — or fail because of — a third party's OAuth dance. So a
 * notification is written to a row first, and a drain pass delivers it.
 *
 * The `channel` column (migration 0024) generalises that table: any
 * server-sent channel reuses the same row, the same status machine
 * (pending → sending → sent/failed) and the same retry bounds. The drain is
 * provider-shaped — a registry of `channel → sender` — so adding a second
 * server-sent channel is a new provider, not a new table and a new cron.
 *
 * **Honest boundary:** a sender must be *callable* here. The KingsChat
 * provider below deliberately refuses to send until a credential store exists
 * — the repo has no stored KingsChat OAuth client/refresh token today (the
 * user-scoped token the platform cannot hold). Failing fast with a typed
 * reason is the right move for the drain: the row stays `pending`, the
 * attempts budget is spent slowly, and the operator sees exactly what is
 * missing instead of a silent no-op.
 */

export type OutboxSenderResult =
  | { ok: true }
  | { ok: false; /** Permanent: do not retry. */ permanent: true; error: string }
  | { ok: false; /** Transient: retry next pass. */ permanent: false; error: string };

/** The outbox's channel vocabulary today. Kept as the schema's literal so a new
 *  server-sent channel is added by widening the column enum, not here. */
type OutboxChannel = KingschatOutboxRow["channel"];

export type OutboxProvider = {
  channel: OutboxChannel;
  /**
   * Deliver one row. `toUserId` is the channel's own address (for KingsChat,
   * the vendor's user id). Must reject permanently on a bad address and
   * transiently on a network/5xx class failure; the drain bounds the rest.
   */
  send(row: KingschatOutboxRow): Promise<OutboxSenderResult>;
};

/**
 * The KingsChat provider, without the credential it does not have.
 *
 * Sending requires the platform to hold a *refreshed* KingsChat access token
 * (OAuth2 client credentials + refresh grant, per KingsChat's developer
 * platform). That store does not exist yet by design — a fire-and-forget
 * platform cannot quietly keep a vendor's session token, and the schema
 * comment records the reason the outbox exists at all. Until it does, every
 * drain pass spends one attempt on a `KINGSCHAT_CREDENTIALS_MISSING` and the
 * row keeps retrying up to `MAX_OUTBOX_ATTEMPTS`, which is the documented
 * "bounded, visible, not forever" behaviour the table was built for.
 */
export const kingschatProvider: OutboxProvider = {
  channel: "kingschat",
  send: async (row) => ({
    ok: false,
    permanent: false,
    error:
      "KINGSCHAT_CREDENTIALS_MISSING: no KingsChat OAuth credential store is configured; " +
      `row ${row.id} for user ${row.toUserId} will retry on the next drain pass.`,
  }),
};

/** The drain reads the oldest pending first, one channel's rows at a time. */
const OUTBOX_BATCH_SIZE = 50;
/** After this many attempts a row stops being retried and is `failed`. */
export const MAX_OUTBOX_ATTEMPTS = 5;

export type DrainSummary = {
  channel: OutboxChannel;
  examined: number;
  sent: number;
  failed: number;
};

/**
 * Run one drain pass for one channel's provider.
 *
 * Marks each row `sending` before calling the provider so a crashed pass
 * never leaves a row it was mid-way through claiming as pending — the next
 * pass re-reads `sending` rows younger than `RECOVERABLE_AGE` and requeues
 * them. Permanent failures mark the row `failed` immediately; transient ones
 * bump `attempts` and go back to `pending`, which stops the retry the moment
 * `attempts` reaches the bound.
 */
const RECOVERABLE_AGE_MS = 10 * 60 * 1000;

export async function drainOutbox(
  db: Database,
  provider: OutboxProvider,
): Promise<DrainSummary> {
  // The column is epoch-milliseconds; a plain Date bound as a raw template
  // parameter would be serialised as an ISO string, and SQLite compares a
  // string against an integer in a way that makes "younger than the
  // recoverable age" always false — so the cutoff is the number itself.
  const cutoffMs = Date.now() - RECOVERABLE_AGE_MS;

  // Requeue crashed `sending` rows, oldest first, then the `pending` queue.
  const rows = await db
    .select()
    .from(kingschatOutbox)
    .where(
      and(
        eq(kingschatOutbox.channel, provider.channel),
        inArray(kingschatOutbox.status, ["pending", "sending"]),
        sql`${kingschatOutbox.attempts} < ${MAX_OUTBOX_ATTEMPTS}`,
        or(
          eq(kingschatOutbox.status, "pending"),
          // A `sending` row is only requeued if the pass that set it is older
          // than the recoverable age — a live pass is still working on it.
          sql`${kingschatOutbox.status} = 'sending' AND ${kingschatOutbox.updatedAt} < ${cutoffMs}`,
        ),
      ),
    )
    .orderBy(asc(kingschatOutbox.createdAt))
    .limit(OUTBOX_BATCH_SIZE);

  const summary: DrainSummary = { channel: provider.channel, examined: 0, sent: 0, failed: 0 };

  for (const row of rows) {
    summary.examined += 1;
    await db
      .update(kingschatOutbox)
      .set({ status: "sending", attempts: row.attempts + 1, updatedAt: new Date() })
      .where(eq(kingschatOutbox.id, row.id));

    let result: OutboxSenderResult;
    try {
      result = await provider.send({ ...row, attempts: row.attempts + 1 });
    } catch (err) {
      // An unhandled reject is a coding fault, not a transport blip: fail
      // the row permanently so it cannot burn the whole queue's budget.
      result = {
        ok: false,
        permanent: true,
        error: `UNHANDLED: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    if (result.ok) {
      summary.sent += 1;
      await db
        .update(kingschatOutbox)
        .set({ status: "sent", sentAt: new Date(), lastError: null, updatedAt: new Date() })
        .where(eq(kingschatOutbox.id, row.id));
    } else {
      const exhausted = row.attempts + 1 >= MAX_OUTBOX_ATTEMPTS;
      const permanent = result.permanent || exhausted;
      summary.failed += 1;
      await db
        .update(kingschatOutbox)
        .set({
          status: permanent ? "failed" : "pending",
          lastError: result.error,
          updatedAt: new Date(),
        })
        .where(eq(kingschatOutbox.id, row.id));
    }
  }
  return summary;
}

/** Run every registered provider in one pass. Order is stable for the logs. */
export async function drainAllOutboxes(db: Database): Promise<DrainSummary[]> {
  const providers: readonly OutboxProvider[] = [kingschatProvider];
  const summaries = [];
  for (const provider of providers) {
    summaries.push(await drainOutbox(db, provider));
  }
  return summaries;
}

/**
 * Enqueue a channel notification. Called from the notification path when an
 * event should reach a vendor on a server-sent channel (today: a new
 * enquiry at a store whose owner opted into KingsChat by user id).
 *
 * The row is written *before* the notification reply goes out: the enqueue
 * is durable state, the redirect is not, and a lost enquiry notification
 * must still show up when the vendor opens the dashboard.
 */
export async function enqueueOutboxRow(
  db: Database,
  input: {
    channel: OutboxChannel;
    storeId: string;
    toUserId: string;
    body: string;
    enquiryId?: string | null;
  },
): Promise<string> {
  const id = uuidv7();
  const now = new Date();
  await db.insert(kingschatOutbox).values({
    id,
    channel: input.channel,
    toUserId: input.toUserId,
    storeId: input.storeId,
    enquiryId: input.enquiryId ?? null,
    body: input.body,
    status: "pending",
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

/**
 * The enqueue point: after `notifyStoreOwner` records the in-app row, if the
 * store's owner opted into KingsChat (the only server-sent channel today),
 * the same message is queued for the drain.
 *
 * Returns the outbox row id, or null when the store has no KingsChat opt-in.
 * Never throws — an outbox write must not take down the redirect that
 * counted the enquiry.
 */
export async function enqueueEnquiryForStore(
  db: Database,
  storeId: string,
  enquiry: { id: string; body: string },
): Promise<string | null> {
  try {
    const rows = await db
      .select({ id: stores.id, toUserId: stores.kingschatUserId })
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1);
    const store = rows[0];
    if (!store?.toUserId) return null;
    return await enqueueOutboxRow(db, {
      channel: "kingschat",
      storeId,
      toUserId: store.toUserId,
      body: enquiry.body,
      enquiryId: enquiry.id,
    });
  } catch (err) {
    console.error("outbox enqueue failed; the in-app record is the durable half", err);
    return null;
  }
}
