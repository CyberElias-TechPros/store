import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  looksLikeTypo,
  normaliseSearchTerm,
  SEARCH_TERM_MAX_LENGTH,
  searchZeroHeadline,
  shouldRecordSearch,
  summariseSearchGaps,
  utcDay,
} from "../../src/modules/analytics/search-log";

describe("normaliseSearchTerm", () => {
  it("lowercases, collapses whitespace and trims", () => {
    expect(normaliseSearchTerm("  Titus   FISH \n")).toBe("titus fish");
  });

  it("removes control characters instead of storing them", () => {
    expect(normaliseSearchTerm("bag\u0000\u001f")).toBe("bag");
  });

  it("caps the term so a huge query string cannot reach the database", () => {
    expect(normaliseSearchTerm("a".repeat(500))).toHaveLength(SEARCH_TERM_MAX_LENGTH);
  });
});

describe("shouldRecordSearch", () => {
  it("records a real first-page search", () => {
    expect(shouldRecordSearch({ term: "school bag", page: 1 })).toBe(true);
  });

  it("does not record a keystroke", () => {
    expect(shouldRecordSearch({ term: "a", page: 1 })).toBe(false);
    expect(shouldRecordSearch({ term: "   ", page: 1 })).toBe(false);
  });

  it("does not record page two — scrolling is not demand", () => {
    expect(shouldRecordSearch({ term: "school bag", page: 2 })).toBe(false);
  });
});

describe("utcDay", () => {
  it("buckets by UTC date, so the series cannot straddle midnight", () => {
    expect(utcDay(new Date("2026-12-14T23:59:59.999Z"))).toBe("2026-12-14");
    expect(utcDay(new Date("2026-12-15T00:00:00.000Z"))).toBe("2026-12-15");
  });
});

describe("summariseSearchGaps", () => {
  const rows = [
    { term: "school bag", day: "2026-12-13", resultCount: 0 },
    { term: "school bag", day: "2026-12-14", resultCount: 0 },
    { term: "shoes", day: "2026-12-14", resultCount: 12 },
    { term: "shoes", day: "2026-12-14", resultCount: 0 },
    { term: "  ", day: "2026-12-14", resultCount: 0 },
  ];

  it("counts searches and zero-result searches per term", () => {
    const summary = summariseSearchGaps(rows);
    expect(summary.totalSearches).toBe(4);
    expect(summary.zeroSearches).toBe(3);
    expect(summary.zeroRate).toBe(75);
  });

  it("ranks gaps by how often they found nothing, newest first on a tie", () => {
    const summary = summariseSearchGaps(rows);
    expect(summary.gaps).toEqual([
      { term: "school bag", searches: 2, zeroSearches: 2, lastZeroDay: "2026-12-14" },
      { term: "shoes", searches: 2, zeroSearches: 1, lastZeroDay: "2026-12-14" },
    ]);
  });

  it("keeps the demand list separate from the gap list", () => {
    const summary = summariseSearchGaps(rows);
    expect(summary.terms).toEqual([
      { term: "school bag", searches: 2 },
      { term: "shoes", searches: 2 },
    ]);
  });

  it("is empty and honest when nothing has been searched", () => {
    const summary = summariseSearchGaps([]);
    expect(summary).toEqual({
      totalSearches: 0,
      zeroSearches: 0,
      zeroRate: 0,
      gaps: [],
      terms: [],
    });
    expect(searchZeroHeadline({ days: 7, ...summary })).toContain("No searches recorded");
  });

  it("has no field that could identify a person", () => {
    const summary = summariseSearchGaps(rows);
    expect(Object.keys(summary)).toEqual([
      "totalSearches",
      "zeroSearches",
      "zeroRate",
      "gaps",
      "terms",
    ]);
    expect(Object.keys(summary.gaps[0])).toEqual([
      "term",
      "searches",
      "zeroSearches",
      "lastZeroDay",
    ]);
  });
});

describe("the log cannot become a profile", () => {
  const schema = readFileSync(new URL("../../src/lib/db/schema.ts", import.meta.url), "utf8");
  const migration = readFileSync(
    new URL("../../migrations/0023_search_queries.sql", import.meta.url),
    "utf8",
  );

  it("stores no user, session, IP or cookie column", () => {
    const block = schema.slice(
      schema.indexOf("export const searchQueries"),
      schema.indexOf("export const statsCursors"),
    );
    for (const forbidden of ["user_id", "userId", "session", "ip_", "ipAddress", "cookie"]) {
      expect(block).not.toContain(forbidden);
    }
    // The prose may say "no user column"; the statement itself must not.
    const statement = migration
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n")
      .toLowerCase();
    for (const forbidden of ["user", "session", "ip_", "cookie", "remote_addr"]) {
      expect(statement).not.toContain(forbidden);
    }
  });
});

describe("looksLikeTypo", () => {
  it("recognises a near miss of a term that does return results", () => {
    expect(looksLikeTypo("shose", ["shoes", "bags"])).toBe("shoes");
    expect(looksLikeTypo("fsh", ["fish", "phone"])).toBe("fish");
  });

  it("does not invent a correction for an unrelated word", () => {
    expect(looksLikeTypo("generator", ["shoes", "bags"])).toBeNull();
    expect(looksLikeTypo("shoes", ["shoes"])).toBeNull();
  });
});
