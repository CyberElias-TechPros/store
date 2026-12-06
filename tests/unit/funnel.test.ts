import { describe, expect, it } from "vitest";
import { FUNNEL_MIN_VIEWS, listingFunnel } from "~/modules/products/funnel";

describe("listingFunnel", () => {
  it("says nothing about a listing that is simply new", () => {
    // Three views and no chats is not a broken listing. Rates on tiny numbers
    // are how a dashboard teaches a vendor to distrust dashboards.
    const funnel = listingFunnel({ viewCount: 3, waClicks: 0 });
    expect(funnel.hint).toBeNull();
    expect(funnel.rate).toBe(0);
  });

  it("names the fixable problem when people look and do not chat", () => {
    const funnel = listingFunnel({ viewCount: 120, waClicks: 0 });
    expect(funnel.hint).toContain("photo");
    expect(funnel.rate).toBe(0);
  });

  it("tells a vendor with a working listing to stop rewriting it", () => {
    const funnel = listingFunnel({ viewCount: 100, waClicks: 30 });
    expect(funnel.rate).toBe(30);
    expect(funnel.hint).toContain("converts well");
  });

  it("stays quiet in the middle, where there is no advice worth giving", () => {
    expect(listingFunnel({ viewCount: 100, waClicks: 10 }).hint).toBeNull();
  });

  it("never reports a rate above 100%", () => {
    // The view counter skips bots; the click counter does not care who you are.
    // A vendor whose links are shared widely can genuinely have more clicks
    // than recorded views, and "340%" would look like a bug in their shop.
    const funnel = listingFunnel({ viewCount: 10, waClicks: 30 });
    expect(funnel.rate).toBe(100);
  });

  it("has no rate at all for a listing nobody has seen", () => {
    expect(listingFunnel({ viewCount: 0, waClicks: 0 }).rate).toBeNull();
  });

  it("uses the same floor the products page does", () => {
    // The boundary, from both sides: one view short is silent, at the floor it
    // speaks.
    expect(listingFunnel({ viewCount: FUNNEL_MIN_VIEWS - 1, waClicks: 0 }).hint).toBeNull();
    expect(listingFunnel({ viewCount: FUNNEL_MIN_VIEWS, waClicks: 0 }).hint).not.toBeNull();
  });

  it("treats negative counters as zero rather than as a negative funnel", () => {
    const funnel = listingFunnel({ viewCount: -5, waClicks: -2 });
    expect(funnel.views).toBe(0);
    expect(funnel.chats).toBe(0);
    expect(funnel.rate).toBeNull();
  });
});
