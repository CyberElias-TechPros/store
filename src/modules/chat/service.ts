/**
 * In-platform messaging, behind the `platform_chat` flag.
 *
 * Bizz's deal closes in the vendor's own WhatsApp, and that is deliberate: no
 * inbox to moderate, no number exposed early. Jiji has an in-app chat, and the
 * reason to offer one here is narrow but real — a buyer who does not want to
 * hand over a number has no way to ask a question today.
 *
 * ### What this deliberately does not do
 *
 * It does not replace WhatsApp, and it does not try to. A thread here is a
 * *question*, and the product still ends in the vendor's own chat: the thread
 * page carries the same WhatsApp hand-off, so a buyer who wants the number can
 * get it without a second search.
 *
 * ### Why every message is attributable
 *
 * `senderUserId` is not optional. An anonymous message in a thread is a message
 * nobody can be held to, and a chat the platform hosts without attribution is a
 * chat it cannot moderate — which is the whole reason the fence existed in the
 * first place. `platform_chat`'s definition says the moderation paths must be
 * staffed before it is switched on; attribution is what makes that possible.
 */

import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { chatMessages, chatThreads, merchants, products, stores, users } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/domain/ids";

/** A message body is short: this is a question, not an essay. */
export const MAX_MESSAGE_LENGTH = 1000;

/** How many threads a page shows. */
export const THREAD_PAGE_SIZE = 30;

export type ChatMessage = {
  id: string;
  sender: "buyer" | "vendor";
  body: string;
  createdAt: Date;
  readAt: Date | null;
};

export type ChatThread = {
  id: string;
  productId: string;
  productName: string;
  storeId: string;
  storeTitle: string;
  storeSlug: string;
  /** Who the thread is with, from the reader's point of view. */
  counterpartName: string;
  lastMessageAt: Date | null;
  lastMessageBy: "buyer" | "vendor" | null;
  unreadCount: number;
};

/**
 * Open a thread about one listing, or return the existing one.
 *
 * One thread per (listing, buyer) pair. A buyer who asks twice about the same
 * bag should get the same conversation, not two threads the vendor has to
 * reconcile — and the vendor's inbox stays one row per interested buyer.
 */
export async function openThread(
  db: Database,
  buyerUserId: string,
  productId: string,
): Promise<ChatThread | null> {
  const product = await listingContext(db, productId);
  if (!product) return null;

  // A vendor does not open a thread with themselves. Without this a shop owner
  // could message their own listing to test the feature and fill their inbox
  // with a thread only they can see.
  if (product.ownerUserId === buyerUserId) return null;

  const [existing] = await db
    .select()
    .from(chatThreads)
    .where(and(eq(chatThreads.productId, productId), eq(chatThreads.buyerUserId, buyerUserId)))
    .limit(1);
  if (existing) return toThread(db, existing, buyerUserId, product);

  const id = uuidv7();
  const now = new Date();
  await db.insert(chatThreads).values({
    id,
    productId,
    storeId: product.storeId,
    buyerUserId,
    createdAt: now,
    lastMessageAt: now,
    lastMessageBy: "buyer",
  });
  const [created] = await db.select().from(chatThreads).where(eq(chatThreads.id, id)).limit(1);
  return created ? toThread(db, created, buyerUserId, product) : null;
}

/** Post a message into a thread. Returns false when the sender is not a party. */
export async function sendMessage(
  db: Database,
  threadId: string,
  senderUserId: string,
  body: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const trimmed = body.trim();
  if (!trimmed) return { ok: false, reason: "Write a message first." };
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    return {
      ok: false,
      reason: `Keep it under ${MAX_MESSAGE_LENGTH} characters.`,
    };
  }

  const [thread] = await db.select().from(chatThreads).where(eq(chatThreads.id, threadId)).limit(1);
  if (!thread) return { ok: false, reason: "That conversation no longer exists." };

  // The sender is one of exactly two parties, and which one decides the
  // message's `sender` value. A third party posting into a thread is refused
  // rather than labelled as a participant.
  const isBuyer = thread.buyerUserId === senderUserId;
  const isVendor = await ownsStore(db, senderUserId, thread.storeId);
  if (!isBuyer && !isVendor) {
    return { ok: false, reason: "That conversation is not yours." };
  }
  const sender = isBuyer ? "buyer" : "vendor";

  const now = new Date();
  await db.insert(chatMessages).values({
    id: uuidv7(),
    threadId,
    sender,
    senderUserId,
    body: trimmed,
    createdAt: now,
  });
  // The denormalised stamp is what the inbox sorts on, so it moves on every
  // message rather than only on the first.
  await db
    .update(chatThreads)
    .set({ lastMessageAt: now, lastMessageBy: sender })
    .where(eq(chatThreads.id, threadId));
  return { ok: true };
}

/** Whether a user owns the store a thread belongs to. */
async function ownsStore(db: Database, userId: string, storeId: string): Promise<boolean> {
  const rows = await db
    .select({ id: stores.id })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(and(eq(stores.id, storeId), eq(merchants.ownerUserId, userId)))
    .limit(1);
  return rows.length > 0;
}

