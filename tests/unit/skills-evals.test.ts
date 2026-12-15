import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SKILLS } from "../../src/modules/skills/registry";

/**
 * The eval document is the human half of a skill's verification. This test keeps
 * it honest in the only way a test can: every skill has a case, every case names
 * a skill, and no case is a stub.
 */
const doc = readFileSync(new URL("../../docs/skill-evals.md", import.meta.url), "utf8");
const cases = [...doc.matchAll(/^### ([a-z0-9-]+) — (.+)$/gm)].map((match) => ({
  id: match[1],
  title: match[2],
  body: doc.slice(match.index, doc.indexOf("\n### ", (match.index ?? 0) + 1) >>> 0 || undefined),
}));

describe("golden eval cases", () => {
  it("has at least one case per skill", () => {
    for (const skill of SKILLS) {
      expect(
        cases.some((entry) => entry.id === skill.id),
        skill.id,
      ).toBe(true);
    }
  });

  it("names only real skills", () => {
    const ids = new Set<string>(SKILLS.map((skill) => skill.id));
    for (const entry of cases) expect(ids.has(entry.id), entry.id).toBe(true);
  });

  it("states a must, a must-not and a pass rule", () => {
    for (const entry of cases) {
      expect(entry.body, entry.id).toContain("**Must:**");
      expect(entry.body, entry.id).toContain("**Must not:**");
      expect(entry.body, entry.id).toContain("**Pass:**");
    }
  });
});
