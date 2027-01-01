import { toMinorUnits } from "~/lib/domain/money";
import { CATEGORY_GROUPS, LISTING_KINDS, conditionOptionsFor } from "~/modules/listings/kinds";

/**
 * Search query construction (pure — unit tested).
 *
 * This module is the security boundary between what a visitor types and
 * SQLite. FTS5 `MATCH` takes a query *language* (`"phrase"`, `NEAR(a b)`,
 * `col:term`, `*`, `^`, `-`), so unescaped input would either throw a syntax
 * error (a 500 on a search box) or silently widen its own match.
 */

export const SEARCH_PAGE_SIZE = 24;

/**
 * Every condition value any listing kind offers, collected once from the kinds
 * module rather than written out by hand. A hand-copied list is a second
 * source of truth that drifts the day a kind gains an option, and a filter
 * that silently refuses the new value is worse than one that refuses a typo.
 */
const ALL_CONDITION_VALUES = new Set(
  LISTING_KINDS.flatMap((kind) => conditionOptionsFor(kind).map((option) => option.value)),
);

const MAX_TERMS = 12;
const MAX_TERM_LENGTH = 40;
const MAX_PAGE = 1000;
const MAX_PRICE_MAJOR = 1_000_000_000;

export const SORTS = ["relevance", "newest", "price_asc", "price_desc", "distance"] as const;
export type SortKey = (typeof SORTS)[number];

/**
 * Turn free text into a safe FTS5 MATCH expression.
 *
 * Each token is reduced to letters and digits (so no operator character can
 * survive, by construction rather than by escaping), wrapped in double quotes
 * and given a trailing `*` for partial-word matching — "ankara go" still finds
 * "Ankara Gown". Tokens are ANDed, because narrowing as you add words is what
 * shoppers expect from a marketplace search. Single characters are matched
 * exactly instead of as prefixes: `"a"*` would match nearly every row.
 *
 * Returns null when nothing searchable survives (e.g. `"!!!"`), which callers
 * treat as "browse everything" rather than an error.
 */
export function buildFtsMatch(raw: string | null | undefined): string | null {
  const tokens = (raw ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0)
    .slice(0, MAX_TERMS)
    .map((token) => {
      const clipped = token.slice(0, MAX_TERM_LENGTH);
      return clipped.length < 2 ? `"${clipped}"` : `"${clipped}"*`;
    });

  return tokens.length > 0 ? tokens.join(" ") : null;
}

/** Only accept a category that already looks like one of our slugs. */
export function parseCategoryFilter(value: string | null): string | null {
  const slug = value?.trim().toLowerCase() ?? "";
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : null;
}

/** A market section (Shop, Vehicles, Property…) — only the slugs we define. */
export function parseGroupFilter(value: string | null): string | null {
  const slug = value?.trim().toLowerCase() ?? "";
  return CATEGORY_GROUPS.some((group) => group.slug === slug) ? slug : null;
}

export function parseCityFilter(value: string | null): string | null {
  const city = value?.trim() ?? "";
  return city.length > 0 && city.length <= 80 ? city : null;
}

export function parseStateFilter(value: string | null): string | null {
  const state = value?.trim() ?? "";
  return state.length > 0 && state.length <= 80 ? state : null;
}

export function parseCountryFilter(value: string | null): string | null {
  const code = value?.trim().toUpperCase() ?? "";
  return /^[A-Z]{2}$/.test(code) ? code : null;
}

/**
 * The condition filter, as one of the listing kinds' own option values.
 *
 * The vocabulary is not a flat enum — a used phone and a tokunbo car are
 * different claims — so this accepts any slug the kinds module defines rather
 * than a hand-copied list that would drift the moment a kind gains an option.
 * An unknown value is refused here, which keeps a typo from becoming an
 * expensive `condition = 'nonsense'` scan that can only return nothing.
 */
export function parseConditionFilter(value: string | null): string | null {
  const raw = value?.trim().toLowerCase() ?? "";
  if (!/^[a-z][a-z0-9_]{1,31}$/.test(raw)) return null;
  return ALL_CONDITION_VALUES.has(raw) ? raw : null;
}

/** Price bounds arrive in major units (`?min=1000` = ₦1,000) and leave in minor. */
export function parsePriceBound(value: string | null): number | null {
  const raw = value?.trim() ?? "";
  // Exactly one separator style, so "35,000" is thirty-five thousand while
  // "1,00" is rejected rather than quietly read as something else.
  let normalized: string;
  if (/^\d{1,3}(?:,\d{3})+$/.test(raw)) normalized = raw.replace(/,/g, "");
  else if (/^\d{1,9}$/.test(raw)) normalized = raw;
  else if (/^\d{1,9}\.\d{1,2}$/.test(raw)) normalized = raw;
  else return null;
  try {
    const minor = toMinorUnits(normalized, "NGN");
    if (!Number.isFinite(minor) || minor < 0) return null;
    return Math.min(minor, MAX_PRICE_MAJOR * 100);
  } catch {
    return null;
  }
}

