/**
 * Product variations: parsing, validation and display.
 *
 * The rules live here rather than in the API route because three callers need
 * them to agree — the product form (client validation), `POST/PATCH
 * /api/v1/products` (server validation), and the storefront (choosing which
 * price to show). A validator that exists twice is a validator that disagrees
 * with itself eventually.
 *
 * Deliberate limits, each of which is a decision rather than an omission:
 *
 * - **At most three axes.** A phone screen shows a shopper three dropdowns
 *   before it starts feeling like a spreadsheet, and every real Nigerian
 *   clothing/shoe/fabric listing we modelled varies on at most (size, colour,
 *   length). A fourth axis is not a variation, it is a different product.
 * - **At most 200 combinations.** Below Google's rich-result practicality and
 *   well below what a vendor can maintain by hand; above it, the vendor should
 *   split the listing.
 * - **No per-variation descriptions.** The product's description describes the
 *   product; a variation differs by option, price and stock. Letting each
 *   variant carry prose turns one indexable page into forty competing ones.
 */

export const MAX_VARIANT_AXES = 3;
export const MAX_VARIANTS = 200;

export type VariantOption = { name: string; value: string };

export type VariantInput = {
  sku?: string | null;
  options: VariantOption[];
  /** Minor units, or null for "same as the product". */
  priceMinor?: number | null;
  stockStatus?: "in_stock" | "out_of_stock";
  imageId?: string | null;
  sortOrder?: number;
};

export type ParsedVariant = {
  sku: string | null;
  options: VariantOption[];
  priceMinor: number | null;
  stockStatus: "in_stock" | "out_of_stock";
  imageId: string | null;
  sortOrder: number;
};

export type VariantError = {
  index: number;
  field: "sku" | "options" | "priceMinor";
  message: string;
};

const MAX_AXIS_NAME = 40;
const MAX_AXIS_VALUE = 60;
const MAX_SKU = 64;

/**
 * Parse `options_json` out of the database.
 *
 * Never throws: a row written by an older build, a partial migration or a hand
 * edit must degrade to "no options" rather than take down a product page. The
 * storefront reading a broken variant is a cosmetic problem; a 500 is a lost
 * sale.
 */
export function parseOptionsJson(raw: string | null | undefined): VariantOption[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const options: VariantOption[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const name =
      typeof (item as VariantOption).name === "string" ? (item as VariantOption).name.trim() : "";
    const value =
      typeof (item as VariantOption).value === "string" ? (item as VariantOption).value.trim() : "";
    if (!name || !value) continue;
    options.push({ name, value });
  }
  return options;
}

/** Canonical storage form: stable key order so two equivalent sets compare equal. */
export function serializeOptions(options: VariantOption[]): string {
  return JSON.stringify(options.map(({ name, value }) => ({ name, value })));
}

/**
 * The axes a product varies on, in the order they first appear.
 *
 * `[Size: XL, Colour: Indigo]` and `[Size: M, Colour: Red]` both contribute
 * `["Size", "Colour"]`, which is what the product page needs to build its
 * option pickers.
 */
export function axesOf(variants: Array<{ options: VariantOption[] }>): string[] {
  const seen: string[] = [];
  for (const variant of variants) {
    for (const option of variant.options) {
      if (!seen.includes(option.name)) seen.push(option.name);
    }
  }
  return seen;
}

/** Distinct values per axis, in first-seen order — the picker's options. */
export function valuesByAxis(
  variants: Array<{ options: VariantOption[] }>,
): Array<{ name: string; values: string[] }> {
  const byAxis = new Map<string, string[]>();
  for (const variant of variants) {
    for (const option of variant.options) {
      const values = byAxis.get(option.name) ?? [];
      if (!values.includes(option.value)) values.push(option.value);
      byAxis.set(option.name, values);
    }
  }
  return [...byAxis.entries()].map(([name, values]) => ({ name, values }));
}

/**
 * Which variant a buyer selected.
 *
 * Matching is by exact option set, order-independent: a URL carrying
 * `Colour=Indigo&Size=XL` must find the variant stored as `Size=XL, Colour=Indigo`.
 * Returns null when nothing matches, which the storefront treats as "show the
 * product's own price" rather than an error — a stale shared link should not
 * 404.
 */
export function matchVariant<T extends { options: VariantOption[] }>(
  variants: T[],
  selected: Record<string, string>,
): T | null {
  const wanted = Object.entries(selected)
    .filter(([, value]) => value)
    .map(([name, value]) => `${name.toLowerCase()}=${value.toLowerCase()}`)
    .sort();

  for (const variant of variants) {
    const have = variant.options
      .map((option) => `${option.name.toLowerCase()}=${option.value.toLowerCase()}`)
      .sort();
    if (have.length === wanted.length && have.every((item, index) => item === wanted[index])) {
      return variant;
    }
  }
  return null;
}

