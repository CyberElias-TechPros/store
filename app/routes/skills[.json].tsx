import { BRAND_DOMAIN } from "~/lib/brand";
import { PLATFORM_BRIEF } from "~/modules/skills/brief";
import { libraryStats, listSkills } from "~/modules/skills/registry";

/**
 * `/skills.json` — the AI feature register, for agents and auditors.
 *
 * `llms.txt` describes the marketplace to a model; this file describes what
 * Bizz's own AI features are allowed to do. The two exist for the same reason:
 * an assistant that quotes a rule from here cannot invent a shipping promise,
 * and a person reviewing the platform's AI surface has a list to review.
 *
 * Public, unauthenticated and cacheable. It contains no seller or buyer data.
 */
export function loader() {
  const body = {
    $schema: "https://bizz.name.ng/skills.json",
    name: "Bizz skill library",
    domain: BRAND_DOMAIN,
    about: PLATFORM_BRIEF,
    stats: libraryStats(),
    skills: listSkills().map((skill) => ({
      id: skill.id,
      title: skill.title,
      angle: skill.angle,
      purpose: skill.purpose,
      applies_to: skill.appUse,
      rules: skill.fences,
      sources: {
        count: skill.sourceCount,
        domain: skill.domainSourceCount,
        read: skill.readSourceCount,
        licenses: skill.licenses,
      },
    })),
    documentation: {
      packs: "https://github.com/CyberElias-TechPros/store/tree/main/src/modules/skills/packs",
      api: "/api/v1/skills",
      method: "Each pack is a synthesis written for Bizz; sources are cited, never vendored.",
    },
  };

  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