export function parsePage(value: string | null): number {
  const parsed = Number.parseInt(value ?? "1", 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(parsed, MAX_PAGE);
}

/** Relevance only means something when there is a query to be relevant to. */
/**
 * A coordinate pair from the URL, or null.
 *
 * Both halves or neither: one coordinate is not a position, and a half-filled
 * pair would place every listing at an arbitrary line of latitude.
 */
export function parseNear(
  latRaw: string | null,
  lngRaw: string | null,
): { lat: number; lng: number } | null {
  // `Number(null)` is 0 and `Number("")` is 0, so the emptiness check has to
  // come first — otherwise an absent parameter becomes a coordinate in the Gulf
  // of Guinea and every listing sorts by its distance from there.
  if (!latRaw || !lngRaw) return null;
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  // Outside the valid ranges there is no place, and a latitude of 200 would
  // compute a distance to nowhere while looking like a coordinate.
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

export function parseSort(value: string | null, hasQuery: boolean): SortKey {
  const requested = SORTS.find((sort) => sort === value);
  if (requested) return requested;
  return defaultSortFor(hasQuery ? "x" : null);
}

/** The sort a link gets when it does not say — so links can omit it. */
export function defaultSortFor(q: string | null | undefined): SortKey {
  return q && q.trim() ? "relevance" : "newest";
}

export type SearchFilters = {
  q: string;
  /** Safe FTS5 MATCH expression, or null when there is nothing to match. */
  fts: string | null;
  category: string | null;
  /** The market section every category belongs to; coarser than `category`. */
  group: string | null;
  city: string | null;
  /**
   * The buyer's coordinates, when the `distance` sort is asked for (#2). Set
   * from the chosen city's canonical coordinates, never from a GPS prompt —
   * the buyer has already said where they are by choosing a place.
   */
  near: { lat: number; lng: number } | null;
  state: string | null;
  country: string | null;
  inStockOnly: boolean;
  minPriceMinor: number | null;
  maxPriceMinor: number | null;
  /**
   * The condition filter — one of the listing kinds' own option values, or
   * null for "any condition". This is the filter a Nigerian phone or car buyer
   * reaches for first, and it only became possible once the value had its own
   * column (migration 0025) instead of living inside `attributes_json`.
   */
  condition: string | null;
  /**
   * Restrict to stores that accept payment on delivery.
   *
   * "Pay on delivery" is the phrase that reassures a Nigerian buyer more than
   * any other, and it is the question asked before almost anything else. The
   * filter reads the vendor's *declared* answer (migration 0027), so a shop
   * that never filled the field in is excluded rather than assumed either way.
   */
  payOnDeliveryOnly: boolean;
  /**
   * Restrict to listings that state a previous price above their current one —
   * the Deals shelf.
   *
   * The predicate is the same one `discountFor` uses, so a listing appears here
   * exactly when the product page would render a saving for it. A vendor who
   * typed the same number twice is not on a deals list.
   */
  dealsOnly: boolean;
  sort: SortKey;
  page: number;
};

export function parseSearchFilters(params: URLSearchParams): SearchFilters {
  const q = params.get("q")?.trim() ?? "";
  const fts = buildFtsMatch(q);

  const min = parsePriceBound(params.get("min"));
  const max = parsePriceBound(params.get("max"));
  // A reversed range is a typo, not an empty result set.
  const [minPriceMinor, maxPriceMinor] =
    min != null && max != null && min > max ? [max, min] : [min, max];

  const inStockRaw = params.get("in_stock");

  return {
    q,
    fts,
    category: parseCategoryFilter(params.get("category")),
    group: parseGroupFilter(params.get("group")),
    city: parseCityFilter(params.get("city")),
    // Coordinates arrive from the URL when the distance sort is in use, so the
    // query is reproducible: the same URL gives the same page, which a
    // request-scoped geolocation would not.
    near: parseNear(params.get("lat"), params.get("lng")),
    state: parseStateFilter(params.get("state")),
    country: parseCountryFilter(params.get("country")),
    inStockOnly: inStockRaw === "1" || inStockRaw === "true" || inStockRaw === "on",
    minPriceMinor,
    maxPriceMinor,
    condition: parseConditionFilter(params.get("condition")),
    payOnDeliveryOnly:
      params.get("pay_on_delivery") === "1" ||
      params.get("pay_on_delivery") === "true" ||
      params.get("pay_on_delivery") === "on",
    dealsOnly:
      params.get("deals") === "1" || params.get("deals") === "true" || params.get("deals") === "on",
    sort: parseSort(params.get("sort"), fts != null),
    page: parsePage(params.get("page")),
  };
}

export type SearchLinkParams = Partial<{
  q: string | null;
  category: string | null;
  group: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  inStockOnly: boolean | null;
  minPriceMinor: number | null;
  maxPriceMinor: number | null;
  condition: string | null;
  payOnDeliveryOnly: boolean | null;
  dealsOnly: boolean | null;
  sort: SortKey | null;
  page: number | null;
}>;

/**
 * Build a `/search` href, dropping anything empty so filter links stay short
 * and page 1 never carries a `?page=1`.
 */
export function buildSearchHref(params: SearchLinkParams): string {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.category) search.set("category", params.category);
  if (params.group) search.set("group", params.group);
  if (params.city) search.set("city", params.city);
  if (params.state) search.set("state", params.state);
  if (params.country) search.set("country", params.country);
  if (params.inStockOnly) search.set("in_stock", "1");
  if (params.minPriceMinor != null) search.set("min", String(params.minPriceMinor / 100));
  if (params.maxPriceMinor != null) search.set("max", String(params.maxPriceMinor / 100));
  if (params.condition) search.set("condition", params.condition);
  if (params.payOnDeliveryOnly) search.set("pay_on_delivery", "1");
  if (params.dealsOnly) search.set("deals", "1");
  if (params.sort && params.sort !== defaultSortFor(params.q)) {
    search.set("sort", params.sort);
  }
  if (params.page && params.page > 1) search.set("page", String(params.page));

  const query = search.toString();
  return query ? `/search?${query}` : "/search";
}

export function hasActiveFilters(filters: SearchFilters): boolean {
  return Boolean(
    filters.q ||
    filters.category ||
    filters.group ||
    filters.city ||
    filters.inStockOnly ||
    filters.minPriceMinor != null ||
    filters.maxPriceMinor != null ||
    filters.condition != null ||
    filters.payOnDeliveryOnly ||
    filters.dealsOnly,
  );
}
