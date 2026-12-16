/**
 * The skill library, assembled.
 *
 * Fifteen skills, each a long-form pack written for this product, each backed by a
 * list of ten or more live repositories whose content was read as reference
 * (`sources/<id>.json`, resolved by `scripts/skills/sync-sources.mjs`). Nothing
 * from those repositories is vendored: the repository's no-foreign-source rule
 * stands, so what is stored is a citation and what is shipped is Bizz's own
 * expression of the rule.
 *
 * Why a registry rather than prompts scattered through the code: the AI feature
 * register is a legal artifact as much as an engineering one. A data-subject
 * request, an auditor, or the next maintainer should be able to ask "what does
 * the model see, what may it say, and who overrides it" and get an answer from
 * one place — `GET /api/v1/skills` — instead of grepping for template literals.
 */

import catalogue from "./catalogue.json";
import { SKILL_BRIEFS, type SkillBrief, type SkillId } from "./brief";

import listingCopyPack from "./packs/listing-copy.md?raw";
import productPhotoPack from "./packs/product-photo-review.md?raw";
import marketplaceSeoPack from "./packs/marketplace-seo.md?raw";
import searchRelevancePack from "./packs/search-relevance.md?raw";
import trustAndSafetyPack from "./packs/trust-and-safety.md?raw";
import reviewIntegrityPack from "./packs/review-integrity.md?raw";
import pricingPack from "./packs/pricing-and-promotions.md?raw";
import buyerSupportPack from "./packs/buyer-support.md?raw";
import sellerOnboardingPack from "./packs/seller-onboarding.md?raw";
import catalogueOpsPack from "./packs/catalogue-ops.md?raw";
import analyticsPack from "./packs/analytics-insight.md?raw";
import policyPack from "./packs/policy-compliance.md?raw";
import microcopyPack from "./packs/microcopy.md?raw";
import mobileParityPack from "./packs/mobile-parity.md?raw";
import threatModelPack from "./packs/threat-model.md?raw";
import productPhotoPlanPack from "./packs/product-photo-plan.md?raw";

import listingCopySources from "./sources/listing-copy.json";
import productPhotoSources from "./sources/product-photo-review.json";
import marketplaceSeoSources from "./sources/marketplace-seo.json";
import searchRelevanceSources from "./sources/search-relevance.json";
import trustAndSafetySources from "./sources/trust-and-safety.json";
import reviewIntegritySources from "./sources/review-integrity.json";
import pricingSources from "./sources/pricing-and-promotions.json";
import buyerSupportSources from "./sources/buyer-support.json";
import sellerOnboardingSources from "./sources/seller-onboarding.json";
import catalogueOpsSources from "./sources/catalogue-ops.json";
import analyticsSources from "./sources/analytics-insight.json";
import policySources from "./sources/policy-compliance.json";
import microcopySources from "./sources/microcopy.json";
import mobileParitySources from "./sources/mobile-parity.json";
import threatModelSources from "./sources/threat-model.json";
import productPhotoPlanSources from "./sources/product-photo-plan.json";

export type SourceRole = "domain" | "skill-craft";

export type SkillSource = {
  repo: string;
  url: string;
  role: SourceRole;
  query: string;
  description: string | null;
  stars: number;
  license: string | null;
  topics: string[];
  /** True only when a maintainer actually read the source. */
  read: boolean;
  contribution: string | null;
};

export type SkillSourceFile = {
  skill: string;
  method: string;
  syncedAt: string;
  count: number;
  sources: SkillSource[];
};

export type Skill = SkillBrief & {
  /** The long-form pack, markdown, as written for this product. */
  pack: string;
  sources: SkillSource[];
  syncedAt: string;
};

const PACKS: Record<SkillId, string> = {
  "listing-copy": listingCopyPack,
  "product-photo-review": productPhotoPack,
  "marketplace-seo": marketplaceSeoPack,
  "search-relevance": searchRelevancePack,
  "trust-and-safety": trustAndSafetyPack,
  "review-integrity": reviewIntegrityPack,
  "pricing-and-promotions": pricingPack,
  "buyer-support": buyerSupportPack,
  "seller-onboarding": sellerOnboardingPack,
  "catalogue-ops": catalogueOpsPack,
  "analytics-insight": analyticsPack,
  "policy-compliance": policyPack,
  microcopy: microcopyPack,
  "mobile-parity": mobileParityPack,
  "threat-model": threatModelPack,
  "product-photo-plan": productPhotoPlanPack,
};

