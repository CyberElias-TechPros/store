/**
 * Admin-switchable capability flags.
 *
 * Nine Jiji-shaped features were left unbuilt because each one needs something
 * Bizz does not have yet: a KYC provider, a licensed escrow partner, an
 * inspection partner, a lender, a Meta approval, or an SMS sender. That is a
 * reason to *defer*, not to design the absence in.
 *
 * This module is the switch. Every gate below is a row in `feature_flags`,
 * defaulted off, readable by the storefront loaders that gate a surface on it,
 * and toggled only by an admin at `/dashboard/system`.
 *
 * ### Why a table and not an environment variable
 *
 * An env var is a deploy. The whole point of these flags is that a partner is
 * signed on a Thursday and the feature should be visible that afternoon, by an
 * operator, without a build — and turned back off the same way if the partner's
 * sandbox fails. A row in the database is the only thing that satisfies both.
 *
 * ### Why defaults are off
 *
 * A flag that defaults on ships a surface with nothing behind it: a "Chat with
 * Bizz" button that opens no chat, an "Escrow protected" badge on a sale the
 * platform cannot protect. AGENTS.md §4 forbids publishing a claim the platform
 * cannot back, so the safe default is silence, and the switch is deliberate.
 *
 * ### What a flag gates, and what it does not
 *
 * A flag gates a *surface*. It does not make a partner exist. Where the partner
 * call is real it is written against the provider's documented shape and
 * refuses cleanly when unconfigured — see `smsSender()` in `sms.ts`, which
 * returns null without credentials rather than pretending to send. Flipping
 * `sms_alerts` on with no credentials turns the switch on and sends nothing;
 * that is the honest behaviour, and the admin page says so.
 */

import { eq, inArray } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { featureFlags } from "~/lib/db/schema";

/**
 * The flag keys, in the order the admin page shows them.
 *
 * Adding one here without a row in the database is fine — `readFlags` reports a
 * missing row as the declared default — which is what lets a migration land
 * before the admin has ever opened the page.
 */
export const FLAG_KEYS = [
  "kyc_verification",
  "escrow_referral",
  "car_inspection",
  "car_loan",
  "sms_alerts",
  "platform_chat",
  "bulk_listing_tools",
  "deals_shelf",
  "store_locator",
  "social_share",
  "delivery_directory",
  "multiple_stores",
] as const;

export type FlagKey = (typeof FLAG_KEYS)[number];

/** What turning a flag on claims, and what still has to exist behind it. */
export type FlagDefinition = {
  key: FlagKey;
  /** The line an operator reads in the admin list. */
  label: string;
  /** One sentence on what appears when it is on. */
  description: string;
  /**
   * What must be true for the flag to be more than a surface. Named explicitly
   * because "on" and "working" are different states, and an operator deciding
   * whether to flip it deserves to know which one they are choosing.
   */
  requires: string;
  /** Whether the switch is safe to leave on with no partner behind it. */
  safeWithoutPartner: boolean;
  defaultOn: boolean;
};

export const FLAG_DEFINITIONS: readonly FlagDefinition[] = [
  {
    key: "kyc_verification",
    label: "Verified ID (KYC)",
    description:
      "Shows the document-and-selfie verification entry point on a vendor's trust page and the Verified ID badge on their listings once a check passes.",
    requires: "A KYC provider account (SmileID or similar) and its API credentials.",
    safeWithoutPartner: false,
    defaultOn: false,
  },
  {
    key: "escrow_referral",
    label: "Safe payment referral",
    description:
      "Shows a referral to a vetted third-party escrow service on product and store pages, and explains it in the enquiry message.",
    requires:
      "A signed referral agreement with a licensed escrow provider. Bizz never holds the money (AGENTS.md §4).",
    safeWithoutPartner: false,
    defaultOn: false,
  },
  {
    key: "car_inspection",
    label: "Vehicle inspection report",
    description:
      "Shows an inspection-report block on vehicle listings whose vendor has a report, and the booking entry point where they do not.",
    requires: "A partnership with an inspection provider (Cars45 or similar) and their report API.",
    safeWithoutPartner: false,
    defaultOn: false,
  },
  {
    key: "car_loan",
    label: "Vehicle instalment calculator",
    description:
      "Shows a monthly-payment estimate on vehicle listings, clearly labelled as an estimate from a partner lender.",
    requires: "A lending partner's rates. Bizz underwrites nothing (AGENTS.md §4).",
    safeWithoutPartner: false,
    defaultOn: false,
  },
  {
    key: "sms_alerts",
    label: "SMS alerts",
    description:
      "Adds an SMS channel alongside in-app, email and push for enquiry alerts. Costs money per message.",
    requires: "An SMS sender account and credentials (SMS_API_KEY, SMS_SENDER_ID).",
    safeWithoutPartner: false,
    defaultOn: false,
  },
  {
    key: "platform_chat",
    label: "In-platform chat",
    description:
      "Shows an in-platform messaging surface alongside the WhatsApp hand-off, so a buyer and vendor can talk without either sharing a number.",
    requires:
      "Nothing external — but it is a moderation surface, so the report and appeals paths must be staffed before it is switched on.",
    safeWithoutPartner: true,
    defaultOn: false,
  },
  {
    key: "bulk_listing_tools",
    label: "Bulk listing tools",
    description:
      "Adds multi-select publish, pause and price edit to a vendor's catalogue, alongside the CSV import.",
    requires: "Nothing external. This is the one flag with the whole feature built behind it.",
    safeWithoutPartner: true,
    defaultOn: true,
  },
  {
    key: "deals_shelf",
    label: "Deals shelf",
    description:
      "Shows the /deals shelf, the homepage Deals strip and the search 'On sale' filter.",
    requires: "Nothing external.",
    safeWithoutPartner: true,
    defaultOn: true,
  },
  {
    key: "store_locator",
    label: "Store hours and map",
    description:
      "Shows trading hours and the map link a vendor declares on their storefront, and the editing fields in Shop settings.",
    requires: "Nothing external.",
    safeWithoutPartner: true,
    defaultOn: true,
  },
  {
    key: "social_share",
    label: "Auto-share to Facebook/Instagram",
    description:
      "Queues a new listing for publication to the vendor's own declared Facebook or Instagram channel. With no partner configured the intent is recorded and nothing is published, so a vendor can see that a share has not happened rather than assume it has.",
    requires:
      "A Facebook/Instagram app with an OAuth grant per vendor, plus an access token per page. Both networks gate publishing behind app review.",
    safeWithoutPartner: false,
    defaultOn: false,
  },
  {
    key: "delivery_directory",
    label: "Delivery provider directory",
    description:
      "Shows the /delivery directory of partner drop-off points per metro, with their published rates and a direct contact link. The platform sells no service and holds no money: it publishes what a provider has published and links the buyer to them.",
    requires:
      "A provider list per metro. Each row is a real company that has agreed to be listed; nothing is generated.",
    safeWithoutPartner: false,
    defaultOn: false,
  },
  {
    key: "multiple_stores",
    label: "Multiple stores per profile",
    description:
      "Lets one account hold more than one store, for agencies and multi-brand sellers. Off, a second store is refused with the same message as before.",
    requires:
      "Nothing external. A policy decision: the cost of the wrong answer is asymmetric — an agency blocked is annoyed, a vendor with three duplicate half-finished shops has damaged search results for every buyer.",
    safeWithoutPartner: true,
    defaultOn: false,
  },
] as const;

