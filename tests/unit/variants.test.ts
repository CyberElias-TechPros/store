import { describe, expect, it } from "vitest";
import {
  MAX_VARIANTS,
  MAX_VARIANT_AXES,
  axesOf,
  effectivePriceMinor,
  findVariantByHandle,
  searchForSelection,
  selectionFromSearch,
  effectiveStock,
  matchVariant,
  parseOptionsJson,
  serializeOptions,
  validateVariants,
  valuesByAxis,
  variantSlug,
} from "~/modules/products/variants";
import { meanRating } from "~/modules/reviews/service";

describe("parseOptionsJson", () => {
  it("returns [] for anything that is not a JSON array", () => {
    expect(parseOptionsJson(null)).toEqual([]);
    expect(parseOptionsJson("")).toEqual([]);
    expect(parseOptionsJson("not json")).toEqual([]);
    expect(parseOptionsJson('{"name":"Size"}')).toEqual([]);
  });

  it("drops entries missing a name or value instead of failing the whole row", () => {
    const raw = JSON.stringify([
      { name: "Size", value: "XL" },
      { name: "", value: "Red" },
      { name: "Colour" },
      null,
      { name: "Length", value: "  " },
    ]);
    expect(parseOptionsJson(raw)).toEqual([{ name: "Size", value: "XL" }]);
  });

  it("trims whitespace from names and values", () => {
    expect(parseOptionsJson('[{"name":" Size ","value":" XL "}]')).toEqual([
      { name: "Size", value: "XL" },
    ]);
  });
});

describe("axesOf / valuesByAxis", () => {
  const variants = [
    {
      options: [
        { name: "Size", value: "M" },
        { name: "Colour", value: "Red" },
      ],
    },
    {
      options: [
        { name: "Size", value: "XL" },
        { name: "Colour", value: "Red" },
      ],
    },
    {
      options: [
        { name: "Size", value: "M" },
        { name: "Colour", value: "Indigo" },
      ],
    },
  ];

  it("keeps the axis order the vendor chose", () => {
    expect(axesOf(variants)).toEqual(["Size", "Colour"]);
    expect(axesOf([...variants].reverse())).toEqual(["Size", "Colour"]);
  });

  it("de-duplicates values and preserves first-seen order", () => {
    expect(valuesByAxis(variants)).toEqual([
      { name: "Size", values: ["M", "XL"] },
      { name: "Colour", values: ["Red", "Indigo"] },
    ]);
  });

  it("returns nothing for a product with no variations", () => {
    expect(axesOf([])).toEqual([]);
    expect(valuesByAxis([])).toEqual([]);
  });
});

describe("matchVariant", () => {
  const variants = [
    {
      sku: "a",
      options: [
        { name: "Size", value: "M" },
        { name: "Colour", value: "Red" },
      ],
    },
    {
      sku: "b",
      options: [
        { name: "Size", value: "XL" },
        { name: "Colour", value: "Indigo" },
      ],
    },
  ];

  it("matches regardless of the order the shopper picked them in", () => {
    expect(matchVariant(variants, { Colour: "Indigo", Size: "XL" })?.sku).toBe("b");
  });

  it("is case-insensitive, because URL params are typed by humans", () => {
    expect(matchVariant(variants, { size: "m", colour: "red" })?.sku).toBe("a");
  });

  it("returns null for a stale or partial selection rather than throwing", () => {
    expect(matchVariant(variants, { Size: "XXL" })).toBeNull();
    expect(matchVariant(variants, {})).toBeNull();
  });

  it("does not match a partial set — one axis is not the combination", () => {
    expect(matchVariant(variants, { Size: "M" })).toBeNull();
  });
});

