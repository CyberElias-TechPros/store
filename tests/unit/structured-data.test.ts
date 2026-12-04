import { describe, expect, it } from "vitest";
import { breadcrumbJsonLd, siteMeta, speakableJsonLd } from "~/modules/seo/meta";
import { buildRobotsTxt, TRAINING_ONLY_AGENTS } from "~/modules/seo/sitemap";

const ORIGIN = "https://bizz.name.ng";

/**
 * Rich results fail silently: the page renders, the JSON is syntactically valid,
 * and the enhancement simply never appears. These pin the contract Google's
 * documentation actually requires — the properties whose absence is not an error
 * anywhere a human would notice.
 */

describe("site meta", () => {
  it("absolutises the share image, because og:image must not be relative", () => {
    const tags = siteMeta({ origin: ORIGIN });
    const ogImage = tags.find((t) => "property" in t && t.property === "og:image");
    expect(ogImage).toBeDefined();
    expect((ogImage as { content: string }).content).toMatch(/^https:\/\//);
  });

  it("keeps a caller-supplied image instead of adding a second one", () => {
    // React Router does not de-duplicate meta tags, and two og:image entries
    // make the scraper pick whichever it sees first.
    const tags = siteMeta({ origin: ORIGIN, image: `${ORIGIN}/media/products/x.webp` });
    expect(tags.filter((t) => "property" in t && t.property === "og:image")).toHaveLength(1);
  });

  it("declares the language and an image alt with the card", () => {
    const tags = siteMeta({ origin: ORIGIN });
    const names = tags.map((t) => ("name" in t ? t.name : undefined));
    expect(names).toContain("content-language");
    expect(names).toContain("twitter:image:alt");
    expect(names).toContain("twitter:card");
  });
});

describe("breadcrumb structured data", () => {
  it("numbers positions from 1, contiguously", () => {
    const ld = breadcrumbJsonLd([
      ["Home", `${ORIGIN}/`],
      ["Shop", `${ORIGIN}/store/shop`],
      ["Item", `${ORIGIN}/product/item`],
    ]);
    expect(ld["@type"]).toBe("BreadcrumbList");
    expect(ld.itemListElement.map((i) => i.position)).toEqual([1, 2, 3]);
  });

  it("uses absolute item URLs", () => {
    const ld = breadcrumbJsonLd([["Home", `${ORIGIN}/`]]);
    expect(ld.itemListElement[0]!.item).toMatch(/^https:\/\//);
  });
});

describe("speakable", () => {
  it("carries both a URL and at least one selector", () => {
    const ld = speakableJsonLd({
      url: `${ORIGIN}/product/x`,
      name: "Barakuda",
      cssSelectors: ["h1"],
    });
    expect(ld["@type"]).toBe("WebPage");
    // An empty selector list is a speakable block that speaks nothing, which is
    // worse than no block: it reads as "this page opted in and has no content".
    expect(ld.speakable.cssSelector.length).toBeGreaterThan(0);
  });
});

describe("robots.txt AI policy", () => {
  const txt = buildRobotsTxt(ORIGIN, ["/sitemap.xml"]);
  const groupFor = (agent: string) => {
    const lines = txt.split("\n");
    const start = lines.findIndex((l) => l === `User-agent: ${agent}`);
    if (start === -1) return null;
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => l === "");
    return rest.slice(0, end === -1 ? undefined : end);
  };

  it("allows answer/grounding agents to read the catalogue", () => {
    for (const agent of ["OAI-SearchBot", "PerplexityBot", "Claude-User", "ChatGPT-User"]) {
      const group = groupFor(agent);
      expect(group, `${agent} should have a group`).not.toBeNull();
      expect(group).toContain("Allow: /");
    }
  });

  it("repeats the private paths in every named group", () => {
    // A crawler that matches a user-agent group uses ONLY that group, so a named
    // agent without the Disallow lines would be free to crawl /dashboard.
    for (const agent of ["Google-Extended", "OAI-SearchBot", "PerplexityBot"]) {
      const group = groupFor(agent);
      expect(group, agent).toContain("Disallow: /dashboard");
      expect(group, agent).toContain("Disallow: /api/");
    }
  });

  it("never allows a private path anywhere in the file", () => {
    expect(txt).not.toMatch(/^Allow: \/(dashboard|api\/|login)/m);
  });

  it("does not block training agents itself, because Cloudflare already does", () => {
    // Cloudflare's managed robots prepends Disallow blocks that appear first and
    // win by specificity. Writing them here too would make the file contradict
    // itself the moment the Cloudflare toggle changes.
    for (const agent of TRAINING_ONLY_AGENTS) {
      expect(groupFor(agent)).toBeNull();
    }
  });

  it("points at the sitemaps and the LLM summary", () => {
    expect(txt).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
    expect(txt).toContain("/llms.txt");
  });
});
