/**
 * Money helpers — integer minor units only, never floats
 * (docs/implementation-plan.md D10).
 */

const MINOR_UNITS: Record<string, number> = {
  NGN: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  GHS: 2,
  KES: 2,
  ZAR: 2,
  CAD: 2,
  AED: 2,
  XOF: 0,
  XAF: 0,
  JPY: 0,
};

export const SUPPORTED_CURRENCIES = Object.keys(MINOR_UNITS);

/** Currencies that are conventionally displayed without decimal places. */
const NO_DECIMAL_DISPLAY = new Set(["NGN", "XOF", "XAF", "JPY"]);

export function minorUnitsFor(currency: string): number {
  return MINOR_UNITS[currency.toUpperCase()] ?? 2;
}

/** Parse a user-entered amount ("35,000", "₦35000.50") into integer minor units. */
export function toMinorUnits(input: string | number, currency: string): number {
  const units = minorUnitsFor(currency);
  const raw = typeof input === "number" ? input : Number.parseFloat(input.replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(raw)) {
    throw new Error(`Invalid amount: ${String(input)}`);
  }
  return Math.round(raw * 10 ** units);
}

/** Building one is most of the cost of using one, and a page shows dozens of prices. */
const formatters = new Map<string, Intl.NumberFormat>();

/** Format minor units for display, e.g. formatMoney(3500000, "NGN") => "₦35,000". */
export function formatMoney(amountMinor: number, currency: string): string {
  const code = currency.toUpperCase();
  const units = minorUnitsFor(code);
  const fractionDigits = NO_DECIMAL_DISPLAY.has(code) ? 0 : units;
  const major = amountMinor / 10 ** units;
  try {
    let formatter = formatters.get(code);
    if (!formatter) {
      formatter = new Intl.NumberFormat("en-NG", {
        style: "currency",
        currency: code,
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits,
      });
      formatters.set(code, formatter);
    }
    return formatter.format(major);
  } catch {
    return `${code} ${major.toFixed(fractionDigits)}`;
  }
}
