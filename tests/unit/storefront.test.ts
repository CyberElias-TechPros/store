import { describe, expect, it } from "vitest";
import { isBot, referrerHost, shouldCountView } from "~/modules/storefront/analytics";
import {
  buildSearchPattern,
  escapeLikePattern,
  normalizeCityFilter,
} from "~/modules/storefront/search";
import { timeAgo } from "~/lib/domain/time";

const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 12; SM-A135F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";

describe("isBot", () => {
  it("passes real mobile browsers", () => {
    expect(isBot(CHROME_ANDROID)).toBe(false);
    expect(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe(false);
  });

  it("flags crawlers, previews and HTTP clients", () => {
    for (const ua of [
      "Googlebot/2.1 (+http://www.google.com/bot.html)",
      "facebookexternalhit/1.1",
      "WhatsApp/2.23.20",
      "curl/8.4.0",
      "python-requests/2.31",
      "Lighthouse",
    ]) {
      expect(isBot(ua)).toBe(true);
    }
  });

  it("treats a missing UA as human (old clients)", () => {
    expect(isBot(null)).toBe(false);
    expect(isBot(undefined)).toBe(false);
  });
});

describe("shouldCountView", () => {
  it("counts a real document navigation", () => {
    expect(shouldCountView({ userAgent: CHROME_ANDROID, secFetchDest: "document" })).toBe(true);
  });

  it("does not count router data loads or prefetches", () => {
    expect(shouldCountView({ userAgent: CHROME_ANDROID, secFetchDest: "empty" })).toBe(false);
  });

  it("does not count crawlers or link previews even on document requests", () => {
    expect(shouldCountView({ userAgent: "Googlebot/2.1", secFetchDest: "document" })).toBe(false);
    expect(shouldCountView({ userAgent: "WhatsApp/2.23", secFetchDest: "document" })).toBe(false);
  });

  it("counts clients that send no Sec-Fetch headers", () => {
    expect(shouldCountView({ userAgent: CHROME_ANDROID, secFetchDest: null })).toBe(true);
  });
});

describe("referrerHost", () => {
  it("extracts the hostname", () => {
    expect(referrerHost("https://web.whatsapp.com/product/abc")).toBe("web.whatsapp.com");
    expect(referrerHost("https://www.google.com/search?q=x")).toBe("www.google.com");
  });

  it("returns null for direct visits and junk", () => {
    expect(referrerHost(null)).toBeNull();
    expect(referrerHost("")).toBeNull();
    expect(referrerHost("not a url")).toBeNull();
  });
});

describe("search patterns", () => {
  it("escapes LIKE wildcards so input cannot widen its own match", () => {
    expect(escapeLikePattern("100%")).toBe("100\\%");
    expect(escapeLikePattern("a_b")).toBe("a\\_b");
    expect(escapeLikePattern("a\\b")).toBe("a\\\\b");
  });

  it("wraps a query as a substring pattern", () => {
    expect(buildSearchPattern("tote")).toBe("%tote%");
    expect(buildSearchPattern("  tote  ")).toBe("%tote%");
  });

  it("returns null for a blank query (no filter)", () => {
    expect(buildSearchPattern("")).toBeNull();
    expect(buildSearchPattern("   ")).toBeNull();
  });

  it("normalises city filters", () => {
    expect(normalizeCityFilter("  Lagos ")).toBe("Lagos");
    expect(normalizeCityFilter("")).toBeNull();
    expect(normalizeCityFilter(null)).toBeNull();
  });
});

describe("timeAgo", () => {
  const now = new Date("2026-11-30T12:00:00.000Z");
  const minutesAgo = (n: number) => new Date(now.getTime() - n * 60_000);

  it("collapses near-zero deltas", () => {
    expect(timeAgo(now, now)).toBe("just now");
  });

  it("formats seconds, minutes, hours and days", () => {
    expect(timeAgo(minutesAgo(0.5), now)).toBe("30s ago");
    expect(timeAgo(minutesAgo(5), now)).toBe("5m ago");
    expect(timeAgo(minutesAgo(90), now)).toBe("2h ago");
    // Hours are only shown below 24h; past that it rolls up to days.
    expect(timeAgo(minutesAgo(60 * 23), now)).toBe("23h ago");
    expect(timeAgo(minutesAgo(60 * 26), now)).toBe("1d ago");
    expect(timeAgo(minutesAgo(60 * 48), now)).toBe("2d ago");
  });

  it("falls back to a date past a month", () => {
    expect(timeAgo(minutesAgo(60 * 24 * 40), now)).toMatch(/Oct|Nov|\d{4}/);
  });

  it("accepts ISO strings (serialised loader data)", () => {
    expect(timeAgo(minutesAgo(5).toISOString(), now)).toBe("5m ago");
  });
});