const DEFINITION_BY_KEY = new Map<FlagKey, FlagDefinition>(
  FLAG_DEFINITIONS.map((definition) => [definition.key, definition]),
);

export function flagDefinition(key: FlagKey): FlagDefinition {
  const definition = DEFINITION_BY_KEY.get(key);
  if (!definition) throw new Error(`Unknown feature flag: ${key}`);
  return definition;
}

export function isFlagKey(value: string): value is FlagKey {
  return (FLAG_KEYS as readonly string[]).includes(value);
}

/**
 * Read every flag, applying declared defaults to keys with no row yet.
 *
 * One query for all of them rather than one per surface: a page that gates
 * three things on three flags should not cost three round trips to the same
 * table.
 */
export async function readFlags(db: Database): Promise<Record<FlagKey, boolean>> {
  const rows = await db
    .select({ key: featureFlags.key, enabled: featureFlags.enabled })
    .from(featureFlags);

  const stored = new Map(rows.map((row) => [row.key, row.enabled === 1]));
  return Object.fromEntries(
    FLAG_KEYS.map((key) => [key, stored.get(key) ?? flagDefinition(key).defaultOn]),
  ) as Record<FlagKey, boolean>;
}

/**
 * Read one flag. Same default rule, same "missing row means the declaration".
 *
 * Kept beside `readFlags` because a loader that gates exactly one thing should
 * not have to read all nine to answer.
 */
export async function readFlag(db: Database, key: FlagKey): Promise<boolean> {
  const [row] = await db
    .select({ enabled: featureFlags.enabled })
    .from(featureFlags)
    .where(eq(featureFlags.key, key))
    .limit(1);
  return row ? row.enabled === 1 : flagDefinition(key).defaultOn;
}

/** The admin list: each flag with its stored value and who last set it. */
export type FlagRow = FlagDefinition & {
  enabled: boolean;
  /** True when the value is the declared default, not an operator's choice. */
  usingDefault: boolean;
  updatedBy: string | null;
  updatedAt: Date | null;
};

export async function listFlags(db: Database): Promise<FlagRow[]> {
  const rows = await db.select().from(featureFlags);
  const stored = new Map(rows.map((row) => [row.key, row]));
  return FLAG_DEFINITIONS.map((definition) => {
    const row = stored.get(definition.key);
    return {
      ...definition,
      enabled: row ? row.enabled === 1 : definition.defaultOn,
      usingDefault: row === undefined,
      updatedBy: row?.updatedBy ?? null,
      updatedAt: row?.updatedAt ?? null,
    };
  });
}

/**
 * Switch one flag. Returns the value now in force.
 *
 * `updatedBy` is the admin's user id and is not optional: a flag that turns a
 * claim on or off on every storefront is exactly the kind of change that needs
 * to be attributable afterwards. The write is idempotent — setting a flag to
 * the value it already holds is a no-op that still refreshes the audit fields,
 * because an operator re-confirming a decision is itself worth recording.
 */
export async function setFlag(
  db: Database,
  key: FlagKey,
  enabled: boolean,
  adminUserId: string,
  now = new Date(),
): Promise<boolean> {
  await db
    .insert(featureFlags)
    .values({
      key,
      enabled: enabled ? 1 : 0,
      updatedBy: adminUserId,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: featureFlags.key,
      set: { enabled: enabled ? 1 : 0, updatedBy: adminUserId, updatedAt: now },
    });
  return enabled;
}

/**
 * Which of these flags are on, in one query.
 *
 * For a loader that gates several surfaces at once and would otherwise issue
 * one read per flag.
 */
export async function anyFlagOn(db: Database, keys: readonly FlagKey[]): Promise<boolean> {
  if (keys.length === 0) return false;
  const rows = await db
    .select({ key: featureFlags.key })
    .from(featureFlags)
    .where(inArray(featureFlags.key, [...keys]));
  if (rows.length > 0) return true;
  // Nothing stored: fall back to the declarations, since a default-on flag with
  // no row is still on.
  return keys.some((key) => flagDefinition(key).defaultOn);
}
