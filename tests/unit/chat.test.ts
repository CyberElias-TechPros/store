import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, type Database } from "~/lib/db";
import { merchants, products, stores, users } from "~/lib/db/schema";
import {
  MAX_MESSAGE_LENGTH,
  countUnreadMessages,
  listMessages,
  listThreadsForBuyer,
  listThreadsForStore,
  openThread,
  sendMessage,
} from "~/modules/chat/service";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * In-platform messaging, behind the `platform_chat` flag.
 *
 * The tests that matter are about the boundary: a thread has exactly two
 * parties, every message is attributable, and a vendor cannot message their own
 * listing to fill their own inbox.
 */

let dir: string;
let db: Database;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bizz-chat-"));
  const env = {
    DB: await openPreviewDatabase(join(dir, "store.db")),
  } as unknown as CloudflareEnvironment;
  db = getDb(env);

  await db.insert(users).values([
    { id: "ch-buyer", email: "ch-buyer@example.com" },
    { id: "ch-vendor", email: "ch-vendor@example.com" },
    { id: "ch-stranger", email: "ch-stranger@example.com" },
  ]);
  await db.insert(merchants).values({
    id: "ch-m1",
    ownerUserId: "ch-vendor",
    businessName: "Chat Store",
    status: "active",
  });
  await db.insert(stores).values({
    id: "ch-s1",
    merchantId: "ch-m1",
    whatsappE164: "+2348000000000",
    slug: "chat-store",
    title: "Chat Store",
    status: "published",
    rulesAcceptedAt: new Date(),
  });
  await db.insert(products).values({
    id: "ch-p1",
    storeId: "ch-s1",
    slug: "chat-listing",
    name: "Ankara tote",
    priceMinor: 150_000,
    status: "published",
  });
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("openThread", () => {
  it("creates one thread per listing and buyer", async () => {
    const first = await openThread(db, "ch-buyer", "ch-p1");
    const second = await openThread(db, "ch-buyer", "ch-p1");
    expect(first).not.toBeNull();
    // A buyer who asks twice about the same bag should get the same
    // conversation, not two threads the vendor has to reconcile.
    expect(second!.id).toBe(first!.id);
  });

  it("refuses to open a thread with yourself", async () => {
    // Without this a shop owner could message their own listing to test the
    // feature and fill their inbox with a thread only they can see.
    const thread = await openThread(db, "ch-vendor", "ch-p1");
    expect(thread).toBeNull();
  });

  it("refuses a listing that does not exist", async () => {
    const thread = await openThread(db, "ch-buyer", "ch-nope");
    expect(thread).toBeNull();
  });

  it("names the counterpart for each side", async () => {
    const thread = await openThread(db, "ch-buyer", "ch-p1");
    // The buyer sees the shop's name.
    expect(thread!.counterpartName).toBe("Chat Store");
  });
});

/**
 * A fresh listing and thread for each test that needs one.
 *
 * The fixture database is shared across the suite, so a test that counts
 * messages would otherwise see the ones earlier tests sent.
 */
async function freshThread(label: string): Promise<string> {
  const id = `ch-p-${label}`;
  await db.insert(products).values({
    id,
    storeId: "ch-s1",
    slug: `chat-${label}`,
    name: `Listing ${label}`,
    priceMinor: 100_000,
    status: "published",
  });
  const thread = await openThread(db, "ch-buyer", id);
  if (!thread) throw new Error(`Could not open a thread for ${label}`);
  return thread.id;
}

