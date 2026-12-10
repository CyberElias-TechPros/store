import { describe, expect, it } from "vitest";
import {
  buildRobotsTxt,
  buildSitemapIndex,
  buildUrlSet,
  escapeXml,
  sitemapDay,
} from "~/modules/seo/sitemap";

const ORIGIN = "https://store.example";

describe("escapeXml", () => {
  it("escapes every character that would break the document", () => {
    // One raw ampersand makes the whole sitemap a parse error, and Google then
    // drops every URL in it — not just the offending one.
    expect(escapeXml("Bags & More")).toBe("Bags &amp; More");
    expect(escapeXml('<script>"x"</script>')).toBe("&lt;script&gt;&quot;x&quot;&lt;/script&gt;");
    expect(escapeXml("Ada's tote")).toBe("Ada&apos;s tote");
  });

  it("escapes exactly once, whatever the input already contains", () => {
    // Input that looks pre-escaped is still just text: the & must be escaped,
    // or a crawler sees an undeclared entity.
    expect(escapeXml("&amp;")).toBe("&amp;amp;");
    expect(escapeXml("plain")).toBe("plain");
  });
});

describe("sitemapDay", () => {
  it("reduces a timestamp to a UTC date", () => {
    expect(sitemapDay(new Date("2026-03-04T23:30:00Z"))).toBe("2026-03-04");
  });

  it("accepts epoch millis, which is what a raw SQL projection returns", () => {
    // A sql<> projection bypasses drizzle's timestamp mapping, so the sitemap
    // services hand over numbers. Silently rendering "Invalid Date" would drop
    // the lastmod from every product URL.
    expect(sitemapDay(Date.parse("2026-03-04T10:00:00Z"))).toBe("2026-03-04");
    expect(sitemapDay(0)).toBe("1970-01-01");
  });

  it("accepts date strings and rejects junk", () => {
    expect(sitemapDay("2026-03-04T01:00:00Z")).toBe("2026-03-04");
    expect(sitemapDay("not a date")).toBeUndefined();
    expect(sitemapDay(null)).toBeUndefined();
    expect(sitemapDay(undefined)).toBeUndefined();
  });
});

describe("buildUrlSet", () => {
  it("emits a valid urlset with absolute URLs", () => {
    const xml = buildUrlSet(ORIGIN, [
      {
        loc: "/product/leather-tote",
        lastmod: new Date("2026-03-04T10:00:00Z"),
        priority: 0.9,
        changefreq: "weekly",
      },
    ]);
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"');
    expect(xml).toContain("<loc>https://store.example/product/leather-tote</loc>");
    expect(xml).toContain("<lastmod>2026-03-04</lastmod>");
    expect(xml).toContain("<priority>0.9</priority>");
    expect(xml).toContain("<changefreq>weekly</changefreq>");
  });

  it("escapes vendor-supplied names that appear in URLs", () => {
    const xml = buildUrlSet(ORIGIN, [{ loc: "/product/bags-&-more" }]);
    expect(xml).toContain("/product/bags-&amp;-more");
    expect(xml).not.toContain("bags-&-more");
  });

  it("omits optional elements rather than emitting empty tags", () => {
    const xml = buildUrlSet(ORIGIN, [{ loc: "/" }]);
    expect(xml).not.toContain("<lastmod>");
    expect(xml).not.toContain("<priority>");
  });

  it("normalises a trailing slash on the origin", () => {
    expect(buildUrlSet(`${ORIGIN}/`, [{ loc: "/" }])).toContain(
      "<loc>https://store.example/</loc>",
    );
  });

  it("produces a well-formed but invalid document for an empty catalogue", () => {
    // Well-formed XML, but *not* a valid sitemap: the schema requires at least
    // one <url>, and Search Console reports an empty <urlset> as "1 error,
    // 0 discovered URLs" rather than as an empty success. That is why the
    // routes answer 404 (see emptySitemapResponse) instead of calling this with
    // no entries — the assertion documents the reason, not a desired outcome.
    const xml = buildUrlSet(ORIGIN, []);
    expect(xml).toContain("<urlset");
    expect(xml).toContain("</urlset>");
    expect(xml).not.toContain("<url>");
  });
});

describe("buildSitemapIndex", () => {
  it("lists child sitemaps, not URLs", () => {
    const xml = buildSitemapIndex(ORIGIN, [
      { loc: "/sitemap-products.xml", lastmod: new Date("2026-03-04T10:00:00Z") },
      { loc: "/sitemap-stores.xml" },
    ]);
    expect(xml).toContain("<sitemapindex");
    expect(xml).toContain("<sitemap>");
    expect(xml).toContain("<loc>https://store.example/sitemap-products.xml</loc>");
    expect(xml).toContain("<lastmod>2026-03-04</lastmod>");
    expect(xml).not.toContain("<url>");
  });
});

describe("buildRobotsTxt", () => {
  it("allows crawling and points at every sitemap", () => {
    const txt = buildRobotsTxt(ORIGIN, ["/sitemap.xml", "/sitemap-products.xml"]);
    expect(txt).toContain("User-agent: *");
    expect(txt).toContain("Allow: /");
    expect(txt).toContain("Sitemap: https://store.example/sitemap.xml");
    expect(txt).toContain("Sitemap: https://store.example/sitemap-products.xml");
  });

  it("blocks the spaces that would waste crawl budget or leak auth", () => {
    const txt = buildRobotsTxt(ORIGIN, []);
    expect(txt).toContain("Disallow: /dashboard");
    expect(txt).toContain("Disallow: /api/");
    // /go/ mints a fresh token per render: an unbounded URL space that also
    // looks like engagement to a crawler.
    expect(txt).toContain("Disallow: /go/");
    expect(txt).toContain("Disallow: /healthz");
  });

  it("allows the sign-in page through and lets its noindex do the work", () => {
    // robots.txt is for spaces a crawler must not fetch, not for pages that
    // merely should not rank. `/login` carries `noindex,nofollow`; blocking it
    // here as well only hid that tag from Google and made Search Console report
    // a robots block that looked like a broken sitemap. Every other shopper-facing
    // path must stay crawlable for the same reason: if this file ever blocks one,
    // it disappears from the index silently.
    const txt = buildRobotsTxt(ORIGIN, []);
    expect(txt).not.toContain("Disallow: /login");
    for (const path of [
      "/",
      "/product/",
      "/store/",
      "/category/",
      "/city/",
      "/requests",
      "/guides",
    ]) {
      expect(txt).not.toContain(`Disallow: ${path}\n`);
    }
  });
});
