import { describe, expect, it } from "vitest";
import {
  BRAND_TOKEN,
  getPolicy,
  internalLinks,
  LINKABLE_PATHS,
  listPolicies,
  parseInlineLinks,
  POLICIES,
  POLICY_SLUGS,
  policyStrings,
  resolvePolicy,
  resolveTokens,
  REVIEW_BANNER,
  SUPPORT_EMAIL_TOKEN,
  supportEmailFor,
  validatePolicy,
  type Policy,
} from "~/modules/content/policy";
import { SUPPORT_EMAIL } from "~/lib/brand";

const VARS = { brand: "Market", supportEmail: "help@market.ng" };

describe("the policy set", () => {
  it("publishes the pages launch requires, and the money page", () => {
    // Four were required before launch; buyer-safety joined them because a
    // marketplace whose payment flow is "two strangers in a chat" owes buyers a
    // page that says so in words, not just a sentence under a button.
    expect([...POLICY_SLUGS].sort()).toEqual(
      ["buyer-safety", "merchant-rules", "privacy", "prohibited-items", "terms"].sort(),
    );
    expect(listPolicies()).toHaveLength(5);
  });

  it("has no structural defect in any of them", () => {
    // The real point of storing the copy as data: a broken link, an empty
    // section or an approved page with no date is caught here, not by a
    // customer or a regulator.
    const problems = listPolicies().flatMap(validatePolicy);
    expect(problems).toEqual([]);
  });

  it("keeps every page's status consistent with its effective date", () => {
    // Deliberately not `expect(status).toBe("draft")`. Sign-off is a real act —
    // someone reads the page, flips `status` to "approved" and sets a date — and
    // it must not require editing a test to do it. What has to hold either way
    // is the pairing: a draft claims no date, and an approved page states one.
    for (const policy of listPolicies()) {
      if (policy.status === "draft") {
        expect(policy.effectiveDate, `${policy.slug} is a draft`).toBeNull();
      } else {
        expect(policy.effectiveDate, `${policy.slug} is approved`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
    // This used to assert the opposite — that at least one page was still a
    // draft — because all four shipped unsigned and a suite that let them go
    // live unnoticed would have been checking nothing. Sign-off has now
    // happened, so the invariant flips rather than disappears: the four pages
    // launch requires must all be signed, and nothing may silently revert.
    // Adding a fifth page as a draft is a deliberate act and means editing this
    // list, which is the point — it should not be possible by accident.
    const unsigned = listPolicies()
      .filter((policy) => policy.status !== "approved")
      .map((policy) => policy.slug);
    expect(unsigned, "every published policy must be signed off").toEqual([]);

    // An approved page renders as operative ("Effective <date>") with no draft
    // banner, so a future date would present rules as being in force that are
    // not. The renderer has no "coming into force on X" state, which makes
    // "not in the future" a real constraint rather than a tidy one.
    const today = new Date().toISOString().slice(0, 10);
    for (const policy of listPolicies()) {
      if (policy.status !== "approved") continue;
      expect(
        (policy.effectiveDate ?? "") <= today,
        `${policy.slug} claims to be in force from ${policy.effectiveDate}, which has not happened yet`,
      ).toBe(true);
    }

    // Still asserted even though nothing renders it today: the banner has to be
    // accurate for any page that is ever put back to draft.
    expect(REVIEW_BANNER).toContain("not been reviewed");
  });

  it("resolves getPolicy and refuses anything else", () => {
    expect(getPolicy("privacy")?.title).toBe("Privacy policy");
    expect(getPolicy("prohibited-items")?.path).toBe("/prohibited-items");
    expect(getPolicy("cookies")).toBeNull();
    expect(getPolicy("../terms")).toBeNull();
    expect(getPolicy("")).toBeNull();
  });

  it("says what the software actually does, not what a template says", () => {
    const privacy = policyStrings(POLICIES.privacy).join("\n");
    // Hashed tokens, no passwords, a 30-minute single-use link, one cookie.
    expect(privacy).toContain("SHA-256");
    expect(privacy).toContain("30 minutes");
    expect(privacy).toContain("store_session");
    // The referrer *host* is stored, and saying so is the honest version of
    // "we don't track shoppers".
    expect(privacy).toContain("host of the page it came from");
    expect(privacy).not.toContain("IP address.");
    // Retention has to name the backup window, or the deletion promise is
    // quietly false for 14 days.
    expect(privacy).toContain("14 days");
    // Deletion anonymises rather than drops the row, and the page explains why.
    expect(privacy).toContain("deleted-");
  });

  it("keeps the prohibited list aligned with the report reasons it enforces", () => {
    const prohibited = policyStrings(POLICIES["prohibited-items"]).join("\n").toLowerCase();
    // REPORT_REASONS is what a shopper picks on the report form; each one needs
    // a category here or the moderator has nothing to judge against.
    for (const concept of [
      "counterfeit",
      "weapon",
      "drug",
      "stolen",
      "fake documents",
      "sexual",
      "hacking",
      "pyramid",
      "hate",
    ]) {
      expect(prohibited, `prohibited list should cover "${concept}"`).toContain(concept);
    }
    // Restricted is a real category, not a euphemism: alcohol and food have
    // conditions attached.
    expect(prohibited).toContain("restricted");
    expect(prohibited).toContain("nafdac");
  });
});

describe("validatePolicy", () => {
  const clone = (patch: Partial<Policy> = {}): Policy => ({
    ...POLICIES.privacy,
    ...patch,
  });

  it("rejects a page whose path does not match its slug", () => {
    expect(validatePolicy(clone({ path: "/legal" })).map((p) => p.problem)).toContain(
      "path /legal does not match slug",
    );
  });

  it("rejects an approved page with no effective date", () => {
    const problems = validatePolicy(clone({ status: "approved", effectiveDate: null }));
    expect(problems.map((p) => p.problem)).toContain("approved with no effectiveDate");
  });

  it("rejects a date that is not ISO", () => {
    expect(validatePolicy(clone({ effectiveDate: "1 Dec 2026" })).map((p) => p.problem)).toContain(
      "effectiveDate 1 Dec 2026 is not ISO yyyy-mm-dd",
    );
  });

  it("rejects a section with no content", () => {
    const broken = clone({
      sections: [...POLICIES.privacy.sections, { heading: "TBD", blocks: [] }],
    });
    expect(validatePolicy(broken).map((p) => p.problem)).toContain('section "TBD" has no content');
  });

  it("rejects a link to a route that does not exist", () => {
    const broken = clone({
      sections: [
        {
          heading: "Contact",
          blocks: [{ kind: "paragraph", text: "See [[the export tool|/export-my-data]]." }],
        },
      ],
    });
    expect(validatePolicy(broken).map((p) => p.problem)).toContain(
      "links to /export-my-data, which is not a known route",
    );
  });

  it("rejects a table row that does not match its header", () => {
    const broken = clone({
      sections: [
        {
          heading: "Data",
          blocks: [{ kind: "table", head: ["a", "b"], rows: [["only one"]] }],
        },
      ],
    });
    expect(
      validatePolicy(broken)
        .map((p) => p.problem)
        .join(),
    ).toContain("has a row of 1 cells, expected 2");
  });

  it("accepts every path the copy is allowed to link to", () => {
    expect(LINKABLE_PATHS).toContain("/dashboard/settings");
    for (const slug of POLICY_SLUGS) expect(LINKABLE_PATHS).toContain(`/${slug}`);
    // And every link the four pages actually make is in that list.
    const hrefs = listPolicies().flatMap(internalLinks);
    expect(hrefs.length).toBeGreaterThan(5);
    for (const href of hrefs) expect(LINKABLE_PATHS).toContain(href);
  });
});

describe("parseInlineLinks", () => {
  it("returns plain text untouched", () => {
    expect(parseInlineLinks("nothing to link")).toEqual([
      { kind: "text", text: "nothing to link" },
    ]);
    expect(parseInlineLinks("")).toEqual([]);
  });

  it("splits around a link", () => {
    expect(parseInlineLinks("Go to [[settings|/dashboard/settings]] now")).toEqual([
      { kind: "text", text: "Go to " },
      { kind: "link", label: "settings", href: "/dashboard/settings" },
      { kind: "text", text: " now" },
    ]);
  });

  it("handles several links and trims whitespace", () => {
    const parts = parseInlineLinks("[[ a | /terms ]] and [[b|/privacy]]");
    expect(parts.filter((p) => p.kind === "link")).toEqual([
      { kind: "link", label: "a", href: "/terms" },
      { kind: "link", label: "b", href: "/privacy" },
    ]);
  });

  it("leaves a malformed token alone rather than half-linking it", () => {
    expect(parseInlineLinks("[[label without a pipe]]")).toEqual([
      { kind: "text", text: "[[label without a pipe]]" },
    ]);
  });

  it("keeps external hrefs out of the internal-link check", () => {
    const policy: Policy = {
      ...POLICIES.terms,
      sections: [
        {
          heading: "External",
          blocks: [{ kind: "paragraph", text: "See [[WhatsApp|https://whatsapp.com/legal]]." }],
        },
      ],
    };
    expect(internalLinks(policy)).toEqual([]);
    expect(parseInlineLinks("[[WhatsApp|https://whatsapp.com/legal]]")).toEqual([
      { kind: "link", label: "WhatsApp", href: "https://whatsapp.com/legal" },
    ]);
  });
});

describe("token resolution", () => {
  it("substitutes brand and support email everywhere in a document", () => {
    const resolved = resolvePolicy(POLICIES.privacy, VARS);
    const text = policyStrings(resolved).join("\n");
    expect(text).not.toContain(BRAND_TOKEN);
    expect(text).not.toContain(SUPPORT_EMAIL_TOKEN);
    expect(text).toContain("Market");
    expect(text).toContain("help@market.ng");
    // Titles and the meta description are copy too.
    expect(resolved.description).toContain("Market");
  });

  it("does not mutate the source document", () => {
    const before = policyStrings(POLICIES.privacy).join("\n");
    resolvePolicy(POLICIES.privacy, VARS);
    expect(policyStrings(POLICIES.privacy).join("\n")).toBe(before);
    expect(POLICIES.privacy.description).toContain(BRAND_TOKEN);
  });

  it("resolves tokens inside list items and table cells", () => {
    const resolved = resolvePolicy(POLICIES["merchant-rules"], VARS);
    const cells = resolved.sections
      .flatMap((s) => s.blocks)
      .filter((b) => b.kind === "table")
      .flatMap((b) => (b.kind === "table" ? b.rows.flat() : []));
    expect(cells.join("\n")).not.toContain("{{");
    const items = resolved.sections
      .flatMap((s) => s.blocks)
      .filter((b) => b.kind === "list")
      .flatMap((b) => (b.kind === "list" ? b.items : []));
    expect(items.join("\n")).not.toContain("{{");
  });

  it("falls back to the brand constant and honours an env override", () => {
    expect(supportEmailFor({})).toBe(SUPPORT_EMAIL);
    expect(supportEmailFor({ SUPPORT_EMAIL: "" })).toBe(SUPPORT_EMAIL);
    expect(supportEmailFor({ SUPPORT_EMAIL: "   " })).toBe(SUPPORT_EMAIL);
    expect(supportEmailFor({ SUPPORT_EMAIL: "help@real.ng" })).toBe("help@real.ng");
    expect(resolveTokens("{{brand}} {{supportEmail}}", VARS)).toBe("Market help@market.ng");
  });
});
