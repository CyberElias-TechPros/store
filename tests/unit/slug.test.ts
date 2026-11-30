import { describe, expect, it } from "vitest";
import { dedupeSlug, slugify } from "~/lib/domain/slug";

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
