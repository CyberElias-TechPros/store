import { describe, expect, it } from "vitest";
import {
  buildFtsMatch,
  buildSearchHref,
  defaultSortFor,
  hasActiveFilters,
  parseCategoryFilter,
  parsePage,
  parsePriceBound,
  parseSearchFilters,
  parseSort,
  SEARCH_PAGE_SIZE,
} from "~/modules/search/query";

describe("buildFtsMatch — the FTS5 injection boundary", () => {
  it("ANDs prefix-matched terms", () => {
    expect(buildFtsMatch("ankara bag")).toBe('"ankara"* "bag"*');
  });

  it("prefix-matches so a partial word still finds the product", () => {
    // A shopper who types "ankara go" is looking for "Ankara Gown".
    expect(buildFtsMatch("ankara go")).toBe('"ankara"* "go"*');
  });

  it("matches single characters exactly rather than as a prefix", () => {
    // "a"* would match nearly every row in the catalogue.
    expect(buildFtsMatch("a bag")).toBe('"a" "bag"*');
  });

  it("strips FTS5 operators instead of passing them through", () => {
    // "a" and "b" are single characters, so they are matched exactly.
    expect(buildFtsMatch("NEAR(a b)")).toBe('"near"* "a" "b"');
    expect(buildFtsMatch("name:ankara")).toBe('"name"* "ankara"*');
    expect(buildFtsMatch("^boost -exclude")).toBe('"boost"* "exclude"*');
    expect(buildFtsMatch("ankara*")).toBe('"ankara"*');
  });

  it("cannot be broken out of its quotes", () => {
    // The classic escape attempt: close the quote, inject an operator.
    const match = buildFtsMatch('a" OR "b');
    // 1-char tokens are exact matches, so neither "a" nor "b" carries a star.
    expect(match).toBe('"a" "or"* "b"');
    expect(match).not.toContain('""');
  });

  it("drops punctuation-only queries so they browse instead of erroring", () => {
    // An empty MATCH expression is a SQLite syntax error, i.e. a 500 on a
    // search box. Returning null lets the route show the whole catalogue.
    expect(buildFtsMatch("!!!")).toBeNull();
    expect(buildFtsMatch("*")).toBeNull();
    expect(buildFtsMatch("")).toBeNull();
    expect(buildFtsMatch(null)).toBeNull();
    expect(buildFtsMatch(undefined)).toBeNull();
    expect(buildFtsMatch("   ")).toBeNull();
  });

  it("folds diacritics so accents do not change the result", () => {
    expect(buildFtsMatch("Àdìre")).toBe('"adire"*');
  });

  it("bounds the query: at most 12 terms, 40 characters each", () => {
    const many = Array.from({ length: 40 }, (_, i) => `term${i}`).join(" ");
    expect(buildFtsMatch(many)?.split(" ")).toHaveLength(12);

    const long = "a".repeat(200);
    expect(buildFtsMatch(long)).toBe(`"${"a".repeat(40)}"*`);
  });

  it("keeps digits, which matter for model numbers", () => {
    expect(buildFtsMatch("iphone 14 pro")).toBe('"iphone"* "14"* "pro"*');
  });
});

describe("parsePriceBound", () => {
  it("converts major units to minor", () => {
    expect(parsePriceBound("1000")).toBe(100000);
    expect(parsePriceBound("18500.5")).toBe(1850050);
  });

  it("accepts the comma grouping vendors type", () => {
    expect(parsePriceBound("35,000")).toBe(3500000);
  });

  it("rejects nonsense rather than silently widening the range", () => {
    expect(parsePriceBound(null)).toBeNull();
    expect(parsePriceBound("")).toBeNull();
    expect(parsePriceBound("abc")).toBeNull();
    expect(parsePriceBound("-500")).toBeNull();
    expect(parsePriceBound("1e9")).toBeNull();
  });

  it("caps absurd bounds", () => {
    expect(parsePriceBound("999999999")).toBe(99999999900);
  });
});

describe("parseCategoryFilter", () => {
  it("accepts slug-shaped values", () => {
    expect(parseCategoryFilter("Bags-Handbags")).toBe("bags-handbags");
  });

  it("rejects anything that is not a slug", () => {
    expect(parseCategoryFilter("a' OR 1=1--")).toBeNull();
    expect(parseCategoryFilter("../etc")).toBeNull();
    expect(parseCategoryFilter("")).toBeNull();
    expect(parseCategoryFilter(null)).toBeNull();
  });
});

