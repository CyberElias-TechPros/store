import { Hono } from "hono";
import { fail, ok } from "~/lib/http";
import { composeSkillPrompt, type SkillId } from "./brief";
import { auditLibrary, getSkill, libraryStats, listSkills } from "./registry";

/**
 * The skill library over HTTP.
 *
 * Public on purpose: the library is the platform's AI feature register, and an
 * auditor, a researcher or a seller asking "what is the model told about my
 * shop?" should not need an account to read it. Nothing here is seller or buyer
 * data — it is the rule set, its sources and its self-audit.
 *
 *   GET /api/v1/skills              index + stats
 *   GET /api/v1/skills/audit        which packs fail their own quality bar
 *   GET /api/v1/skills/:id          one pack, in full, with citations
 *   GET /api/v1/skills/:id/prompt   the composed prompt for a task
 *
 * The prompt endpoint takes `task` (required) and `skills` (comma-separated, to
 * compose more than one). It never accepts evidence: evidence is seller data and
 * does not travel in a URL.
 */
export const skillRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .get("/", (c) =>
    c.json(
      ok({
        stats: libraryStats(),
        skills: listSkills(),
      }),
    ),
  )

  .get("/audit", (c) => {
    const rows = auditLibrary();
    const failures = rows.filter((row) => !row.ok);
    return c.json(ok({ ok: failures.length === 0, failures, rows }));
  })

  .get("/:id", (c) => {
    const skill = getSkill(c.req.param("id"));
    if (!skill) return c.json(fail("SKILL_NOT_FOUND", "No skill with that id."), 404);
    return c.json(ok({ skill }));
  })

  .get("/:id/prompt", (c) => {
    const skill = getSkill(c.req.param("id"));
    if (!skill) return c.json(fail("SKILL_NOT_FOUND", "No skill with that id."), 404);
    const task = (c.req.query("task") ?? "").trim();
    if (task.length < 3 || task.length > 1_000) {
      return c.json(
        fail("TASK_REQUIRED", "Pass ?task= describing the job, 3–1000 characters."),
        400,
      );
    }
    const extra = (c.req.query("skills") ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter((id): id is SkillId => Boolean(getSkill(id)));
    const ids: SkillId[] = [skill.id, ...extra.filter((id) => id !== skill.id)];
    return c.json(
      ok({
        skills: ids,
        prompt: composeSkillPrompt({ skills: ids, task }),
      }),
    );
  });
