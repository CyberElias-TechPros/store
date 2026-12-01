/**
 * Policy types and constants.
 *
 * This module must stay free of the documents themselves. The site footer links
 * to the policy pages, so it is in the client bundle of *every* public route; if
 * it reached the copy through an import chain, all four documents would ship to
 * every shopper on every page and push the two heaviest public routes over their
 * bundle budget. The footer needs four paths and four labels: `./policy-index`
 * supplies exactly that, and nothing here pulls in the prose.
 */

export type PolicyBlock =
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "note"; text: string };

export type PolicySection = { heading: string; blocks: PolicyBlock[] };

export type PolicyStatus = "draft" | "approved";

export type Policy = {
  slug: PolicySlug;
  /** Absolute path, so footers, sitemaps and the validator agree on one form. */
  path: string;
  title: string;
  /** Footer/tab label. */
  shortTitle: string;
  description: string;
  status: PolicyStatus;
  /** ISO date. Required once `status` is `approved`. */
  effectiveDate: string | null;
  sections: PolicySection[];
};

export const POLICIES_SLUG_LIST = [
  "privacy",
  "terms",
  "merchant-rules",
  "prohibited-items",
  "buyer-safety",
] as const;

export type PolicySlug = (typeof POLICIES_SLUG_LIST)[number];

import { POLICY_COPY } from "./policy-copy";

/** The published documents. Typed as a record, so a missing page cannot compile. */
export const POLICIES: Record<PolicySlug, Policy> = POLICY_COPY;

/** Shown above any page that has not been signed off. Never delete silently. */
export const REVIEW_BANNER =
  "Draft for review — this page describes what the software does today. It has not been reviewed by the founder or a lawyer, and it is not yet the version we will rely on at launch.";

/**
 * Internal paths policy copy is allowed to link to. Anything else fails
 * validation, because a policy page that 404s on its own "contact us" link is
 * the kind of defect nobody notices until a regulator does.
 */
export const LINKABLE_PATHS: readonly string[] = [
  "/",
  "/how-it-works",
  "/login",
  "/search",
  "/dashboard",
  "/dashboard/settings",
  "/dashboard/reports",
  "/healthz",
  ...POLICIES_SLUG_LIST.map((slug) => `/${slug}`),
];

export const SUPPORT_EMAIL_TOKEN = "{{supportEmail}}";
export const BRAND_TOKEN = "{{brand}}";