describe("parseSearchFilters", () => {
  it("parses a fully-specified query string", () => {
    const filters = parseSearchFilters(
      new URLSearchParams(
        "q=ankara&category=bags&city=Lagos&in_stock=1&min=1000&max=50000&sort=price_asc&page=3",
      ),
    );
    expect(filters).toEqual({
      q: "ankara",
      fts: '"ankara"*',
      category: "bags",
      group: null,
      city: "Lagos",

      near: null,
      state: null,
      country: null,
      inStockOnly: true,
      minPriceMinor: 100000,
      maxPriceMinor: 5000000,
      condition: null,
      payOnDeliveryOnly: false,
      dealsOnly: false,
      sort: "price_asc",
      page: 3,
    });
  });

  it("reads the deals filter from the same three spellings as the others", () => {
    expect(parseSearchFilters(new URLSearchParams("deals=1")).dealsOnly).toBe(true);
    expect(parseSearchFilters(new URLSearchParams("deals=true")).dealsOnly).toBe(true);
    expect(parseSearchFilters(new URLSearchParams("deals=on")).dealsOnly).toBe(true);
    expect(parseSearchFilters(new URLSearchParams("deals=0")).dealsOnly).toBe(false);
    expect(parseSearchFilters(new URLSearchParams("")).dealsOnly).toBe(false);
  });

  it("carries the deals filter through a search link and counts it as active", () => {
    const filters = parseSearchFilters(new URLSearchParams("deals=1"));
    expect(hasActiveFilters(filters)).toBe(true);
    expect(buildSearchHref({ dealsOnly: true })).toBe("/search?deals=1");
    // Turning it off drops the parameter rather than leaving a `deals=0` behind.
    expect(buildSearchHref({ dealsOnly: false })).toBe("/search");
  });

  it("accepts a market group only when it is one of ours", () => {
    expect(parseSearchFilters(new URLSearchParams("group=jobs")).group).toBe("jobs");
    expect(parseSearchFilters(new URLSearchParams("group=vehicles")).group).toBe("vehicles");
    expect(parseSearchFilters(new URLSearchParams("group=weapons")).group).toBeNull();
    expect(parseSearchFilters(new URLSearchParams("group=a' OR 1=1--")).group).toBeNull();
  });

  it("defaults to relevance with a query and newest without one", () => {
    expect(parseSearchFilters(new URLSearchParams("q=tote")).sort).toBe("relevance");
    expect(parseSearchFilters(new URLSearchParams("")).sort).toBe("newest");
  });

  it("swaps a reversed price range instead of returning nothing", () => {
    const filters = parseSearchFilters(new URLSearchParams("min=50000&max=1000"));
    expect(filters.minPriceMinor).toBe(100000);
    expect(filters.maxPriceMinor).toBe(5000000);
  });

  it("accepts the checkbox spellings a browser might send", () => {
    for (const value of ["1", "true", "on"]) {
      expect(parseSearchFilters(new URLSearchParams(`in_stock=${value}`)).inStockOnly).toBe(true);
    }
    expect(parseSearchFilters(new URLSearchParams("in_stock=0")).inStockOnly).toBe(false);
  });

  it("clamps the page number", () => {
    expect(parsePage("0")).toBe(1);
    expect(parsePage("-4")).toBe(1);
    expect(parsePage("abc")).toBe(1);
    expect(parsePage(null)).toBe(1);
    expect(parsePage("999999")).toBe(1000);
  });
});

describe("parseSort", () => {
  it("rejects unknown sorts, so ORDER BY only ever sees whitelisted SQL", () => {
    expect(parseSort("price_asc; DROP TABLE products", true)).toBe("relevance");
    expect(parseSort("views", false)).toBe("newest");
  });

  it("agrees with defaultSortFor", () => {
    expect(parseSort(null, true)).toBe(defaultSortFor("tote"));
    expect(parseSort(null, false)).toBe(defaultSortFor(null));
  });
});

describe("buildSearchHref", () => {
  it("omits empty values and page 1", () => {
    expect(buildSearchHref({ q: "tote", page: 1 })).toBe("/search?q=tote");
    expect(buildSearchHref({})).toBe("/search");
  });

  it("omits the sort only when it is the default for the query", () => {
    // With a query the default is relevance, so an explicit "newest" must be
    // kept or the pagination links would silently re-sort by relevance.
    expect(buildSearchHref({ q: "tote", sort: "newest" })).toBe("/search?q=tote&sort=newest");
    expect(buildSearchHref({ q: "tote", sort: "relevance" })).toBe("/search?q=tote");
    expect(buildSearchHref({ sort: "newest" })).toBe("/search");
    expect(buildSearchHref({ sort: "price_asc" })).toBe("/search?sort=price_asc");
  });

  it("round-trips price bounds to major units", () => {
    expect(buildSearchHref({ minPriceMinor: 100000, maxPriceMinor: 5000000 })).toBe(
      "/search?min=1000&max=50000",
    );
  });

  it("preserves every filter across a page change", () => {
    const href = buildSearchHref({
      q: "tote",
      city: "Lagos",
      inStockOnly: true,
      minPriceMinor: 100000,
      page: 4,
    });
    const roundTripped = parseSearchFilters(new URL(href, "http://x").searchParams);
    expect(roundTripped.q).toBe("tote");
    expect(roundTripped.city).toBe("Lagos");
    expect(roundTripped.inStockOnly).toBe(true);
    expect(roundTripped.minPriceMinor).toBe(100000);
    expect(roundTripped.page).toBe(4);
  });
});

describe("hasActiveFilters", () => {
  const base = parseSearchFilters(new URLSearchParams(""));

  it("is false for a bare /search", () => {
    expect(hasActiveFilters(base)).toBe(false);
  });

  it("is true for each filter on its own", () => {
    expect(hasActiveFilters({ ...base, q: "tote", fts: '"tote"*' })).toBe(true);
    expect(hasActiveFilters({ ...base, category: "bags" })).toBe(true);
    expect(hasActiveFilters({ ...base, city: "Lagos" })).toBe(true);
    expect(hasActiveFilters({ ...base, inStockOnly: true })).toBe(true);
    expect(hasActiveFilters({ ...base, maxPriceMinor: 100 })).toBe(true);
  });

  it("matches the page size the service paginates by", () => {
    expect(SEARCH_PAGE_SIZE).toBe(24);
  });
});
