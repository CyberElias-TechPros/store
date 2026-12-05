import { COUNTRIES } from "./countries";

/** `"NG"` → `"234"`; unknown or missing country falls back to Nigeria. */
export function dialDigitsForCountry(countryCode: string | null | undefined): string {
  const match = COUNTRIES.find((c) => c.code === (countryCode ?? "").toUpperCase());
  return (match?.dialCode ?? "+234").replace(/\D/g, "");
}

/**
 * Turn whatever a vendor types into the E.164 number buyers' chats will open.
 *
 * The forgiving cases matter more than the strict ones, because a number that
 * *looks* valid but points at somebody else is the worst outcome a WhatsApp
 * storefront can have — every enquiry silently goes to a stranger:
 *
 *  - `+234 801 234 5678`, `+44 7700 900123` → kept as typed (explicitly international)
 *  - `00234…`             → `+234…` (00 is the international prefix in most of Africa/Europe)
 *  - `08012345678`        → `+2348012345678` (national format with the trunk 0)
 *  - `8012345678`         → `+2348012345678` (national format *without* the 0 — the
 *                            way Nigerians most often write a number; previously this
 *                            became `+8012345678`, a wrong number nobody could notice)
 *  - `2348012345678`      → `+2348012345678` (country code typed without the plus)
 *
 * Returns `""` for empty input. Anything else is `+` plus the digits — the
 * caller still validates against the E.164 shape and `normalizeWhatsAppNumber`.
 */
export function toWhatsAppE164(raw: string, countryCode: string | null | undefined): string {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  if (trimmed.startsWith("+")) return `+${digits}`;
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;

  const cc = dialDigitsForCountry(countryCode);
  if (digits.startsWith("0")) return `+${cc}${digits.slice(1)}`;
  // Country code typed without the plus: "2348012345678". National numbers
  // are at most 10 significant digits everywhere this marketplace operates,
  // so anything longer that already starts with the country's code is
  // international, not a national number that happens to begin with "234".
  if (digits.startsWith(cc) && digits.length > 10) return `+${digits}`;
  // Short enough to be a national number: the person left off both the 0 and
  // the country code. Prefix the store's country.
  if (digits.length <= 10) return `+${cc}${digits}`;
  return `+${digits}`;
}
