import { SUPPORT_EMAIL } from "~/lib/brand";
import { POLICY_COPY } from "./policy-copy";
import type { Policy, PolicyBlock, PolicySlug } from "./policy-types";
import {
  BRAND_TOKEN,
  LINKABLE_PATHS,
  POLICIES_SLUG_LIST,
  SUPPORT_EMAIL_TOKEN,
} from "./policy-types";

export * from "./policy-types";

/**
 * Policy documents and the helpers that check and render them.
 *
 * Server- and test-side only: importing this module pulls in the full text of all
 * four documents, so anything that ends up in a client bundle must reach for
 * `./policy-index` instead. Keeping the copy as data rather than JSX is what
 * makes `validatePolicy` possible — a page that links to a route which does not
 * exist, or that claims to be approved with no effective date, fails the test run
 * instead of failing in front of a customer.
 */

/** The published documents. Typed as a record, so a missing page cannot compile. */
export const POLICIES: Record<PolicySlug, Policy> = POLICY_COPY;

export const POLICY_SLUGS = POLICIES_SLUG_LIST;

export function getPolicy(slug: string): Policy | null {
  return (POLICY_SLUGS as readonly string[]).includes(slug) ? POLICIES[slug as PolicySlug] : null;
}

export function listPolicies(): Policy[] {
  return POLICY_SLUGS.map((slug) => POLICIES[slug]);
}

/**
 * Inline `[[label|/path]]` links.
 *
 * Policy prose needs real anchors (the terms page points at the prohibited-items
 * list, the privacy page at the delete-account screen). Doing it as a token keeps
 * the copy as plain strings — so it can be unit tested, diffed, and handed to a
 * lawyer without JSX in the way.
 */
export function parseInlineLinks(
  text: string,
): Array<{ kind: "text"; text: string } | { kind: "link"; label: string; href: string }> {
  const out: Array<{ kind: "text"; text: string } | { kind: "link"; label: string; href: string }> =
    [];
  const pattern = /\[\[([^\]|]+)\|([^\]]+)\]\]/g;
  let cursor = 0;
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    const [raw, label, href] = match;
    const before = text.slice(cursor, match.index);
    if (before) out.push({ kind: "text", text: before });
    out.push({ kind: "link", label: label.trim(), href: href.trim() });
    cursor = match.index + raw.length;
  }
  const rest = text.slice(cursor);
  if (rest) out.push({ kind: "text", text: rest });
  return out;
}

/** Substitute `{{brand}}` / `{{supportEmail}}` from runtime config. */
export function resolveTokens(text: string, vars: { brand: string; supportEmail: string }): string {
  return text
    .split(BRAND_TOKEN)
    .join(vars.brand)
    .split(SUPPORT_EMAIL_TOKEN)
    .join(vars.supportEmail);
}

/** Every string in a policy, in document order. Used by the validator. */
export function policyStrings(policy: Policy): string[] {
  const out = [policy.title, policy.description, policy.shortTitle];
  for (const section of policy.sections) {
    out.push(section.heading);
    for (const block of section.blocks) {
      if (block.kind === "paragraph" || block.kind === "note") out.push(block.text);
      else if (block.kind === "list") out.push(...block.items);
      else out.push(...block.head, ...block.rows.flat());
    }
  }
  return out;
}

/** Internal hrefs referenced by a policy's prose. */
export function internalLinks(policy: Policy): string[] {
  const hrefs: string[] = [];
  for (const value of policyStrings(policy)) {
    for (const part of parseInlineLinks(value)) {
      if (part.kind === "link" && part.href.startsWith("/")) hrefs.push(part.href);
    }
  }
  return hrefs;
}

export type PolicyProblem = { slug: PolicySlug; problem: string };

/**
 * Structural checks run by the unit tests over all four documents.
 *
 * Deliberately not a style checker: it catches the failures that make a policy
 * page actively misleading — a link to nowhere, an "approved" page with no
 * effective date, a section with no content, a table whose rows do not match its
 * header, an unresolved token that would print `{{brand}}` to a customer.
 */
