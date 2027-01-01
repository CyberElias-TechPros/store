/**
 * Partner-gated blocks: escrow, vehicle inspection and vehicle finance.
 *
 * Each of these needs a partner Bizz does not have yet. That is a reason to
 * defer, not to design the absence in — so the block is built, the shape of the
 * data is real, and what it needs is a partner name and a URL. Those live in
 * env, and with no env the block renders nothing at all rather than a link to
 * nowhere.
 *
 * This is the distinction that keeps the feature honest:
 *
 * - **On with a partner configured** — a real block with a real destination.
 * - **On with no partner** — nothing. Not a disabled button, not "coming soon":
 *   a dead link on a public page is worse than an absent one, and AGENTS.md §4
 *   forbids publishing a claim the platform cannot back.
 * - **Off** — nothing, which is the default.
 */

import type { FlagKey } from "~/modules/platform/flags";

/** What a partner block needs before it may render. */
export type PartnerConfig = {
  /** Shown as the block's heading and in the disclosure line. */
  partnerName: string;
  /** Where the buyer goes. Must be absolute and https. */
  url: string;
  /** One sentence on what the partner does, in the platform's voice. */
  blurb: string;
};

/**
 * Read one partner block's configuration, or null when it is incomplete.
 *
 * The rule is that a block renders only when *every* field is present and the
 * URL is a usable https one. A partner name with no URL is a claim without a
 * destination, and a URL with no partner name is a link to an unnamed third
 * party — both are worse than nothing.
 */
/**
 * The shape `partnerConfig` reads: a bag of optional string values.
 *
 * `Env` satisfies this structurally — it has optional string fields — but not
 * by index signature, so the parameter is written as an index of unknown and
 * callers pass their environment through. That is why every value is narrowed
 * below rather than trusted.
 */
export type PartnerEnv = { [key: string]: unknown };

export function partnerConfig(
  // Either the running environment or a fixture of the same shape. Each value
  // is narrowed below, so a binding sitting at one of these keys is a
  // misconfiguration rather than a crash in a public loader.
  env: CloudflareEnvironment | PartnerEnv,
  prefix: "ESCROW" | "INSPECTION" | "FINANCE",
): PartnerConfig | null {
  // `Env` is not a plain string record — it carries bindings too — so each
  // value is read as unknown and narrowed here. A non-string at one of these
  // keys is a misconfiguration, not a reason to throw in a public loader.
  // Each value is read as unknown and narrowed here, so a binding sitting at
  // one of these keys is a misconfiguration rather than a crash in a public
  // loader. A non-string is treated as absent, which is the same as unset.
  const source = env as unknown as PartnerEnv;
  const read = (suffix: string): string | undefined => {
    const value = source[`${prefix}_${suffix}`];
    return typeof value === "string" ? value : undefined;
  };
  const partnerName = read("PARTNER")?.trim();
  const url = read("URL")?.trim();
  const blurb = read("BLURB")?.trim();
  if (!partnerName || !url || !blurb) return null;
  // A partner link is followed by a buyer who has been told it is safe. A
  // non-https destination is not, and a relative one would point at Bizz
  // itself — which would be the platform vouching for its own page.
  if (!url.startsWith("https://")) return null;
  return { partnerName, url, blurb };
}

/**
 * The disclosure every partner block carries.
 *
 * Not a courtesy: Bizz earns nothing from these referrals today, and saying so
 * is the difference between a recommendation and an advertisement. It also
 * states the one thing a buyer needs to know — that the money moves between the
 * buyer and the seller, and Bizz is not a party to it.
 */
export function partnerDisclosure(kind: "escrow" | "inspection" | "finance"): string {
  switch (kind) {
    case "escrow":
      return "Bizz does not hold the money. Payment goes through the partner below, which holds it until you confirm delivery.";
    case "inspection":
      return "The report is the partner's, not Bizz's. Bizz does not inspect vehicles.";
    case "finance":
      return "An estimate from a lending partner, not an offer. Bizz does not lend.";
  }
}

/**
 * The flag a partner block belongs to, so a route can gate on the right switch.
 */
export const PARTNER_FLAG: Record<"escrow" | "inspection" | "finance", FlagKey> = {
  escrow: "escrow_referral",
  inspection: "car_inspection",
  finance: "car_loan",
};

/**
 * The three vehicle-finance figures, computed once.
 *
 * A monthly payment on a reducing balance, which is what a Nigerian car loan
 * actually is. Pure so it can be tested: an arithmetic error here is a buyer
 * budgeting against a number that was never true.
 */
export function monthlyPayment(input: {
  /** The vehicle price in major units, as a vendor writes it. */
  price: number;
  /** Annual rate as a percentage, e.g. 24 for 24%. */
  annualRatePercent: number;
  /** Term in months. */
  months: number;
}): number {
  const { price, annualRatePercent, months } = input;
  if (!(price > 0) || !(months > 0)) return 0;
  const monthlyRate = annualRatePercent / 100 / 12;
  // A zero rate is a real product (0% finance), and the general formula
  // divides by zero at it — so it is a case, not an edge.
  if (monthlyRate === 0) return price / months;
  const factor = Math.pow(1 + monthlyRate, months);
  return (price * monthlyRate * factor) / (factor - 1);
}

/**
 * The deposit a buyer pays up front, given a percentage.
 *
 * Rounded to the nearest naira: a deposit of ₦1,234,567.89 is not a number a
 * buyer can pay, and rounding is the honest presentation of an estimate.
 */
export function depositFor(price: number, depositPercent: number): number {
  if (!(price > 0) || !(depositPercent > 0)) return 0;
  return Math.round((price * depositPercent) / 100);
}
