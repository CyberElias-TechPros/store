import { describe, expect, it } from "vitest";
import { dedupeSlug, slugPrefixRange, slugify } from "~/lib/domain/slug";

describe("slugify", () => {
  it("slugifies a basic product name", () => {
    expect(slugify("Ladies Leather Handbag!")).toBe("ladies-leather-handbag");
  });

  it("collapses punctuation and whitespace", () => {
    expect(slugify("  HP  Laptop // 15-inch  ")).toBe("hp-laptop-15-inch");
  });

  it("strips diacritics", () => {
    expect(slugify("Àṣà Décor")).toBe("asa-decor");
  });

  it("drops apostrophes", () => {
    expect(slugify("Ada's Beads")).toBe("adas-beads");
  });

  it("returns empty string for slug-less input", () => {
    expect(slugify("!!!")).toBe("");
  });

  it("caps length at 80 chars without trailing hyphen", () => {
    const slug = slugify("a".repeat(100) + " end");
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug.endsWith("-")).toBe(false);
  });
});

describe("dedupeSlug", () => {
  it("keeps a free slug", () => {
    expect(dedupeSlug("bags", () => false)).toBe("bags");
  });

  it("appends the first free numeric suffix", () => {
    const taken = new Set(["bags", "bags-2", "bags-3"]);
    expect(dedupeSlug("bags", (s) => taken.has(s))).toBe("bags-4");
  });
});

describe("slugPrefixRange", () => {
  it("brackets the base with the two adjacent ASCII characters", () => {
    expect(slugPrefixRange("bags")).toEqual({ gte: "bags-", lt: "bags." });
  });

  it("covers every suffix dedupeSlug can produce and nothing else", () => {
    const { gte, lt } = slugPrefixRange("tote");
    const within = (slug: string) => slug >= gte && slug < lt;
    // Exactly the collision set: base-2 … base-1000.
    expect(within("tote-2")).toBe(true);
    expect(within("tote-1000")).toBe(true);
    // Neighbours that must NOT be swept up.
    expect(within("tote")).toBe(false); // the base itself is matched by `=`
    expect(within("totes")).toBe(false);
    expect(within("totes-2")).toBe(false);
    expect(within("tot")).toBe(false);
    expect(within("tote_2")).toBe(false); // `_` is 0x5F, past the upper bound
  });

  it("still works for the longest slug slugify can emit", () => {
    // This is the regression: `LIKE 'base-%'` made D1 throw
    // "LIKE or GLOB pattern too complex" from ~49 characters, and slugify
    // allows 80 — so long product names 500ed POST /api/v1/products.
    const base = slugify(
      "Handmade Genuine Nigerian Leather Tote Bag With Ankara Lining And Brass Buckle",
    );
    expect(base.length).toBeGreaterThan(49);
    expect(base.length).toBeLessThanOrEqual(80);
    const { gte, lt } = slugPrefixRange(base);
    expect(gte.startsWith(`${base}-`)).toBe(true);
    expect(`${base}-7` >= gte && `${base}-7` < lt).toBe(true);
  });
});