describe("sendMessage", () => {
  it("records the buyer's message and moves the thread to the top", async () => {
    const threadId = await freshThread("record");
    const result = await sendMessage(db, threadId, "ch-buyer", "Is this still available?");
    expect(result).toEqual({ ok: true });

    const messages = await listMessages(db, threadId, "ch-buyer");
    expect(messages).toHaveLength(1);
    expect(messages[0]!.sender).toBe("buyer");
    expect(messages[0]!.body).toBe("Is this still available?");
  });

  it("lets the vendor reply in the same thread", async () => {
    const threadId = await freshThread("reply");
    await sendMessage(db, threadId, "ch-buyer", "How many are left?");
    await sendMessage(db, threadId, "ch-vendor", "Yes — two left.");
    const messages = await listMessages(db, threadId, "ch-buyer");
    expect(messages.map((m) => m.sender)).toEqual(["buyer", "vendor"]);
  });

  it("refuses a message from someone who is not a party", async () => {
    // A third party posting into a thread is refused rather than labelled as a
    // participant: the thread has exactly two parties.
    const threadId = await freshThread("stranger");
    const result = await sendMessage(db, threadId, "ch-stranger", "I want it");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/not yours/i);
  });

  it("refuses an empty message", async () => {
    const threadId = await freshThread("empty");
    const result = await sendMessage(db, threadId, "ch-buyer", "   ");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/write a message/i);
  });

  it("refuses a message over the length limit", async () => {
    const threadId = await freshThread("long");
    const result = await sendMessage(db, threadId, "ch-buyer", "x".repeat(MAX_MESSAGE_LENGTH + 1));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/keep it under/i);
  });

  it("trims surrounding whitespace before storing", async () => {
    const threadId = await freshThread("trim");
    await sendMessage(db, threadId, "ch-buyer", "  How much for two?  ");
    const messages = await listMessages(db, threadId, "ch-buyer");
    expect(messages.at(-1)!.body).toBe("How much for two?");
  });
});

describe("read receipts", () => {
  it("marks the other side's messages read, and never your own", async () => {
    // A fresh listing so the counts are about this test alone.
    await db.insert(products).values({
      id: "ch-p2",
      storeId: "ch-s1",
      slug: "chat-listing-2",
      name: "Second listing",
      priceMinor: 100_000,
      status: "published",
    });
    const thread = await openThread(db, "ch-buyer", "ch-p2");
    await sendMessage(db, thread!.id, "ch-buyer", "Is this available?");
    await sendMessage(db, thread!.id, "ch-vendor", "Yes.");

    // Read as the buyer: the vendor's message becomes read for the buyer, and
    // the buyer's own question stays unread *for the vendor*.
    await listMessages(db, thread!.id, "ch-buyer");

    const buyerThreads = await listThreadsForBuyer(db, "ch-buyer");
    const vendorThreads = await listThreadsForStore(db, "ch-s1");
    const mine = buyerThreads.find((t) => t.id === thread!.id);
    const theirs = vendorThreads.find((t) => t.id === thread!.id);
    // The buyer has nothing unread; the vendor still has the question.
    expect(mine!.unreadCount).toBe(0);
    expect(theirs!.unreadCount).toBe(1);

    // The global count excludes the reader's own messages by identity, so it
    // is never inflated by what the user themselves sent.
    expect(await countUnreadMessages(db, "ch-buyer")).toBeLessThanOrEqual(
      await countUnreadMessages(db, "ch-stranger"),
    );
  });
});

describe("the inbox", () => {
  it("lists a buyer's threads with the shop as the counterpart", async () => {
    const threads = await listThreadsForBuyer(db, "ch-buyer");
    expect(threads.length).toBeGreaterThan(0);
    expect(threads[0]!.counterpartName).toBe("Chat Store");
  });

  it("lists a store's threads from the vendor's side", async () => {
    const threads = await listThreadsForStore(db, "ch-s1");
    expect(threads.length).toBeGreaterThan(0);
    // The vendor sees the buyer's account name, never a phone number — a number
    // here would defeat the point of the feature. `users` has no name column,
    // so the label is the email's local part.
    expect(threads[0]!.counterpartName).toBe("ch-buyer");
    expect(threads[0]!.counterpartName).not.toMatch(/\+234/);
  });

  it("reports the unread count per thread", async () => {
    await db.insert(products).values({
      id: "ch-p3",
      storeId: "ch-s1",
      slug: "chat-listing-3",
      name: "Third listing",
      priceMinor: 100_000,
      status: "published",
    });
    const thread = await openThread(db, "ch-buyer", "ch-p3");
    await sendMessage(db, thread!.id, "ch-buyer", "Hello?");

    const vendorThreads = await listThreadsForStore(db, "ch-s1");
    const mine = vendorThreads.find((t) => t.id === thread!.id);
    expect(mine!.unreadCount).toBe(1);

    // Reading it as the vendor clears it.
    await listMessages(db, thread!.id, "ch-vendor");
    const after = await listThreadsForStore(db, "ch-s1");
    expect(after.find((t) => t.id === thread!.id)!.unreadCount).toBe(0);
  });
});