/** A thread's messages, oldest first, and which of them are unread. */
export async function listMessages(
  db: Database,
  threadId: string,
  readerUserId: string,
): Promise<ChatMessage[]> {
  const rows = await db
    .select({
      id: chatMessages.id,
      sender: chatMessages.sender,
      body: chatMessages.body,
      createdAt: chatMessages.createdAt,
      readAt: chatMessages.readAt,
    })
    .from(chatMessages)
    .where(eq(chatMessages.threadId, threadId))
    .orderBy(asc(chatMessages.createdAt));

  // Mark the *other side's* messages read. Done here rather than on a separate
  // endpoint because the act of reading the thread *is* the read receipt, and a
  // second round trip to record it is a round trip that gets skipped.
  //
  // The sender is excluded by identity, not by a string comparison: a reader is
  // either the buyer or the store's owner, and every message from the other one
  // is what "unread" means.
  await db
    .update(chatMessages)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(chatMessages.threadId, threadId),
        isNull(chatMessages.readAt),
        ne(chatMessages.senderUserId, readerUserId),
      ),
    );

  return rows.map((row) => ({
    id: row.id,
    sender: row.sender,
    body: row.body,
    createdAt: row.createdAt,
    readAt: row.readAt,
  }));
}

/** The threads a user can see — as the buyer, or as the store's owner. */
export async function listThreadsForBuyer(
  db: Database,
  buyerUserId: string,
): Promise<ChatThread[]> {
  const rows = await db
    .select()
    .from(chatThreads)
    .where(eq(chatThreads.buyerUserId, buyerUserId))
    .orderBy(desc(chatThreads.lastMessageAt))
    .limit(THREAD_PAGE_SIZE);

  const out: ChatThread[] = [];
  for (const row of rows) {
    const product = await listingContext(db, row.productId);
    if (!product) continue;
    out.push(await toThread(db, row, buyerUserId, product));
  }
  return out;
}

/** The threads for one store, as the vendor sees them. */
export async function listThreadsForStore(db: Database, storeId: string): Promise<ChatThread[]> {
  const rows = await db
    .select()
    .from(chatThreads)
    .where(eq(chatThreads.storeId, storeId))
    .orderBy(desc(chatThreads.lastMessageAt))
    .limit(THREAD_PAGE_SIZE);

  const out: ChatThread[] = [];
  for (const row of rows) {
    const product = await listingContext(db, row.productId);
    if (!product) continue;
    // The reader is the store's owner, not the buyer. Passing the buyer's id
    // here would make the vendor's inbox name the shop itself as the
    // counterpart — the bug this argument prevents.
    out.push(await toThread(db, row, product.ownerUserId, product));
  }
  return out;
}

/**
 * How many messages the given user has not read, across every thread.
 *
 * Counted per message rather than per thread, because a thread with three
 * unread messages is three things to answer. Excludes the reader's own messages
 * by identity — without that, a vendor's sent messages would keep their own
 * badge lit forever.
 */
export async function countUnreadMessages(db: Database, userId: string): Promise<number> {
  const rows = await db
    .select({ id: chatMessages.id })
    .from(chatMessages)
    .where(and(isNull(chatMessages.readAt), ne(chatMessages.senderUserId, userId)));
  return rows.length;
}

/**
 * A listing's identity and the user who owns the shop behind it.
 *
 * The ownership id comes from `merchants.owner_user_id`, joined through
 * `stores.merchant_id`. Reading `stores.merchant_id` as if it were a user id is
 * the bug this indirection exists to prevent: the two are different identifiers
 * and comparing them silently never matches, which would let a vendor open a
 * thread with themselves.
 */
async function listingContext(db: Database, productId: string) {
  const [row] = await db
    .select({
      id: products.id,
      name: products.name,
      storeId: products.storeId,
      storeTitle: stores.title,
      storeSlug: stores.slug,
      ownerUserId: merchants.ownerUserId,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(products.id, productId))
    .limit(1);
  return row ?? null;
}

/** Assemble one thread for the reader, including the unread count. */
async function toThread(
  db: Database,
  row: typeof chatThreads.$inferSelect,
  readerUserId: string,
  product: {
    id: string;
    name: string;
    storeId: string;
    storeTitle: string;
    storeSlug: string;
    ownerUserId: string;
  },
): Promise<ChatThread> {
  // The counterpart's name. For the buyer it is the shop; for the vendor it is
  // the buyer's account name, which is all the platform has and all it should
  // show — a phone number here would defeat the point of the feature.
  const counterpartName =
    readerUserId === row.buyerUserId ? product.storeTitle : await buyerName(db, row.buyerUserId);

  // Unread is counted against the reader, not against the thread: the buyer's
  // unread is the vendor's messages, and the vendor's is the buyer's.
  const isBuyer = readerUserId === row.buyerUserId;
  const unread = await db
    .select({ id: chatMessages.id })
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.threadId, row.id),
        isNull(chatMessages.readAt),
        eq(chatMessages.sender, isBuyer ? "vendor" : "buyer"),
      ),
    );

  return {
    id: row.id,
    productId: row.productId,
    productName: product.name,
    storeId: row.storeId,
    storeTitle: product.storeTitle,
    storeSlug: product.storeSlug,
    counterpartName,
    lastMessageAt: row.lastMessageAt,
    lastMessageBy: row.lastMessageBy,
    unreadCount: unread.length,
  };
}

/**
 * A buyer's display name.
 *
 * The email's local part, because `users` has no name column and adding one
 * would be a schema change to satisfy a display nicety. It is also the right
 * answer for this feature specifically: a buyer's name here is a label, and the
 * platform already knows it will not be a phone number — a number in a thread
 * would defeat the whole point of not handing one over.
 */
async function buyerName(db: Database, userId: string): Promise<string> {
  const [row] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.email?.split("@")[0] ?? "A buyer";
}