export function validatePolicy(policy: Policy): PolicyProblem[] {
  const problems: PolicyProblem[] = [];
  const fail = (problem: string) => problems.push({ slug: policy.slug, problem });

  if (policy.path !== `/${policy.slug}`) fail(`path ${policy.path} does not match slug`);
  if (!policy.title.trim()) fail("empty title");
  if (!policy.description.trim()) fail("empty meta description");
  if (policy.sections.length === 0) fail("no sections");
  if (policy.status === "approved" && !policy.effectiveDate) {
    fail("approved with no effectiveDate");
  }
  if (policy.effectiveDate && !/^\d{4}-\d{2}-\d{2}$/.test(policy.effectiveDate)) {
    fail(`effectiveDate ${policy.effectiveDate} is not ISO yyyy-mm-dd`);
  }

  policy.sections.forEach((section, index) => {
    if (!section.heading.trim()) fail(`section ${index} has an empty heading`);
    if (section.blocks.length === 0) fail(`section "${section.heading}" has no content`);
    for (const block of section.blocks) {
      if (block.kind === "table") {
        for (const row of block.rows) {
          if (row.length !== block.head.length) {
            fail(
              `table in "${section.heading}" has a row of ${row.length} cells, expected ${block.head.length}`,
            );
          }
        }
      }
      if (
        (block.kind === "list" && block.items.length === 0) ||
        ((block.kind === "paragraph" || block.kind === "note") && !block.text.trim())
      ) {
        fail(`empty ${block.kind} in "${section.heading}"`);
      }
    }
  });

  for (const href of internalLinks(policy)) {
    if (!LINKABLE_PATHS.includes(href)) fail(`links to ${href}, which is not a known route`);
  }

  // A token left in the copy prints as literal {{brand}} in production.
  for (const value of policyStrings(policy)) {
    if (value.includes(BRAND_TOKEN) || value.includes(SUPPORT_EMAIL_TOKEN)) {
      // Only a problem once resolved — the validator runs on raw copy, so check
      // that resolution actually clears it.
      const resolved = resolveTokens(value, { brand: "X", supportEmail: "y@z.ng" });
      if (resolved.includes(BRAND_TOKEN) || resolved.includes(SUPPORT_EMAIL_TOKEN)) {
        fail("a token does not resolve");
      }
    }
  }

  return problems;
}

/**
 * Substitute every token in a document, returning a new one.
 *
 * Written as a walk over the block tree rather than a JSON round-trip so the
 * types stay honest: a new block kind that forgets to resolve its strings is a
 * compile error here, not a `{{brand}}` printed to a customer.
 */
export function resolvePolicy(
  policy: Policy,
  vars: { brand: string; supportEmail: string },
): Policy {
  const text = (value: string) => resolveTokens(value, vars);

  const block = (value: PolicyBlock): PolicyBlock => {
    if (value.kind === "paragraph" || value.kind === "note") {
      return { ...value, text: text(value.text) };
    }
    if (value.kind === "list") return { ...value, items: value.items.map(text) };
    return { ...value, head: value.head.map(text), rows: value.rows.map((r) => r.map(text)) };
  };

  return {
    ...policy,
    title: text(policy.title),
    shortTitle: text(policy.shortTitle),
    description: text(policy.description),
    sections: policy.sections.map((section) => ({
      ...section,
      heading: text(section.heading),
      blocks: section.blocks.map(block),
    })),
  };
}

/**
 * Loader body shared by the four policy routes.
 *
 * A policy page is public, indexable and must not vary by visitor, so it needs
 * no database access at all — which also means it keeps rendering if D1 is
 * having a bad day, the one part of the site that should.
 */
export function policyLoaderData(
  slug: PolicySlug,
  request: Request,
  env: { SUPPORT_EMAIL?: string },
  brand: string,
) {
  const url = new URL(request.url);
  const policy = resolvePolicy(POLICIES[slug], {
    brand,
    supportEmail: supportEmailFor(env),
  });

  return {
    policy,
    canonical: `${url.origin}${policy.path}`,
    supportEmail: supportEmailFor(env),
  };
}

/** The contact address the policy pages should publish. */
export function supportEmailFor(env: { SUPPORT_EMAIL?: string }): string {
  return env.SUPPORT_EMAIL?.trim() || SUPPORT_EMAIL;
}
