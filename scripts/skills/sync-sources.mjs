#!/usr/bin/env node
/**
 * Resolve the ten-or-more reference repositories behind every skill pack.
 *
 * Why a script instead of a hand-written list: a curated list of repository
 * names rots. Repositories are renamed, archived, made private or deleted, and a
 * stale list is indistinguishable from a fabricated one. This script asks GitHub
 * the same question a person would — "what are the most relevant live
 * repositories about search relevance?" — and records the answer with the date,
 * the stars and the licence it saw.
 *
 * Provenance has two halves, and the output says which is which:
 *
 *   role: "domain"       a repository about the discipline the skill covers.
 *   role: "skill-craft"  a repository about writing agent skills — the format,
 *                        the evaluation discipline, the refusal patterns. Every
 *                        pack is an agent skill, so every pack cites these.
 *
 * Output: `src/modules/skills/sources/<skill-id>.json`, committed so the API and
 * the docs have provenance without a network call at runtime. Re-run to refresh:
 *
 *   node scripts/skills/sync-sources.mjs            # all skills
 *   node scripts/skills/sync-sources.mjs listing-copy
 *
 * Authentication: uses `gh api` when the GitHub CLI is signed in, otherwise
 * `GITHUB_TOKEN`, otherwise unauthenticated requests (slower, and search is
 * limited to ten a minute).
 *
 * ── What this script does NOT do ──────────────────────────────────────────────
 * It does not vendor, copy or mirror any source repository. The repository's
 * no-foreign-source rule stands: what lands here is a citation (name, URL,
 * description, stars, licence, the query that found it), never another
 * project's code or prose. The harmonized skill in
 * `src/modules/skills/packs/<id>.md` is written for Bizz, in Bizz's words, with
 * the fences this product actually keeps.
 */

import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const CATALOGUE_FILE = join(ROOT, "src", "modules", "skills", "catalogue.json");
const OUT_DIR = join(ROOT, "src", "modules", "skills", "sources");

const MIN_DOMAIN = 6;
const MIN_TOTAL = 10;
const PER_QUERY = 6;

/**
 * The craft half of every citation list. These are the repositories that define
 * what a well-formed agent skill looks like — frontmatter, when-to-use, refusals,
 * verification — as opposed to the discipline the skill is about.
 */
const CRAFT_SOURCES = [
  "obra/superpowers",
  "addyosmani/agent-skills",
  "anthropics/skills",
  "alirezarezvani/claude-skills",
  "ComposioHQ/awesome-claude-skills",
  "VoltAgent/claude-code-skills",
  "sickn33/agentic-awesome-skills",
  "affaan-m/ECC",
  "coreyhaines31/marketingskills",
  "nexscope-ai/eCommerce-Skills",
];

