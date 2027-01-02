import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, type Database } from "~/lib/db";
import { enquiries, merchants, products, storeChannels, stores, users } from "~/lib/db/schema";
import {
  buyerContactFromUrl,
  buyerReplyLinks,
  captureEnquiryContact,
  hasBuyerContact,
  normaliseBuyerContact,
  saveEnquiryBuyerContact,
  withBuyerContact,
} from "~/modules/enquiries/contact";
import { openWhatsAppChat } from "~/modules/enquiries/open-chat";
import { signEnquiryToken, SHARED_NONCE } from "~/modules/enquiries/token";
import { listVendorRequests } from "~/modules/enquiries/service";
import { resolveChannelRedirect } from "~/modules/channels/redirect";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * Recoverable leads: a seller must be able to get back to the person who
 * enquired, even when the WhatsApp chat is lost, busy, or was never sent.
 *
 * Covers the whole path from an optional number on the buyer's link through
 * storage, the post-click and seller-side recovery endpoints, and the inbox
 * row the seller actually acts on.
 */

const SECRET = "test-signing-key-at-least-16-chars";
const PRODUCT_ID = "11111111-1111-4111-8111-111111111111";

let dir: string;
let db: Database;
let token: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bizz-contact-"));
  const env = {
    DB: await openPreviewDatabase(join(dir, "store.db")),
  } as unknown as CloudflareEnvironment;
  db = getDb(env);

  await db.insert(users).values([
    { id: "contact-owner", email: "contact-owner@example.com" },
    { id: "contact-stranger", email: "contact-stranger@example.com" },
  ]);
  await db.insert(merchants).values([
    {
      id: "contact-m1",
      ownerUserId: "contact-owner",
      businessName: "Contact Store",
      status: "active",
    },
  ]);
  await db.insert(stores).values({
    id: "contact-s1",
    merchantId: "contact-m1",
    whatsappE164: "+2348000000000",
    slug: "contact-store",
    title: "Contact Store",
    status: "published",
    rulesAcceptedAt: new Date(),
  });
  await db.insert(products).values({
    id: PRODUCT_ID,
    storeId: "contact-s1",
    slug: "contact-item",
    name: "Ankara Gown",
    priceMinor: 35_000_00,
    status: "published",
  });
  await db.insert(storeChannels).values({
    id: "contact-ch1",
    storeId: "contact-s1",
    kind: "email",
    value: "seller@example.com",
    active: true,
  });
  token = await signEnquiryToken({ productId: PRODUCT_ID, nonce: SHARED_NONCE }, SECRET);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function clear() {
  await db.delete(enquiries);
}

describe("contact normalisation and links", () => {
  it("normalises local Nigerian numbers to E.164 without gating on a name", () => {
    expect(normaliseBuyerContact({ phone: "0803 123 4567", name: "  Ada  " })).toEqual({
      buyerName: "Ada",
      buyerPhone: "+2348031234567",
      buyerNote: null,
    });
    expect(normaliseBuyerContact({ phone: "2348031234567" }).buyerPhone).toBe("+2348031234567");
    expect(normaliseBuyerContact({ phone: "+2348031234567" }).buyerPhone).toBe("+2348031234567");
    expect(normaliseBuyerContact({ phone: "12345" }).buyerPhone).toBeNull();
    expect(hasBuyerContact(normaliseBuyerContact({ phone: "nope" }))).toBe(false);
  });

  it("round-trips optional fields on a tracked link without touching unrelated params", () => {
    const contact = normaliseBuyerContact({
      name: "Ada Obi",
      phone: "08031234567",
      note: "Please call after 2pm",
    });
    const href = withBuyerContact(`/go/whatsapp/${token}?n=abcdefgh&variant=red`, contact);
    expect(href).toContain("n=abcdefgh");
    expect(href).toContain("variant=red");
    expect(buyerContactFromUrl(`https://bizz.name.ng${href}`)).toEqual(contact);
    expect(
      withBuyerContact(`/go/whatsapp/${token}`, {
        ...contact,
        buyerPhone: null,
        buyerName: null,
        buyerNote: null,
      }),
    ).toBe(`/go/whatsapp/${token}`);
  });

  it("builds dialable follow-up links only when there is a number", () => {
    expect(buyerReplyLinks(null)).toEqual({ callUrl: null, whatsappUrl: null });
    const links = buyerReplyLinks("+2348031234567", "Ankara Gown");
    expect(links.callUrl).toBe("tel:+2348031234567");
    expect(links.whatsappUrl).toContain("https://wa.me/2348031234567");
    expect(decodeURIComponent(links.whatsappUrl ?? "")).toContain("Ankara Gown");
  });
});

