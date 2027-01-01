import { describe, expect, it } from "vitest";
import { canOrderByDistance, coordinatesOf, haversineKm } from "~/modules/locations/distance";
import { parseNear } from "~/modules/search/query";

/**
 * Distance ordering from the buyer's chosen area (docs/jiji-feature-gap-analysis.md #2).
 *
 * The spec's ask was that a buyer in Ajah sees Ikeja vendors *below* the Lekki
 * ones. An ordering is only as good as the number behind it, so the number is
 * checked against distances that are known to be roughly right.
 */

describe("haversineKm", () => {
  it("puts a point at zero distance from itself", () => {
    expect(haversineKm({ lat: 6.5244, lng: 3.3792 }, { lat: 6.5244, lng: 3.3792 })).toBe(0);
  });

  it("is symmetric", () => {
    const a = { lat: 6.5244, lng: 3.3792 };
    const b = { lat: 6.4474, lng: 3.3853 };
    expect(haversineKm(a, b)).toBeCloseTo(haversineKm(b, a), 10);
  });

  it("measures Lagos to Ibadan at roughly 120km", () => {
    // Lagos Island to Ibadan is about 120km by road and a little less as the
    // crow flies. A figure off by a factor of two would mean the radius is
    // wrong, which is the mistake this catches.
    const km = haversineKm({ lat: 6.5244, lng: 3.3792 }, { lat: 7.3775, lng: 3.947 });
    expect(km).toBeGreaterThan(100);
    expect(km).toBeLessThan(130);
  });

  it("measures Lagos to Abuja at roughly 530km", () => {
    const km = haversineKm({ lat: 6.5244, lng: 3.3792 }, { lat: 9.0765, lng: 7.3986 });
    expect(km).toBeGreaterThan(480);
    expect(km).toBeLessThan(560);
  });

  it("orders Ajah nearer to Lekki than to Ikeja, which is the whole feature", () => {
    // Ajah is on the Lekki–Epe corridor; Ikeja is across the lagoon. If this
    // ordering came out the other way the feature would be worse than absent,
    // because it would look like it was working.
    const ajah = { lat: 6.4698, lng: 3.5883 };
    const lekki = { lat: 6.4474, lng: 3.5355 };
    const ikeja = { lat: 6.6018, lng: 3.3515 };
    expect(haversineKm(ajah, lekki)).toBeLessThan(haversineKm(ajah, ikeja));
  });
});

describe("coordinatesOf", () => {
  it("reads a pair", () => {
    expect(coordinatesOf({ latitude: 6.5, longitude: 3.4 })).toEqual({ lat: 6.5, lng: 3.4 });
  });

  it("refuses a half-pair rather than assuming zero", () => {
    // Treating a missing latitude as zero would place every such vendor at the
    // equator — a wrong answer that looks plausible, which is worse than none.
    expect(coordinatesOf({ latitude: null, longitude: 3.4 })).toBeNull();
    expect(coordinatesOf({ latitude: 6.5, longitude: null })).toBeNull();
    expect(coordinatesOf({ latitude: null, longitude: null })).toBeNull();
  });

  it("refuses a non-finite value", () => {
    expect(coordinatesOf({ latitude: Number.NaN, longitude: 3.4 })).toBeNull();
  });
});

describe("canOrderByDistance", () => {
  it("is true for a place with both coordinates", () => {
    expect(canOrderByDistance({ latitude: 6.5, longitude: 3.4 })).toBe(true);
  });

  it("is false for a place with neither", () => {
    // Ordering everything by NULL would tie every listing — the same page as
    // before, with more SQL behind it.
    expect(canOrderByDistance(null)).toBe(false);
    expect(canOrderByDistance({ latitude: null, longitude: null })).toBe(false);
  });
});

describe("parseNear — the coordinates arrive from the URL", () => {
  it("reads a pair", () => {
    expect(parseNear("6.5244", "3.3792")).toEqual({ lat: 6.5244, lng: 3.3792 });
  });

  it("refuses an absent pair rather than reading it as zero", () => {
    // `Number(null)` is 0 and `Number("")` is 0. Without the emptiness check an
    // absent parameter becomes a coordinate in the Gulf of Guinea, and every
    // listing sorts by its distance from the sea — an ordering that looks
    // deliberate and is completely wrong.
    expect(parseNear(null, null)).toBeNull();
    expect(parseNear("", "")).toBeNull();
    expect(parseNear(null, "3.3792")).toBeNull();
    expect(parseNear("6.5244", null)).toBeNull();
  });

  it("refuses a half pair", () => {
    expect(parseNear("6.5244", null)).toBeNull();
  });

  it("refuses a latitude outside the sphere", () => {
    expect(parseNear("200", "3")).toBeNull();
    expect(parseNear("6.5", "400")).toBeNull();
  });
});
