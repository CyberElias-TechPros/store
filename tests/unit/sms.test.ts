import { describe, expect, it, vi } from "vitest";
import {
  hasSmsSender,
  renderEnquiryAlert,
  smsParts,
  smsSender,
  termiiSender,
} from "~/modules/notifications/sms";

/**
 * SMS behind the `sms_alerts` flag.
 *
 * AGENTS.md §4 says "Never SMS". That was a correct reading of the product, and
 * the owner has since asked for the switch instead — so these pin the two rules
 * the fence was protecting, which survive the flag: a message is a cost, and a
 * message is a record.
 */

describe("hasSmsSender and smsSender", () => {
  it("needs both a key and a sender id", () => {
    expect(hasSmsSender({})).toBe(false);
    expect(hasSmsSender({ TERMII_API_KEY: "k" })).toBe(false);
    expect(hasSmsSender({ TERMII_SENDER_ID: "BIZZ" })).toBe(false);
    expect(hasSmsSender({ TERMII_API_KEY: "k", TERMII_SENDER_ID: "BIZZ" })).toBe(true);
  });

  it("treats whitespace as absent, so a stray space is not a credential", () => {
    expect(hasSmsSender({ TERMII_API_KEY: "   ", TERMII_SENDER_ID: "  " })).toBe(false);
  });

  it("returns null rather than a sender that silently drops", () => {
    // The caller checks once. A null means "the switch is on but nothing can be
    // delivered", which the admin page reports honestly — a fake success would
    // be a vendor waiting for a text that never comes.
    expect(smsSender({})).toBeNull();
    expect(smsSender({ TERMII_API_KEY: "k" })).toBeNull();
    expect(smsSender({ TERMII_API_KEY: "k", TERMII_SENDER_ID: "BIZZ" })).not.toBeNull();
  });
});

describe("termiiSender", () => {
  it("posts the shape Termii documents and reports acceptance", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const sender = termiiSender("key-1", "BIZZ");
      expect(sender.name).toBe("termii");
      await expect(sender.send({ to: "+2348000000000", text: "Hello" })).resolves.toBe(true);
      const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(call[0]).toBe("https://api.ng.termii.com/api/sms/send");
      const body = JSON.parse(String(call[1].body));
      expect(body).toMatchObject({
        api_key: "key-1",
        to: "+2348000000000",
        from: "BIZZ",
        sms: "Hello",
        type: "plain",
        channel: "generic",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reports a rejection as false rather than throwing", async () => {
    // A failed SMS must never break the enquiry that triggered it: the in-app
    // row is the durable record, and the SMS is best effort.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 400 })),
    );
    try {
      const sender = termiiSender("key-1", "BIZZ");
      await expect(sender.send({ to: "+2348000000000", text: "Hello" })).resolves.toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reports a network failure as false rather than throwing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    try {
      const sender = termiiSender("key-1", "BIZZ");
      await expect(sender.send({ to: "+2348000000000", text: "Hello" })).resolves.toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("smsParts", () => {
  it("counts the way a provider bills, not the way a reader counts", () => {
    expect(smsParts("")).toBe(0);
    expect(smsParts("x".repeat(160))).toBe(1);
    expect(smsParts("x".repeat(161))).toBe(2);
    expect(smsParts("x".repeat(306))).toBe(2);
    expect(smsParts("x".repeat(307))).toBe(3);
  });
});

describe("renderEnquiryAlert", () => {
  it("carries the vendor, the product and the link, and nothing else", () => {
    const text = renderEnquiryAlert({
      vendorName: "Ada's Store",
      productName: "Ankara tote",
      url: "https://bizz.name.ng/dashboard/requests",
    });
    expect(text).toContain("Ada's Store");
    expect(text).toContain("Ankara tote");
    expect(text).toContain("https://bizz.name.ng/dashboard/requests");
  });

  it("fits one SMS part for a realistic alert", () => {
    // A two-part SMS costs twice, and an alert is worth one.
    const text = renderEnquiryAlert({
      vendorName: "Ada's Store",
      productName: "Ankara tote bag",
      url: "https://bizz.name.ng/dashboard/requests",
    });
    expect(smsParts(text)).toBe(1);
  });
});