describe("effectivePriceMinor / effectiveStock", () => {
  it("inherits the product price when the variation has none", () => {
    expect(effectivePriceMinor(350000, { priceMinor: null })).toBe(350000);
    expect(effectivePriceMinor(350000, null)).toBe(350000);
  });

  it("uses the variation price when it sets one", () => {
    expect(effectivePriceMinor(350000, { priceMinor: 420000 })).toBe(420000);
  });

  it("treats a zero price as a real price, not as 'inherit'", () => {
    expect(effectivePriceMinor(350000, { priceMinor: 0 })).toBe(0);
  });

  it("is sold out if either the product or the variation is", () => {
    expect(effectiveStock("out_of_stock", { stockStatus: "in_stock" })).toBe("out_of_stock");
    expect(effectiveStock("in_stock", { stockStatus: "out_of_stock" })).toBe("out_of_stock");
    expect(effectiveStock("in_stock", { stockStatus: "in_stock" })).toBe("in_stock");
    expect(effectiveStock("in_stock", null)).toBe("in_stock");
  });
});

describe("variantSlug", () => {
  it("prefers the vendor's SKU", () => {
    expect(variantSlug({ sku: "ANK-IND-XL", options: [{ name: "Size", value: "XL" }] })).toBe(
      "ANK-IND-XL",
    );
  });

  it("falls back to the option values, slugified", () => {
    expect(
      variantSlug({
        sku: null,
        options: [
          { name: "Size", value: "XL" },
          { name: "Colour", value: "Indigo Blue" },
        ],
      }),
    ).toBe("xl-indigo-blue");
  });
});

describe("validateVariants", () => {
  const ok = (options: unknown) => ({ options });

  it("accepts an empty set — a plain product has no variations", () => {
    expect(validateVariants(undefined)).toEqual({ ok: true, variants: [] });
    expect(validateVariants([])).toEqual({ ok: true, variants: [] });
  });

  it("accepts a normal two-axis set", () => {
    const result = validateVariants([
      ok([
        { name: "Size", value: "M" },
        { name: "Colour", value: "Red" },
      ]),
      ok([
        { name: "Size", value: "XL" },
        { name: "Colour", value: "Red" },
      ]),
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.variants).toHaveLength(2);
      expect(result.variants[0].priceMinor).toBeNull();
      expect(result.variants[0].stockStatus).toBe("in_stock");
    }
  });

  it("rejects the same combination listed twice", () => {
    const result = validateVariants([
      ok([
        { name: "Size", value: "M" },
        { name: "Colour", value: "Red" },
      ]),
      // Same pair, different order and case — still the same shelf item.
      ok([
        { name: "colour", value: "red" },
        { name: "size", value: "m" },
      ]),
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0].index).toBe(1);
      expect(result.errors[0].message).toMatch(/twice/i);
    }
  });

  it("rejects more than the axis limit, and says why", () => {
    const many = Array.from({ length: MAX_VARIANT_AXES + 1 }, (_, i) => ({
      name: `Axis${i}`,
      value: "v",
    }));
    const result = validateVariants([ok(many)]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0].message).toMatch(/at most/i);
  });

  it("rejects a negative or fractional price", () => {
    expect(validateVariants([{ ...ok([{ name: "Size", value: "M" }]), priceMinor: -1 }]).ok).toBe(
      false,
    );
    expect(validateVariants([{ ...ok([{ name: "Size", value: "M" }]), priceMinor: 10.5 }]).ok).toBe(
      false,
    );
    expect(validateVariants([{ ...ok([{ name: "Size", value: "M" }]), priceMinor: 0 }]).ok).toBe(
      true,
    );
  });

  it("rejects a duplicate SKU within one product", () => {
    const result = validateVariants([
      { ...ok([{ name: "Size", value: "M" }]), sku: "abc" },
      { ...ok([{ name: "Size", value: "XL" }]), sku: "ABC" },
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0].message).toMatch(/used twice/i);
  });

  it("reports every problem, not just the first", () => {
    const result = validateVariants([{ options: [] }, { options: [{ name: "", value: "" }] }]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toHaveLength(2);
  });

  it("refuses more than the variant cap", () => {
    const many = Array.from({ length: MAX_VARIANTS + 1 }, (_, i) =>
      ok([{ name: "N", value: String(i) }]),
    );
    const result = validateVariants(many);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0].message).toMatch(/split/i);
  });

  it("serialises options in a stable form", () => {
    const a = serializeOptions([
      { name: "Size", value: "XL" },
      { name: "Colour", value: "Red" },
    ]);
    const b = serializeOptions([
      { name: "Size", value: "XL" },
      { name: "Colour", value: "Red" },
    ]);
    expect(a).toBe(b);
    expect(JSON.parse(a)).toEqual([
      { name: "Size", value: "XL" },
      { name: "Colour", value: "Red" },
    ]);
  });
});

