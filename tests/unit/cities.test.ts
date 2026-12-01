import { describe, expect, it } from "vitest";
import { findCityBySlug } from "~/modules/storefront/cities";
import type { CitySummary } from "~/modules/storefront/cities";

const cities: CitySummary[] = [
  { city: "Lagos", slug: "lagos", storeCount: 8, productCount: 42 },
  { city: "Abuja", slug: "abuja", storeCount: 2, productCount: 5 },
];

describe("findCityBySlug", () => {
  it("resolves a known city", () => {
    expect(findCityBySlug(cities, "lagos")?.productCount).toBe(42);
  });

  it("tolerates the casing and spacing a typed URL arrives with", () => {
    expect(findCityBySlug(cities, "LAGOS")?.slug).toBe("lagos");
    expect(findCityBySlug(cities, " abuja ")?.slug).toBe("abuja");
  });

  it("returns null for a city with nothing published, so the route 404s", () => {
    // A city page with no products is thin content; 404 is the honest answer.
    expect(findCityBySlug(cities, "kano")).toBeNull();
    expect(findCityBySlug(cities, "")).toBeNull();
    expect(findCityBySlug([], "lagos")).toBeNull();
  });

  it("does not match a prefix of a real city", () => {
    expect(findCityBySlug(cities, "lag")).toBeNull();
    expect(findCityBySlug(cities, "lagos-island")).toBeNull();
  });
});