/**
 * The price a buyer actually pays for a variant, in minor units.
 *
 * A variant with no price inherits the product's: that is what makes a
 * colour-only variation usable without the vendor retyping the price for every
 * combination.
 */
export function effectivePriceMinor(
  productPriceMinor: number,
  variant: { priceMinor: number | null } | null,
): number {
  return variant?.priceMinor ?? productPriceMinor;
}

/** Sold out when the product is, or when this particular combination is. */
export function effectiveStock(
  productStock: "in_stock" | "out_of_stock",
  variant: { stockStatus: "in_stock" | "out_of_stock" } | null,
): "in_stock" | "out_of_stock" {
  if (productStock === "out_of_stock") return "out_of_stock";
  return variant?.stockStatus ?? "in_stock";
}

/**
 * Resolve a `?variant=` deep link back to a variant.
 *
 * This exists because of the marketplace's shape: buyers share links in
 * WhatsApp, and "the indigo one in XL" is the sentence that comes with it. A
 * shared link that opens on the default combination makes the recipient pick
 * again from a list they cannot see in the preview.
 *
 * Accepts three forms, in order of preference:
 *   1. the vendor's SKU (`AWD-XL-IND`),
 *   2. the generated slug (`xl-indigo`),
 *   3. an explicit `Size=XL&Colour=Indigo`-style query on `options`.
 *
 * Returns null for anything unrecognised. The page treats null as "show the
 * product", never as an error: a link that has outlived its combination should
 * still sell the product.
 */
export function findVariantByHandle<T extends { sku: string | null; options: VariantOption[] }>(
  variants: T[],
  handle: string | null | undefined,
): T | null {
  if (!handle) return null;
  const needle = handle.trim().toLowerCase();
  if (!needle) return null;

  // 1 & 2: SKU first (a vendor's own code is unambiguous), then the generated
  // slug. Compared case-insensitively because a link copied out of a chat app
  // is very often re-typed or re-cased.
  for (const variant of variants) {
    if (variant.sku && variant.sku.toLowerCase() === needle) return variant;
  }
  for (const variant of variants) {
    if (variantSlug(variant).toLowerCase() === needle) return variant;
  }
  return null;
}

/**
 * Read `?variant=` and `?opt_<Name>=<Value>` off a URL.
 *
 * The explicit options form is what the picker writes into the address bar as a
 * shopper clicks: it survives a link being shared mid-browse, and it stays
 * readable (`?opt_Size=XL&opt_Colour=Indigo`) rather than being an opaque id.
 */
export function selectionFromSearch(search: URLSearchParams): {
  variant: string | null;
  options: Record<string, string>;
} {
  const options: Record<string, string> = {};
  for (const [key, value] of search.entries()) {
    if (!key.startsWith(OPTION_PREFIX) || !value) continue;
    const name = key.slice(OPTION_PREFIX.length).trim();
    if (name) options[name] = value;
  }
  return { variant: search.get("variant"), options };
}

/** Query prefix for an option axis, e.g. `opt_Size=XL`. */
export const OPTION_PREFIX = "opt_";