describe("capture on the tracked handoff", () => {
  it("stores the buyer's contact on a WhatsApp enquiry and surfaces it in the inbox", async () => {
    await clear();
    const url = `https://bizz.name.ng${withBuyerContact(
      `/go/whatsapp/${token}?n=nonce-w1-long`,
      normaliseBuyerContact({ name: "Ada", phone: "08031234567", note: "Call me" }),
    )}`;
    const response = await openWhatsAppChat(db, new Request(url), token, SECRET, () => {});
    expect(response.status).toBe(302);

    const [row] = await db.select().from(enquiries);
    expect(row?.buyerName).toBe("Ada");
    expect(row?.buyerPhone).toBe("+2348031234567");
    expect(row?.buyerNote).toBe("Call me");
    expect(row?.customerId).toBeTruthy();

    const inbox = await listVendorRequests(db, "contact-owner");
    expect(inbox).toHaveLength(1);
    expect(inbox[0]?.buyerPhone).toBe("+2348031234567");
    expect(inbox[0]?.buyerCallUrl).toBe("tel:+2348031234567");
    expect(inbox[0]?.buyerWhatsappUrl).toContain("wa.me/2348031234567");
    expect(inbox[0]?.buyerNote).toBe("Call me");
  });

  it("still redirects with null contact when the buyer leaves nothing", async () => {
    await clear();
    const response = await openWhatsAppChat(
      db,
      new Request(`https://bizz.name.ng/go/whatsapp/${token}?n=nonce-w2-long`),
      token,
      SECRET,
      () => {},
    );
    expect(response.status).toBe(302);
    const [row] = await db.select().from(enquiries);
    expect(row?.buyerPhone).toBeNull();
    expect(row?.buyerName).toBeNull();
    expect(row?.buyerNote).toBeNull();
  });

  it("captures contact on the non-WhatsApp chat channels too", async () => {
    await clear();
    const url = `https://bizz.name.ng${withBuyerContact(
      `/go/email/${token}?n=nonce-e1-long`,
      normaliseBuyerContact({ phone: "08091234567" }),
    )}`;
    const result = await resolveChannelRedirect(
      db,
      {
        token,
        secret: SECRET,
        origin: "https://bizz.name.ng",
        referrerHost: null,
        count: true,
        clickNonce: "nonce-e1-long",
        contact: buyerContactFromUrl(url),
      },
      "email",
    );
    expect(result.counted).toBe(true);
    const [row] = await db.select().from(enquiries);
    expect(row?.channel).toBe("email");
    expect(row?.buyerPhone).toBe("+2348091234567");
  });
});

describe("post-click and seller-side recovery", () => {
  it("attaches a number to an existing enquiry without creating a new lead", async () => {
    await clear();
    await openWhatsAppChat(
      db,
      new Request(`https://bizz.name.ng/go/whatsapp/${token}?n=nonce-p1-long`),
      token,
      SECRET,
      () => {},
    );
    const result = await captureEnquiryContact(db, {
      token,
      secret: SECRET,
      clickNonce: "nonce-p1-long",
      channel: "whatsapp",
      phone: "08031234567",
      name: "Ada",
    });
    expect(result.saved).toBe(true);
    expect((await db.select().from(enquiries)).length).toBe(1);
    const [row] = await db.select().from(enquiries);
    expect(row?.buyerPhone).toBe("+2348031234567");
    expect(row?.buyerName).toBe("Ada");

    // A different nonce has no enquiry to attach to and must not invent one.
    const orphan = await captureEnquiryContact(db, {
      token,
      secret: SECRET,
      clickNonce: "nonce-unknown",
      channel: "whatsapp",
      phone: "08031234567",
    });
    expect(orphan.saved).toBe(false);
    expect((await db.select().from(enquiries)).length).toBe(1);
  });

  it("lets the owner save a number from the chat, but not somebody else", async () => {
    await clear();
    await openWhatsAppChat(
      db,
      new Request(`https://bizz.name.ng/go/whatsapp/${token}?n=nonce-s1-long`),
      token,
      SECRET,
      () => {},
    );
    const [row] = await db.select().from(enquiries);
    const stranger = await saveEnquiryBuyerContact(db, {
      userId: "contact-stranger",
      enquiryId: row!.id,
      phone: "08031234567",
    });
    expect(stranger.saved).toBe(false);

    const owner = await saveEnquiryBuyerContact(db, {
      userId: "contact-owner",
      enquiryId: row!.id,
      phone: "08031234567",
      name: "Ada",
    });
    expect(owner).toEqual({ saved: true, buyerPhone: "+2348031234567" });
    const [updated] = await db.select().from(enquiries).where(eq(enquiries.id, row!.id));
    expect(updated?.buyerPhone).toBe("+2348031234567");
    expect(updated?.customerId).toBeTruthy();
  });
});
