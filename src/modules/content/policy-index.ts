import type { PolicySlug } from "./policy-types";

/**
 * The four policy pages, as paths and labels only.
 *
 * This is the only policy module a client bundle may import: it carries no prose,
 * so the site footer does not ship the full text of the privacy policy, terms,
 * merchant rules and prohibited-items list to every visitor of every page.
 * `./policy` holds the documents and the checks that read them — importing it
 * from a component costs about 12 KB gzipped on the shared bundle, which is what
 * pushed `/product/:slug` and `/store/:slug` over budget the first time the
 * footer linked to these pages.
 */
export const POLICY_INDEX: ReadonlyArray<{
  slug: PolicySlug;
  path: string;
  shortTitle: string;
}> = [
  { slug: "privacy", path: "/privacy", shortTitle: "Privacy" },
  { slug: "terms", path: "/terms", shortTitle: "Terms" },
  { slug: "merchant-rules", path: "/merchant-rules", shortTitle: "Merchant rules" },
  { slug: "prohibited-items", path: "/prohibited-items", shortTitle: "Prohibited items" },
  { slug: "buyer-safety", path: "/buyer-safety", shortTitle: "Buying safely" },
];