const TOKEN = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? "";
const USE_GH = (() => {
  try {
    execFileSync("gh", ["auth", "status"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

const STAR_FLOOR = 5;

function ghApi(path) {
  if (!USE_GH) return null;
  try {
    return JSON.parse(
      execFileSync("gh", ["api", path], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        maxBuffer: 8 * 1024 * 1024,
      }),
    );
  } catch {
    return null;
  }
}

async function rest(path) {
  const viaGh = ghApi(path);
  if (viaGh) return viaGh;
  const response = await fetch(`https://api.github.com/${path}`, {
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "bizz-skill-source-sync",
      ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}),
    },
  });
  if (!response.ok) throw new Error(`GitHub ${response.status} for ${path}`);
  return response.json();
}

/** Forks and archived projects carry no upkeep, so they cannot be cited. */
function usable(item) {
  return item && !item.archived && !item.fork && item.full_name;
}

const STOP = new Set([
  "with",
  "from",
  "your",
  "that",
  "this",
  "into",
  "open",
  "source",
  "using",
  "based",
  "system",
  "systems",
]);

function tokens(text) {
  return [
    ...new Set(
      String(text ?? "")
        .toLowerCase()
        .split(/[^a-z0-9.+#]+/)
        .filter((word) => word.length > 2 && !STOP.has(word)),
    ),
  ];
}

/**
 * Repositories whose own description has nothing to do with the query are noise,
 * and a citation list full of noise is worse than a shorter one. Two independent
 * query words must appear in the repo's name or description for the strict pass;
 * single-word matches are only a fallback when the strict pass is short.
 */
function relevanceScore(query, item) {
  const haystack = `${item.name} ${item.full_name} ${item.description ?? ""}`.toLowerCase();
  return tokens(query).filter((word) => haystack.includes(word)).length;
}

/**
 * Descriptions that mean "this is not a repository about the discipline":
 * coursework, paper lists, CTF write-ups, and the SEO-bait repos that bolt
 * "AI" onto a keyword.
 */
const OFF_TOPIC =
  /(homework|assignment|coursework|final year project|毕业|论文|screenshot|star ?(this|the) repo|get free stars|cheat ?sheet|interview questions|leetcode|ctf |capture the flag|minecraft|discord bot|wallpaper|movie recommendation)/i;

function usableTopic(query, item, strict) {
  const description = item.description ?? "";
  if (description.length < 12) return false;
  if (OFF_TOPIC.test(`${item.name} ${description}`)) return false;
  const score = relevanceScore(query, item);
  return strict ? score >= 2 : score >= 1;
}

async function search(query) {
  const q = encodeURIComponent(
    `${query} in:name,description stars:>=${STAR_FLOOR} archived:false fork:false`,
  );
  const result = await rest(
    `search/repositories?q=${q}&sort=stars&order=desc&per_page=${PER_QUERY * 2}`,
  );
  const items = Array.isArray(result?.items) ? result.items.filter(usable) : [];
  const strict = items.filter((item) => usableTopic(query, item, true));
  const loose = items.filter((item) => usableTopic(query, item, false));
  // Strict matches first, then the single-word fallbacks that clear the filter.
  const ordered = [...strict, ...loose.filter((item) => !strict.includes(item))];
  return ordered.slice(0, PER_QUERY);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function record(item, query, role) {
  return {
    repo: item.full_name,
    url: item.html_url,
    role,
    query,
    description: (item.description ?? "").trim() || null,
    stars: item.stargazers_count ?? 0,
    license: item.license?.spdx_id ?? null,
    topics: (item.topics ?? []).slice(0, 8),
    /** Filled in by hand when a maintainer read the source, not a claim. */
    read: false,
    contribution: null,
  };
}

const repoCache = new Map();

/** One repository, by name, with the metadata the citation needs. */
async function fetchRepo(name) {
  if (repoCache.has(name)) return repoCache.get(name);
  const value = await rest(`repos/${name}`)
    .then((item) => (usable(item) ? item : null))
    .catch(() => null);
  repoCache.set(name, value);
  return value;
}

async function resolveSkill(skill, cache) {
  const seen = new Map();

  // 1. The curated domain set. Verified live: a renamed or archived repository
  //    is reported and replaced by discovery rather than silently cited.
  for (const name of skill.sources ?? []) {
    const item = await fetchRepo(name);
    if (!item) {
      console.warn(`  ! ${skill.id}: ${name} is gone or archived — discovering a replacement`);
      continue;
    }
    if (!seen.has(item.full_name)) seen.set(item.full_name, record(item, "curated", "domain"));
  }

  // 2. Discovery fills any gap left by a curated repository that moved.
  for (const query of skill.queries) {
    if (seen.size >= 7) break;
    let items = [];
    try {
      items = await search(query);
    } catch (error) {
      console.warn(`  ! ${skill.id}: "${query}" failed — ${error.message}`);
    }
    for (const item of items) {
      if (!seen.has(item.full_name)) seen.set(item.full_name, record(item, query, "domain"));
    }
    await sleep(USE_GH || TOKEN ? 2_100 : 6_500);
  }

  let domain = [...seen.values()].sort((a, b) => b.stars - a.stars);
  if (domain.length < MIN_DOMAIN) {
    throw new Error(`${skill.id}: only ${domain.length} domain sources (need ${MIN_DOMAIN})`);
  }
  // Seven domain sources is enough to ground a pack; the rest of the citation
  // list comes from the craft of writing one.
  domain = domain.slice(0, 7);

  const craft = [];
  for (const name of CRAFT_SOURCES) {
    if (craft.length >= Math.max(0, MIN_TOTAL - domain.length)) break;
    if (seen.has(name)) continue;
    const item = await fetchRepo(name);
    if (!item) continue;
    seen.set(name, true);
    craft.push(record(item, "agent-skill craft", "skill-craft"));
  }
  if (domain.length + craft.length < MIN_TOTAL) {
    // Last resort: topic search for skill collections.
    for (const query of ["claude skills", "ai agent skills"]) {
      if (domain.length + craft.length >= MIN_TOTAL) break;
      let items = cache.get(query);
      if (!items) {
        items = await search(query);
        cache.set(query, items);
        await sleep(USE_GH || TOKEN ? 2_100 : 6_500);
      }
      for (const item of items) {
        if (domain.length + craft.length >= MIN_TOTAL) break;
        if (seen.has(item.full_name)) continue;
        seen.set(item.full_name, true);
        craft.push(record(item, query, "skill-craft"));
      }
    }
  }

  const sources = [...domain, ...craft].sort((a, b) => b.stars - a.stars);
  if (sources.length < MIN_TOTAL) {
    throw new Error(`${skill.id}: only ${sources.length} sources resolved (need ${MIN_TOTAL})`);
  }
  return {
    skill: skill.id,
    method:
      "Curated domain set from catalogue.json, verified live through the GitHub API; topped up to ten with agent-skill craft repositories and, if needed, by repository search (in:name,description, stars:>=5, forks and archived excluded). Citation only — no source code, prose or configuration is vendored. `role` distinguishes domain repositories from agent-skill craft repositories; `read` marks sources a maintainer actually read.",
    syncedAt: new Date().toISOString().slice(0, 10),
    count: sources.length,
    sources,
  };
}

async function main() {
  const only = process.argv.slice(2);
  const catalogue = JSON.parse(await readFile(CATALOGUE_FILE, "utf8"));
  const selected = catalogue.skills.filter((skill) => only.length === 0 || only.includes(skill.id));
  if (selected.length === 0) throw new Error("No matching skill ids in catalogue.json");

  await mkdir(OUT_DIR, { recursive: true });
  const cache = new Map();
  let failures = 0;

  for (const skill of selected) {
    try {
      const payload = await resolveSkill(skill, cache);
      await writeFile(
        join(OUT_DIR, `${skill.id}.json`),
        `${JSON.stringify(payload, null, 2)}\n`,
        "utf8",
      );
      console.log(`${skill.id}: ${payload.count} sources`);
    } catch (error) {
      failures += 1;
      console.error(`${skill.id}: ${error.message}`);
    }
  }
  if (failures > 0) {
    console.error(`\n${failures} skill(s) could not be resolved.`);
    process.exitCode = 1;
  }
}

await main();
