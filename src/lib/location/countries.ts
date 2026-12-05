import { COUNTRY_DATA } from "./countries.generated";

/**
 * Every country, from the open dataset behind the location tables (see
 * scripts/locations/build.mjs). The list is generated; this module is the
 * stable face of it. States and cities are too many to ship to the browser —
 * they live in the `states` / `cities` tables and come through
 * `/api/v1/locations`.
 */
export interface Country {
  /** ISO 3166-1 alpha-2 (NG, GH, GB). What `stores.country` holds. */
  code: string;
  name: string;
  flag: string;
  /** ISO 4217 (NGN). Empty for the handful of territories without one. */
  currency: string;
  currencySymbol: string;
  /** "+234". Empty where the dataset has no dialling code. */
  dialCode: string;
}

/** Nigeria first, then the markets this site most often trades with, then A–Z. */
export const COUNTRIES: Country[] = COUNTRY_DATA.map((c) => ({ ...c }));

/** The home market: what a store belongs to until it says otherwise. */
export const HOME_COUNTRY: Country = COUNTRIES[0]!;

const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));

/** Unknown or missing codes fall back to the home market. */
export function getCountryByCode(code: string | null | undefined): Country {
  if (!code) return HOME_COUNTRY;
  return BY_CODE.get(code.trim().toUpperCase()) ?? HOME_COUNTRY;
}

/** Strict lookup — null when the code is not a country we know. */
export function findCountry(code: string | null | undefined): Country | null {
  if (!code) return null;
  return BY_CODE.get(code.trim().toUpperCase()) ?? null;
}

/**
 * "15 Commerce St, Lekki, Lagos, Nigeria". A state that merely repeats the
 * city ("Lagos, Lagos") is dropped — it reads as a stutter, not an address.
 */
export function formatLocation(opts: {
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
}): string {
  const city = opts.city?.trim() || null;
  const state = opts.state?.trim() || null;
  const parts = [opts.address?.trim() || null, city];
  if (state && (!city || state.toLowerCase() !== city.toLowerCase())) parts.push(state);
  const country = findCountry(opts.country);
  if (country) parts.push(country.name);
  return parts.filter(Boolean).join(", ") || "Global";
}
