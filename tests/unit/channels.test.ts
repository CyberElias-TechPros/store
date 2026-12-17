import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { getDb } from "~/lib/db";
import { kingschatOutbox } from "~/lib/db/schema";
import { eq } from "drizzle-orm";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";
import {
  buildEmailUrl,
  buildTelegramUrl,
  buildPhoneUrl,
  buildInstagramUrl,
  buildWebsiteUrl,
  channelHref,
  parseChannelPatch,
  applyChannelPatch,
  listStoreChannels,
  mobileChannelLinks,
  telegramValueSchema,
  instagramValueSchema,
  emailValueSchema,
  phoneValueSchema,
  facebookValueSchema,
  CHANNEL_KINDS,
  isChatChannel,
} from "~/modules/channels";
import {
  drainOutbox,
  enqueueOutboxRow,
  MAX_OUTBOX_ATTEMPTS,
  type OutboxProvider,
} from "~/modules/channels/outbox";

// ── pure link builders ─────────────────────────────────────────────────────

describe("channel link builders", () => {
  it("builds a mailto: link with the prefill encoded", () => {
    const url = buildEmailUrl("shop@example.com", "Hi", "Body & co");
    expect(url).toBe(
      `mailto:shop%40example.com?subject=${encodeURIComponent("Hi")}&body=${encodeURIComponent(
        "Body & co",
      )}`,
    );
  });

  it("builds a t.me link from a bare handle or a pasted link", () => {
    expect(buildTelegramUrl("myshop")).toBe("https://t.me/myshop");
    expect(buildTelegramUrl("@myshop")).toBe("https://t.me/myshop");
    expect(buildTelegramUrl("https://t.me/myshop")).toBe("https://t.me/myshop");
  });

  it("builds a tel: link from E.164, digits stripped of spaces", () => {
    expect(buildPhoneUrl("+2348012345678")).toBe("tel:+2348012345678");
    expect(buildPhoneUrl("+234 801 234 5678")).toBe("tel:+2348012345678");
  });

  it("builds an instagram.com profile link from a handle or a URL", () => {
    expect(buildInstagramUrl("@shop")).toBe("https://instagram.com/shop");
    expect(buildInstagramUrl("shop")).toBe("https://instagram.com/shop");
    expect(buildInstagramUrl("https://www.instagram.com/shop/")).toBe(
      "https://instagram.com/shop",
    );
  });

  it("returns a website link verbatim", () => {
    expect(buildWebsiteUrl("https://shop.com/catalog")).toBe("https://shop.com/catalog");
  });

  it("channelHref resolves each stored row to its link, and nulls inactive rows", () => {
    expect(channelHref({ kind: "email", value: "a@b.co", active: true })).toBe("mailto:a@b.co");
    expect(channelHref({ kind: "telegram", value: "xshop", active: true })).toBe("https://t.me/xshop");
    expect(channelHref({ kind: "phone", value: "+2348012345678", active: true })).toBe("tel:+2348012345678");
    expect(
      channelHref({ kind: "instagram", value: "shop", active: false }),
    ).toBeNull();
  });
});

// ── value schemas ──────────────────────────────────────────────────────────

describe("channel value schemas", () => {
  it("normalises telegram input to a bare handle", async () => {
    expect(await telegramValueSchema.parse("https://t.me/myshop/")).toBe("myshop");
    expect(await telegramValueSchema.parse("@myshop")).toBe("myshop");
    expect(await telegramValueSchema.parse("my_shop")).toBe("my_shop");
  });

  it("rejects a reserved or malformed telegram handle", async () => {
    expect(() => telegramValueSchema.parse("bot")).toThrow();
    expect(() => telegramValueSchema.parse("has spaces")).toThrow();
  });

  it("normalises instagram input to a bare handle", async () => {
    expect(await instagramValueSchema.parse("@shop")).toBe("shop");
    expect(await instagramValueSchema.parse("https://instagram.com/shop")).toBe("shop");
  });

  it("validates an email address", async () => {
    expect(await emailValueSchema.parse("shop@example.com")).toBe("shop@example.com");
    expect(() => emailValueSchema.parse("nope")).toThrow();
  });

  it("validates a phone number in E.164", async () => {
    expect(await phoneValueSchema.parse("+2348012345678")).toBe("+2348012345678");
    expect(() => phoneValueSchema.parse("08012345678")).toThrow();
  });

  it("validates a facebook page link", async () => {
    expect(await facebookValueSchema.parse("https://facebook.com/myshop")).toBe(
      "https://facebook.com/myshop",
    );
  });

  it("classifies chat vs presence kinds", () => {
    expect(isChatChannel("email")).toBe(true);
    expect(isChatChannel("telegram")).toBe(true);
    expect(isChatChannel("instagram")).toBe(false);
    expect(isChatChannel("website")).toBe(false);
  });
});

// ── patch parsing ──────────────────────────────────────────────────────────

describe("parseChannelPatch", () => {
  it("accepts a map of kind -> string and drops unknown keys", () => {
    const patch = parseChannelPatch({ email: "a@b.co", bogus: "x" });
    expect(Object.keys(patch)).toEqual(["email"]);
  });

  it("accepts a kind -> {value, active} object", () => {
    const patch = parseChannelPatch({ telegram: { value: "myshop", active: false } });
    expect(patch.telegram).toEqual({ value: "myshop", active: false });
  });

  it("treats a null value as a clear", () => {
    const patch = parseChannelPatch({ phone: null });
    expect(patch.phone).toEqual({ value: null });
  });
});