const SOURCE_FILES: Record<SkillId, SkillSourceFile> = {
  "listing-copy": listingCopySources as SkillSourceFile,
  "product-photo-review": productPhotoSources as SkillSourceFile,
  "marketplace-seo": marketplaceSeoSources as SkillSourceFile,
  "search-relevance": searchRelevanceSources as SkillSourceFile,
  "trust-and-safety": trustAndSafetySources as SkillSourceFile,
  "review-integrity": reviewIntegritySources as SkillSourceFile,
  "pricing-and-promotions": pricingSources as SkillSourceFile,
  "buyer-support": buyerSupportSources as SkillSourceFile,
  "seller-onboarding": sellerOnboardingSources as SkillSourceFile,
  "catalogue-ops": catalogueOpsSources as SkillSourceFile,
  "analytics-insight": analyticsSources as SkillSourceFile,
  "policy-compliance": policySources as SkillSourceFile,
  microcopy: microcopySources as SkillSourceFile,
  "mobile-parity": mobileParitySources as SkillSourceFile,
  "threat-model": threatModelSources as SkillSourceFile,
  "product-photo-plan": productPhotoPlanSources as SkillSourceFile,
};

export const SKILL_LIBRARY_VERSION: number = (catalogue as unknown as { version: number }).version;

export const SKILLS: readonly Skill[] = SKILL_BRIEFS.map((brief) => {
  const file = SOURCE_FILES[brief.id];
  return {
    ...brief,
    pack: PACKS[brief.id],
    sources: file?.sources ?? [],
    syncedAt: file?.syncedAt ?? "",
  };
});

const BY_ID = new Map(SKILLS.map((skill) => [skill.id, skill]));

export function getSkill(id: string): Skill | null {
  return BY_ID.get(id as SkillId) ?? null;
}

export type SkillIndexEntry = Omit<Skill, "pack" | "sources"> & {
  sourceCount: number;
  domainSourceCount: number;
  readSourceCount: number;
  licenses: string[];
};

/** The index an agent, an auditor or the docs page reads first. */
export function listSkills(): SkillIndexEntry[] {
  return SKILLS.map((skill) => ({
    id: skill.id,
    title: skill.title,
    angle: skill.angle,
    purpose: skill.purpose,
    appUse: skill.appUse,
    fences: skill.fences,
    syncedAt: skill.syncedAt,
    sourceCount: skill.sources.length,
    domainSourceCount: skill.sources.filter((source) => source.role === "domain").length,
    readSourceCount: skill.sources.filter((source) => source.read).length,
    licenses: [...new Set(skill.sources.map((source) => source.license ?? "unlicensed"))].sort(),
  }));
}

export type LibraryStats = {
  version: number;
  skills: number;
  sources: number;
  domainSources: number;
  craftSources: number;
  readSources: number;
  everySkillHasTenSources: boolean;
  lastSynced: string;
};

export function libraryStats(): LibraryStats {
  const sources = SKILLS.flatMap((skill) => skill.sources);
  return {
    version: SKILL_LIBRARY_VERSION,
    skills: SKILLS.length,
    sources: sources.length,
    domainSources: sources.filter((source) => source.role === "domain").length,
    craftSources: sources.filter((source) => source.role === "skill-craft").length,
    readSources: sources.filter((source) => source.read).length,
    everySkillHasTenSources: SKILLS.every((skill) => skill.sources.length >= 10),
    lastSynced:
      SKILLS.map((skill) => skill.syncedAt)
        .sort()
        .at(-1) ?? "",
  };
}

/** A named section of a pack, used to build prompts without the whole essay. */
export function packSection(pack: string, heading: string): string {
  const start = pack.indexOf(`## ${heading}`);
  if (start === -1) return "";
  const next = pack.indexOf("\n## ", start + 1);
  return pack.slice(start + heading.length + 3, next === -1 ? undefined : next).trim();
}

export type SkillAuditRow = {
  id: string;
  ok: boolean;
  problems: string[];
};

/**
 * Self-check the library the way a reviewer would.
 *
 * A pack with no fences, no method and no output contract is a blog post, not an
 * operating instruction — and a citation list under five repositories is a
 * gesture. This function is asserted by the unit suite and served by the API, so
 * a bad pack fails CI rather than quietly weakening a prompt.
 */
export function auditLibrary(): SkillAuditRow[] {
  return SKILLS.map((skill) => {
    const problems: string[] = [];
    if (skill.fences.length < 3) problems.push("fewer than three fences");
    if (!packSection(skill.pack, "Method")) problems.push("no method section");
    if (!packSection(skill.pack, "Output contract")) problems.push("no output contract");
    if (!packSection(skill.pack, "Quality bar")) problems.push("no quality bar");
    if (!packSection(skill.pack, "Provenance")) problems.push("no provenance section");
    if (skill.sources.length < 10) problems.push(`only ${skill.sources.length} sources`);
    if (!skill.sources.some((source) => source.role === "domain"))
      problems.push("no domain sources");
    if (!skill.sources.some((source) => source.role === "skill-craft")) {
      problems.push("no skill-craft sources");
    }
    for (const source of skill.sources) {
      if (!source.url.startsWith("https://github.com/")) problems.push(`bad URL ${source.url}`);
    }
    return { id: skill.id, ok: problems.length === 0, problems };
  });
}