describe("meanRating", () => {
  it("returns null rather than 0 for no reviews", () => {
    // 0 would render as "0.0 stars" on a product nobody has reviewed.
    expect(meanRating(0, 0)).toBeNull();
  });

  it("rounds to one decimal place", () => {
    expect(meanRating(3, 13)).toBe(4.3);
    expect(meanRating(2, 9)).toBe(4.5);
  });

  it("does not drift when averaging then averaging again", () => {
    // Sum-then-divide once, never divide-then-average.
    expect(meanRating(7, 30)).toBe(4.3);
  });
});

describe("findVariantByHandle — ?variant= deep links", () => {
  const variants = [
    {
      sku: "AWD-M-RED",
      options: [
        { name: "Size", value: "M" },
        { name: "Colour", value: "Red" },
      ],
    },
    {
      sku: "AWD-XL-IND",
      options: [
        { name: "Size", value: "XL" },
        { name: "Colour", value: "Indigo" },
      ],
    },
    {
      sku: null,
      options: [
        { name: "Size", value: "L" },
        { name: "Colour", value: "Indigo" },
      ],
    },
  ];

  it("finds by the vendor's SKU", () => {
    expect(findVariantByHandle(variants, "AWD-XL-IND")?.sku).toBe("AWD-XL-IND");
  });

  it("is case-insensitive — links get re-typed in chat apps", () => {
    expect(findVariantByHandle(variants, "awd-xl-ind")?.sku).toBe("AWD-XL-IND");
  });

  it("falls back to the generated slug when there is no SKU", () => {
    expect(findVariantByHandle(variants, "l-indigo")?.sku).toBeNull();
  });

  it("returns null for a stale handle rather than throwing", () => {
    // A shared link can outlive its combination; the page then shows the
    // product rather than a dead end.
    expect(findVariantByHandle(variants, "s-red")).toBeNull();
    expect(findVariantByHandle(variants, "")).toBeNull();
    expect(findVariantByHandle(variants, null)).toBeNull();
  });

  it("prefers a SKU match over a slug match", () => {
    const tricky = [
      { sku: "PROMO", options: [{ name: "Size", value: "S" }] },
      { sku: null, options: [{ name: "Colour", value: "Promo" }] },
    ];
    expect(findVariantByHandle(tricky, "promo")?.sku).toBe("PROMO");
  });
});

describe("selectionFromSearch / searchForSelection", () => {
  it("reads opt_<Name> pairs", () => {
    const search = new URLSearchParams("opt_Size=XL&opt_Colour=Indigo&page=2");
    expect(selectionFromSearch(search)).toEqual({
      variant: null,
      options: { Size: "XL", Colour: "Indigo" },
    });
  });

  it("reads an explicit ?variant=", () => {
    expect(selectionFromSearch(new URLSearchParams("variant=AWD-XL-IND")).variant).toBe(
      "AWD-XL-IND",
    );
  });

  it("ignores an empty option value rather than selecting ''", () => {
    const search = new URLSearchParams("opt_Size=&opt_Colour=Red");
    expect(selectionFromSearch(search).options).toEqual({ Colour: "Red" });
  });

  it("writes a stable query regardless of key order", () => {
    const a = searchForSelection({ Size: "XL", Colour: "Indigo" });
    const b = searchForSelection({ Colour: "Indigo", Size: "XL" });
    expect(a).toBe(b);
    expect(a).toContain("opt_Colour=Indigo");
  });

  it("replaces previous option params instead of stacking them", () => {
    const base = new URLSearchParams("opt_Size=M&opt_Colour=Red&utm_source=wa");
    expect(searchForSelection({ Size: "XL" }, base)).toBe("?utm_source=wa&opt_Size=XL");
  });

  it("returns an empty string when nothing is selected", () => {
    expect(searchForSelection({}, new URLSearchParams("opt_Size=M"))).toBe("");
  });
});
