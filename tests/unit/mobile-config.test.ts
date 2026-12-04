import { describe, expect, it } from "vitest";
import { isKnownRoute, mobileConfig } from "~/modules/config/mobile";

const base = {
  brandName: "Bizz",
  brandDomain: "bizz.name.ng",
  supportEmail: "support@bizz.name.ng",
};

describe("mobileConfig", () => {
  it("serves defaults with no announcement and the update gate off", () => {
    const config = mobileConfig(base);
    expect(config.version).toBe(1);
    expect(config.brand).toEqual({ name: "Bizz", domain: "bizz.name.ng" });
    expect(config.announcement).toBeNull();
    expect(config.minSupportedVersionCode).toBe(0);
    expect(config.appStoreUrl).toBeNull();
  });

  it("drops an announcement whose text is blank", () => {
    // A half-filled admin form is the common cause; an empty banner is worse
    // than no banner.
    expect(
      mobileConfig({ ...base, announcement: { id: "x", text: "   " } }).announcement,
    ).toBeNull();
    expect(mobileConfig({ ...base, announcement: { id: "x", text: "" } }).announcement).toBeNull();
  });

  it("defaults a missing announcement id instead of sending an empty string", () => {
    const config = mobileConfig({ ...base, announcement: { id: "  ", text: "Hello" } });
    expect(config.announcement?.id).toBe("announcement");
    expect(config.announcement?.text).toBe("Hello");
  });

  it("keeps a call to action only when the route is one the app honours", () => {
    const withKnown = mobileConfig({
      ...base,
      announcement: {
        id: "a",
        text: "Points are back",
        actionLabel: "See points",
        actionRoute: "points",
      },
    });
    expect(withKnown.announcement?.actionLabel).toBe("See points");
    expect(withKnown.announcement?.actionRoute).toBe("points");

    // An unknown route would render a button that does nothing.
    const withUnknown = mobileConfig({
      ...base,
      announcement: {
        id: "a",
        text: "Points are back",
        actionLabel: "See points",
        actionRoute: "https://evil.example",
      },
    });
    expect(withUnknown.announcement?.actionLabel).toBeNull();
    expect(withUnknown.announcement?.actionRoute).toBeNull();
    // The text survives — the banner degrades to plain text, it does not vanish.
    expect(withUnknown.announcement?.text).toBe("Points are back");
  });

  it("drops a label with no route, and a route with no label", () => {
    const labelOnly = mobileConfig({
      ...base,
      announcement: { id: "a", text: "T", actionLabel: "Go" },
    });
    expect(labelOnly.announcement?.actionLabel).toBeNull();

    const routeOnly = mobileConfig({
      ...base,
      announcement: { id: "a", text: "T", actionRoute: "points" },
    });
    expect(routeOnly.announcement?.actionRoute).toBeNull();
  });

  it("clamps the update gate to 0 rather than sending a value that disables nothing", () => {
    // A negative or NaN gate would compare as "no minimum" on the device and
    // silently do nothing, so the server normalises it here.
    expect(mobileConfig({ ...base, minSupportedVersionCode: -5 }).minSupportedVersionCode).toBe(0);
    expect(
      mobileConfig({ ...base, minSupportedVersionCode: Number.NaN }).minSupportedVersionCode,
    ).toBe(0);
    expect(mobileConfig({ ...base, minSupportedVersionCode: 12 }).minSupportedVersionCode).toBe(12);
    expect(mobileConfig({ ...base, minSupportedVersionCode: 12.7 }).minSupportedVersionCode).toBe(
      12,
    );
  });

  it("trims surrounding whitespace from config strings", () => {
    const config = mobileConfig({
      ...base,
      appStoreUrl: "  https://galaxy.store/bizz  ",
      announcement: { id: "a", text: "  Big news  " },
    });
    expect(config.appStoreUrl).toBe("https://galaxy.store/bizz");
    expect(config.announcement?.text).toBe("Big news");
  });
});

describe("isKnownRoute", () => {
  it("accepts the closed vocabulary and rejects everything else", () => {
    expect(isKnownRoute("points")).toBe(true);
    expect(isKnownRoute("search")).toBe(true);
    expect(isKnownRoute("saved")).toBe(true);
    expect(isKnownRoute("account")).toBe(true);
    expect(isKnownRoute("open-store:ankara-house")).toBe(true);
  });

  it("rejects near-misses and empty values", () => {
    expect(isKnownRoute("poi")).toBe(false);
    expect(isKnownRoute("pointsextra")).toBe(false);
    expect(isKnownRoute("open-store")).toBe(false);
    expect(isKnownRoute("")).toBe(false);
    expect(isKnownRoute(null)).toBe(false);
    expect(isKnownRoute(undefined)).toBe(false);
    // A URL is not a route — this is the case that would otherwise turn a
    // config banner into an open redirect.
    expect(isKnownRoute("https://evil.example")).toBe(false);
  });
});