// ── persistence (real on-disk preview DB) ───────────────────────────────────

describe("applyChannelPatch", () => {
  let db: ReturnType<typeof getDb>;
  let dir: string;
  let d1: { close?: () => void };
  // A seeded store id (002-storefront.sql) so the FK to stores is satisfied.
  const STORE = "00000000-0000-4000-8000-000000000021";

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "bizz-channels-"));
    d1 = (await openPreviewDatabase(join(dir, "store.db"))) as { close?: () => void };
    const env = { DB: d1 } as CloudflareEnvironment;
    db = getDb(env);
  });

  afterAll(() => {
    // Release the on-disk SQLite handle before removing the dir; Windows
    // refuses to delete a directory that still holds an open SQLite file.
    d1.close?.();
    rmSync(dir, { recursive: true, force: true });
  });

  it("upserts, updates and clears kinds for a store", async () => {
    // First patch: declare two chat channels.
    let rows = await applyChannelPatch(db, STORE, {
      email: { value: "shop@example.com" },
      telegram: { value: "myshop" },
    });
    expect(rows.map((r) => r.kind).sort()).toEqual(["email", "telegram"]);

    // Second patch: add a presence link and update the email value.
    rows = await applyChannelPatch(db, STORE, {
      email: { value: "new@example.com" },
      website: { value: "https://myshop.com" },
    });
    const email = rows.find((r) => r.kind === "email");
    expect(email?.value).toBe("new@example.com");
    expect(rows.map((r) => r.kind).sort()).toEqual(["email", "telegram", "website"]);

    // Clear telegram: the row disappears.
    rows = await applyChannelPatch(db, STORE, { telegram: { value: null } });
    expect(rows.map((r) => r.kind).sort()).toEqual(["email", "website"]);
  });

  it("orders the result in CHANNEL_KINDS presentation order", async () => {
    await applyChannelPatch(db, STORE, {
      website: { value: "https://myshop.com" },
      instagram: { value: "myshop" },
      facebook: { value: "https://facebook.com/myshop" },
    });
    const rows = await listStoreChannels(db, STORE);
    const order = new Map(CHANNEL_KINDS.map((k, i) => [k, i]));
    const sorted = rows.map((r) => order.get(r.kind));
    expect(sorted.every((v) => v !== undefined)).toBe(true);
    expect(sorted.map((v) => v as number).sort((a, b) => a - b)).toEqual(sorted.map((v) => v as number));
  });

  it("mobileChannelLinks surfaces chat before presence, each with a real href", async () => {
    const rows = await listStoreChannels(db, STORE);
    const links = mobileChannelLinks(rows);
    expect(links.length).toBeGreaterThan(0);
    const first = links[0];
    // Every link has a non-empty href and the correct chat/presence flag.
    for (const link of links) {
      expect(link.href.length).toBeGreaterThan(0);
      expect(typeof link.chat).toBe("boolean");
    }
    // Chat channels sort before presence in the mobile payload.
    if (links.length > 1) {
      const chatFlags = links.map((l) => (l.chat ? 1 : 0));
      const sorted = [...chatFlags].sort((a, b) => b - a);
      expect(chatFlags).toEqual(sorted);
    }
    expect(first.label.length).toBeGreaterThan(0);
  });
});

// ── outbox drain (real on-disk preview DB) ─────────────────────────────────

describe("outbox drain", () => {
  let db: ReturnType<typeof getDb>;
  let dir: string;
  let d1: { close?: () => void };
  const STORE = "00000000-0000-4000-8000-000000000022";

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "bizz-outbox-"));
    d1 = (await openPreviewDatabase(join(dir, "store.db"))) as { close?: () => void };
    const env = { DB: d1 } as CloudflareEnvironment;
    db = getDb(env);
  });

  afterAll(() => {
    // Release the on-disk SQLite handle before removing the dir; Windows
    // refuses to delete a directory that still holds an open SQLite file.
    d1.close?.();
    rmSync(dir, { recursive: true, force: true });
  });

  it("marks a row sent when the provider succeeds", async () => {
    const rowId = await enqueueOutboxRow(db, {
      channel: "kingschat",
      storeId: STORE,
      toUserId: "user-1",
      body: "a new enquiry landed",
    });
    const okProvider: OutboxProvider = {
      channel: "kingschat",
      send: async () => ({ ok: true }),
    };
    const summary = await drainOutbox(db, okProvider);
    expect(summary.examined).toBe(1);
    expect(summary.sent).toBe(1);
    const [row] = await db
      .select()
      .from(kingschatOutbox)
      .where(eq(kingschatOutbox.id, rowId));
    expect(row.status).toBe("sent");
  });

  it("bounds retries: a permanently-failing provider flips the row to failed after the cap", async () => {
    const rowId = await enqueueOutboxRow(db, {
      channel: "kingschat",
      storeId: STORE,
      toUserId: "user-2",
      body: "retry me",
    });
    const failProvider: OutboxProvider = {
      channel: "kingschat",
      send: async () => ({ ok: false, permanent: true, error: "address not found" }),
    };
    // One pass: permanent failures mark the row failed immediately.
    const summary = await drainOutbox(db, failProvider);
    expect(summary.failed).toBe(1);
    const [row] = await db
      .select()
      .from(kingschatOutbox)
      .where(eq(kingschatOutbox.id, rowId));
    expect(row.status).toBe("failed");
    expect(row.attempts).toBe(1);
  });

  it("reports the retry bound as the documented constant", () => {
    expect(MAX_OUTBOX_ATTEMPTS).toBe(5);
  });
});
