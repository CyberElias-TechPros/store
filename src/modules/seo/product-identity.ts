/**
 * The facts that tell Google *which* product a listing is: a brand, a GTIN, an
 * MPN. Rich Results reports "No global identifier provided (e.g. gtin, brand)"
 * on every listing that has none, and the tempting fix — stamping the store name
 * on as the brand, or hashing the row id into a fake barcode — is exactly the
 * kind of invention this codebase refuses.
 *
 * So everything here comes from a seller's own answer, and each answer has a
 * precise meaning:
 *
 *   attributes.brand      the product's real brand, typed by the seller.
 *   attributes.own_brand  "yes" — the seller makes or labels the item, so the
 *                         shop's own name *is* the brand. This is a statement,
 *                         not a guess; it is why a tailor's dress can publish a
 *                         brand while a reseller of assorted trainers cannot.
 *   attributes.barcode    the digits printed under the barcode, if any. It is
 *                         published as `gtin8/12/13/14` only when the length and
 *                         the check digit are both valid — a mistyped digit is
 *                         worse than no identifier, because it points a shopper
 *                         at a different product.
 *
 * The alternative identifiers Google accepts (`mpn`, `sku`) are weaker, and a
 * platform-generated sku is not a manufacturer part number. `sku` is still set
 * on the Product — it is a stable key for crawlers — but it never pretends to be
 * a GTIN.
 */

export type GtinKey = "gtin8" | "gtin12" | "gtin13" | "gtin14";

export type ParsedGtin = { key: GtinKey; value: string };

export type ProductIdentity = {
  /** The brand a search result may show. Null when the seller has not said. */
  brand: string | null;
  /** A validated global trade item number. Null when absent or invalid. */
  gtin: ParsedGtin | null;
  /** True when the brand came from `own_brand` rather than a typed brand. */
  brandIsOwn: boolean;
};

const GTIN_BY_LENGTH: Record<number, GtinKey> = {
  8: "gtin8",
  12: "gtin12",
  13: "gtin13",
  14: "gtin14",
};

/**
 * GS1 check digit: from the right, weight alternating 3 and 1, sum, then the
 * smallest amount that reaches a multiple of ten. Shared by all four GTIN
 * lengths, which is why one function covers an EAN-8 and a case code.
 */
export function gtinCheckDigit(body: string): number {
  let sum = 0;
  for (let index = 0; index < body.length; index += 1) {
    const digit = Number(body[body.length - 1 - index]);
    sum += index % 2 === 0 ? digit * 3 : digit;
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * Parse a seller-typed barcode. Spaces and dashes are stripped because people
 * copy barcodes out of invoices; anything else that is not a digit — including
 * a leading letter — disqualifies the value rather than being "cleaned up" into
 * a number the seller never wrote.
 */
export function parseGtin(raw: unknown): ParsedGtin | null {
  if (typeof raw !== "string") return null;
  const value = raw.replace(/[\s-]/g, "");
  if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(value)) return null;
  const body = value.slice(0, -1);
  const check = Number(value[value.length - 1]);
  if (gtinCheckDigit(body) !== check) return null;
  return { key: GTIN_BY_LENGTH[value.length], value };
}

/** Brands are display text: trimmed, capped, no control characters. */
const BRAND_MAX = 100;

export function normalizeBrand(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw
    // Control characters (a paste from a PDF, a stray tab) become a space rather
    // than disappearing: dropping the tab in "Peak\tMilk" would silently weld two
    // words into a brand nobody typed. Done by code point so the intent is legible
    // to the next reader and the linter's control-character rule stays meaningful.
    .split("")
    .map((character) => {
      const code = character.codePointAt(0) ?? 32;
      return code < 32 || code === 127 ? " " : character;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, BRAND_MAX);
  return value || null;
}

export type IdentityInput = {
  /** The listing's sanitised attributes column. */
  attributes: Record<string, string> | null | undefined;
  /** The shop's public name — only used when the seller claimed the brand. */
  storeTitle: string;
};

/**
 * Resolve what may be published. Cheap, pure, and called by the product page,
 * the mobile serializer and the merchant-readiness report so all three agree.
 */
export function resolveProductIdentity(input: IdentityInput): ProductIdentity {
  const attributes = input.attributes ?? {};
  const typed = normalizeBrand(attributes.brand);
  if (typed) {
    return { brand: typed, gtin: parseGtin(attributes.barcode), brandIsOwn: false };
  }
  if (attributes.own_brand === "yes") {
    const own = normalizeBrand(input.storeTitle);
    return { brand: own, gtin: parseGtin(attributes.barcode), brandIsOwn: true };
  }
  return { brand: null, gtin: parseGtin(attributes.barcode), brandIsOwn: false };
}