/** The query string for a chosen combination, for history.replaceState. */
export function searchForSelection(
  selection: Record<string, string>,
  base?: URLSearchParams,
): string {
  const params = new URLSearchParams(base);
  for (const key of [...params.keys()]) {
    if (key.startsWith(OPTION_PREFIX)) params.delete(key);
  }
  params.delete("variant");
  // Sorted so two shoppers choosing the same combination produce the same URL —
  // which is what makes the link shareable in the first place.
  for (const name of Object.keys(selection).sort()) {
    const value = selection[name];
    if (value) params.set(`${OPTION_PREFIX}${name}`, value);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** A stable, readable handle for a variant, used in `?variant=` links. */
export function variantSlug(variant: { sku: string | null; options: VariantOption[] }): string {
  if (variant.sku) return variant.sku;
  return variant.options
    .map((option) => option.value)
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/**
 * Validate the variant set a vendor submitted.
 *
 * Returns every problem rather than the first: a form showing one error at a
 * time makes a vendor with three mistakes submit four times.
 */
export function validateVariants(
  input: unknown,
): { ok: true; variants: ParsedVariant[] } | { ok: false; errors: VariantError[] } {
  if (input === undefined || input === null) return { ok: true, variants: [] };
  if (!Array.isArray(input)) {
    return {
      ok: false,
      errors: [{ index: -1, field: "options", message: "Variations must be a list." }],
    };
  }
  if (input.length > MAX_VARIANTS) {
    return {
      ok: false,
      errors: [
        {
          index: -1,
          field: "options",
          message: `A product can have at most ${MAX_VARIANTS} variations. Split it into two products.`,
        },
      ],
    };
  }

  const errors: VariantError[] = [];
  const variants: ParsedVariant[] = [];
  const seenCombinations = new Set<string>();
  const seenSkus = new Set<string>();
  const axisNames = new Set<string>();

  input.forEach((raw, index) => {
    if (!raw || typeof raw !== "object") {
      errors.push({ index, field: "options", message: "Each variation must be an object." });
      return;
    }
    const candidate = raw as Record<string, unknown>;

    // ── options ──
    const rawOptions = candidate.options;
    if (!Array.isArray(rawOptions) || rawOptions.length === 0) {
      errors.push({
        index,
        field: "options",
        message: "Choose at least one option (for example Size: XL).",
      });
      return;
    }
    const options: VariantOption[] = [];
    for (const entry of rawOptions) {
      const name =
        typeof (entry as VariantOption)?.name === "string"
          ? (entry as VariantOption).name.trim()
          : "";
      const value =
        typeof (entry as VariantOption)?.value === "string"
          ? (entry as VariantOption).value.trim()
          : "";
      if (!name || !value) {
        errors.push({ index, field: "options", message: "Every option needs a name and a value." });
        return;
      }
      if (name.length > MAX_AXIS_NAME) {
        errors.push({
          index,
          field: "options",
          message: `Option names are limited to ${MAX_AXIS_NAME} characters.`,
        });
        return;
      }
      if (value.length > MAX_AXIS_VALUE) {
        errors.push({
          index,
          field: "options",
          message: `Option values are limited to ${MAX_AXIS_VALUE} characters.`,
        });
        return;
      }
      if (options.some((existing) => existing.name.toLowerCase() === name.toLowerCase())) {
        errors.push({
          index,
          field: "options",
          message: `"${name}" is listed twice on one variation.`,
        });
        return;
      }
      options.push({ name, value });
      axisNames.add(name.toLowerCase());
    }
    if (options.length > MAX_VARIANT_AXES) {
      errors.push({
        index,
        field: "options",
        message: `At most ${MAX_VARIANT_AXES} options per variation.`,
      });
      return;
    }

    // ── duplicate combinations ──
    const combination = options
      .map((option) => `${option.name.toLowerCase()}=${option.value.toLowerCase()}`)
      .sort()
      .join("|");
    if (seenCombinations.has(combination)) {
      errors.push({ index, field: "options", message: "This combination appears twice." });
      return;
    }
    seenCombinations.add(combination);

    // ── sku ──
    let sku: string | null = null;
    if (candidate.sku !== undefined && candidate.sku !== null && candidate.sku !== "") {
      if (typeof candidate.sku !== "string") {
        errors.push({ index, field: "sku", message: "SKU must be text." });
        return;
      }
      sku = candidate.sku.trim();
      if (sku.length > MAX_SKU) {
        errors.push({ index, field: "sku", message: `SKU is limited to ${MAX_SKU} characters.` });
        return;
      }
      const key = sku.toLowerCase();
      if (seenSkus.has(key)) {
        errors.push({ index, field: "sku", message: `SKU "${sku}" is used twice.` });
        return;
      }
      seenSkus.add(key);
    }

    // ── price ──
    let priceMinor: number | null = null;
    if (
      candidate.priceMinor !== undefined &&
      candidate.priceMinor !== null &&
      candidate.priceMinor !== ""
    ) {
      const value =
        typeof candidate.priceMinor === "string"
          ? Number(candidate.priceMinor)
          : candidate.priceMinor;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        errors.push({ index, field: "priceMinor", message: "Price must be a number." });
        return;
      }
      if (!Number.isInteger(value) || value < 0) {
        errors.push({
          index,
          field: "priceMinor",
          message: "Price must be a whole amount in kobo, zero or more.",
        });
        return;
      }
      priceMinor = value;
    }

    const stockStatus = candidate.stockStatus === "out_of_stock" ? "out_of_stock" : "in_stock";
    const imageId =
      typeof candidate.imageId === "string" && candidate.imageId ? candidate.imageId : null;
    const sortOrder = typeof candidate.sortOrder === "number" ? candidate.sortOrder : index;

    variants.push({ sku, options, priceMinor, stockStatus, imageId, sortOrder });
  });

  if (axisNames.size > MAX_VARIANT_AXES) {
    errors.push({
      index: -1,
      field: "options",
      message: `A product can vary on at most ${MAX_VARIANT_AXES} things (for example Size, Colour, Length).`,
    });
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, variants };
}
