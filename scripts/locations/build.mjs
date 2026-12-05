#!/usr/bin/env node
/**
 * Build the location seeds from an open dataset.
 *
 *   node scripts/locations/build.mjs            # countries + states + Nigeria (committed)
 *   node scripts/locations/build.mjs --world    # … plus one file per other country (gitignored)
 *
 * Source: dr5hn/countries-states-cities-database — 250 countries, ~5,300
 * states/provinces, ~172,000 cities with coordinates, type and population —
 * published under the Open Database License (ODbL 1.0). Attribution lives in
 * the site footer and docs/runbook.md; keep it there if you swap the source.
 *
 * Why a generator and not a vendored dump: the full city list is ~15 MB of SQL
 * and most of it is countries this market may never trade in. What ships in
 * git is what the app needs to work out of the box — every country, every
 * state, and every Nigerian city, LGA and area (database/seed/004-locations.sql).
 * The rest is one command away (`npm run locations:build -- --world`, then
 * load database/seed/locations/<CC>.sql for the countries you open), pinned to
 * one upstream commit so two people building on two days get identical files.
 *
 * On top of the dataset sits scripts/locations/aliases.json: the spellings
 * people actually type ("PH", "Oshogbo"), the metro groupings (Lekki is part of
 * Lagos) and well-known areas the dataset lacks (Ajah, Jabi, Rumuola).
 *
 * Reads from the GitHub contents API (the only route to this data from the
 * build sandbox); per-country city files are ~225 requests, so a token is
 * needed for the world build: GITHUB_TOKEN / GH_TOKEN, or `gh auth login`.
 * Downloads are cached in .cache/locations/<sha>/.
 */
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SOURCE_REPO = "dr5hn/countries-states-cities-database";
/** Pin. Bump deliberately, rebuild, and read the diff of 004-locations.sql. */
const SOURCE_SHA = "31d3ca9823343c84b684b0dc4a743047a4dc9694";
const SOURCE_URL = `https://github.com/${SOURCE_REPO}/tree/${SOURCE_SHA}`;
const CACHE = join(ROOT, ".cache", "locations", SOURCE_SHA);
/** The market this app launched in: its cities ship in git and own the bare slugs. */
const HOME = "NG";
const CHUNK = 200;
/** Ids below this come from the dataset; at or above it, from aliases.json `extra`. */
const LOCAL_ID_FLOOR = 9_000_000;

const WORLD = process.argv.includes("--world");

// ── fetch ───────────────────────────────────────────────────────────────────

function token() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  try {
    return execSync("gh auth token", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "";
  }
}

async function source(path) {
  mkdirSync(CACHE, { recursive: true });
  const cached = join(CACHE, path.replace(/\//g, "__"));
  if (existsSync(cached)) return JSON.parse(readFileSync(cached, "utf8"));
  const url = `https://api.github.com/repos/${SOURCE_REPO}/contents/${path}?ref=${SOURCE_SHA}`;
  const headers = { Accept: "application/vnd.github.raw+json", "User-Agent": "store-locations" };
  const auth = token();
  if (auth) headers.Authorization = `Bearer ${auth}`;
  const res = await fetch(url, { headers });
  if (res.status === 404 && path.startsWith("contributions/cities/")) {
    // Territories with no published cities (Antarctica, Pitcairn…). Remember
    // that, so the world build is reproducible offline from the cache alone.
    writeFileSync(cached, "[]");
    return [];
  }
  if (!res.ok) {
    const hint =
      res.status === 403 ? " (rate limited — set GITHUB_TOKEN or run `gh auth login`)" : "";
    throw new Error(`${path}: HTTP ${res.status}${hint}`);
  }
  const text = await res.text();
  writeFileSync(cached, text);
  return JSON.parse(text);
}

// ── normalisation ───────────────────────────────────────────────────────────

/**
 * The matching key: what is left of a place name once spelling noise is gone.
 * "Port Harcourt", "Port-Harcourt", "PortHarcourt " and "PORT HARCOURT" all
 * become "portharcourt". Mirrors `locationKey` in src/lib/location/key.ts —
 * change both or neither (tests/unit/locations.test.ts pins them together).
 */
function key(name) {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** Same as src/lib/domain/slug.ts. */
function slugify(input) {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

/**
 * SQLite has no regex, so the backfill approximates `key()` with nested
 * REPLACEs: lower-case, then drop the characters that appear in place names.
 * Good enough for the one-off migration of vendor-typed cities; new writes go
 * through the real thing in TypeScript.
 */
function sqlKey(column) {
  let expr = `lower(trim(${column}))`;
  for (const ch of [" ", "-", ".", "'", "/", ",", "(", ")", "_"]) {
    expr = `replace(${expr}, '${ch === "'" ? "''" : ch}', '')`;
  }
  return expr;
}

const q = (value) =>
  value == null || value === "" ? "NULL" : `'${String(value).replace(/'/g, "''")}'`;
const n = (value) =>
  value == null || value === "" || Number.isNaN(Number(value)) ? "NULL" : String(Number(value));

function insert(table, columns, rows, conflict) {
  const out = [];
  for (let i = 0; i < rows.length; i += CHUNK) {
    const values = rows
      .slice(i, i + CHUNK)
      .map((row) => `(${row.join(", ")})`)
      .join(",\n");
    out.push(`INSERT INTO ${table} (${columns.join(", ")}) VALUES\n${values}\n${conflict};`);
  }
  return out.join("\n\n");
}

// ── countries & states ──────────────────────────────────────────────────────

const curated = JSON.parse(
  readFileSync(join(ROOT, "scripts", "locations", "aliases.json"), "utf8"),
);

const countriesSrc = await source("contributions/countries/countries.json");
const statesSrc = await source("contributions/states/states.json");

const countries = countriesSrc
  .filter((c) => c.iso2 && c.name)
  .map((c) => ({
    code: c.iso2,
    iso3: c.iso3,
    numeric: c.numeric_code,
    name: c.name,
    native: c.native,
    capital: c.capital,
    currency: c.currency,
    currencyName: c.currency_name,
    currencySymbol: c.currency_symbol,
    phone: c.phonecode ? String(c.phonecode).replace(/^\+/, "") : null,
    emoji: c.emoji,
    region: c.region,
    subregion: c.subregion,
    lat: c.latitude,
    lng: c.longitude,
  }))
  .sort((a, b) => a.name.localeCompare(b.name, "en"));
const countryCodes = new Set(countries.map((c) => c.code));

// Nigeria first, then the countries this market most often trades with, then everyone.
const PINNED = ["NG", "GH", "KE", "ZA", "GB", "US", "CA", "AE"];
const sortOrder = (code) => {
  const i = PINNED.indexOf(code);
  return i === -1 ? 100 : i;
};

const statesById = new Map(statesSrc.map((s) => [s.id, s]));
/** The level-1 ancestor — the thing a vendor calls "my state". */
function topState(id) {
  let s = statesById.get(id);
  let guard = 0;
  while (s && s.parent_id && statesById.has(s.parent_id) && guard++ < 6)
    s = statesById.get(s.parent_id);
  return s ? s.id : id;
}
const stateByCountryCode = new Map(); // "NG:LA" -> state row
for (const s of statesSrc) if (s.iso2) stateByCountryCode.set(`${s.country_code}:${s.iso2}`, s);

const states = statesSrc
  .filter((s) => s.country_code && s.name && countryCodes.has(s.country_code))
  .map((s) => ({
    id: s.id,
    country: s.country_code,
    code: s.iso2 ?? null,
    name: curated[s.country_code]?.states?.[s.iso2] ?? s.name,
    type: s.type ?? null,
    level: s.level ?? null,
    parent: s.parent_id ?? null,
    lat: s.latitude,
    lng: s.longitude,
  }))
  .sort((a, b) => a.id - b.id);

// ── cities ──────────────────────────────────────────────────────────────────

const TYPE_RANK = {
  city: 0,
  capital: 0,
  town: 1,
  municipality: 2,
  adm2: 2,
  locality: 3,
  adm1: 4,
  section: 5,
  area: 1,
};
const rank = (c) => TYPE_RANK[c.type] ?? 9;
const pop = (c) => c.population ?? 0;
const byPopulation = (a, b) => pop(b) - pop(a) || rank(a) - rank(b) || a.id - b.id;

/**
 * One country's cities, cleaned and extended:
 *   - curated `extra` places join the list with our own ids;
 *   - within a state, two rows with the same key (the dataset lists "Afikpo"
 *     the city and "Afikpo" the LGA) collapse into one — the populated/urban
 *     row wins and the other spelling becomes an alias of it;
 *   - across states, both survive; the most populous keeps the bare slug and
 *     the others carry their state ("obi-benue", "obi-nasarawa");
 *   - outside the home country every slug ends in the country code, so
 *     "/city/lagos" is Nigeria's and Portugal's Lagos is "/city/lagos-pt";
 *   - `metros` link areas and LGAs to the city they are part of.
 */
function buildCities(country, rows, cur) {
  const extra = (cur?.extra ?? []).map((e) => {
    const st = stateByCountryCode.get(`${country}:${e.state}`);
    if (!st) throw new Error(`extra ${e.name}: unknown state ${country}:${e.state}`);
    if (e.id < LOCAL_ID_FLOOR) throw new Error(`extra ${e.name}: id must be >= ${LOCAL_ID_FLOOR}`);
    return {
      id: e.id,
      name: e.name,
      state_id: st.id,
      state_code: st.iso2,
      country_code: country,
      type: "area",
      population: null,
      latitude: e.lat,
      longitude: e.lng,
    };
  });

  const byStateKey = new Map();
  const merged = [];
  for (const c of [...rows, ...extra]) {
    if (!c.name || !c.state_id || !statesById.has(c.state_id)) continue;
    const k = key(c.name);
    if (!k) continue;
    const bucket = `${c.state_id}:${k}`;
    const existing = byStateKey.get(bucket);
    if (!existing) {
      byStateKey.set(bucket, c);
      continue;
    }
    const keep = byPopulation(c, existing) < 0 ? c : existing;
    const drop = keep === c ? existing : c;
    byStateKey.set(bucket, keep);
    merged.push({ name: drop.name, keepId: keep.id });
  }
  const kept = [...byStateKey.values()].sort((a, b) => a.id - b.id);

  const byKey = new Map();
  for (const c of kept) {
    const k = key(c.name);
    (byKey.get(k) ?? byKey.set(k, []).get(k)).push(c);
  }
  const slugs = new Set();
  const cities = [];
  for (const c of kept) {
    const siblings = byKey.get(key(c.name));
    let slug = slugify(c.name);
    if (siblings.length > 1) {
      const primary = [...siblings].sort(byPopulation)[0];
      if (primary.id !== c.id) slug = `${slug}-${slugify(statesById.get(c.state_id).name)}`;
    }
    if (country !== HOME) slug = `${slug}-${country.toLowerCase()}`;
    while (slugs.has(slug)) slug = `${slug}-${c.id}`;
    slugs.add(slug);
    cities.push({
      id: c.id,
      country,
      stateId: c.state_id,
      stateCode: statesById.get(c.state_id).iso2 ?? null,
      topStateId: topState(c.state_id),
      name: c.name.trim(),
      slug,
      key: key(c.name),
      type: c.type ?? null,
      population: c.population ?? null,
      lat: c.latitude,
      lng: c.longitude,
      metroId: null,
    });
  }

  /** "Name" → the most populous match in the country; "Name@ST" → the one in that state. */
  const find = (ref, preferStateCode) => {
    const [name, st] = ref.split("@");
    const k = key(name);
    let matches = cities.filter((c) => c.key === k);
    if (st) matches = matches.filter((c) => c.stateCode === st);
    else if (preferStateCode && matches.some((c) => c.stateCode === preferStateCode))
      matches = matches.filter((c) => c.stateCode === preferStateCode);
    if (matches.length > 1 && !st && !preferStateCode) {
      const sorted = [...matches].sort(byPopulation);
      if (pop(sorted[0]) === 0)
        console.warn(
          `  ${country}: "${ref}" is ambiguous (${matches.map((m) => m.stateCode).join(", ")}) — pick with Name@STATE`,
        );
      matches = [sorted[0]];
    }
    return matches.sort(byPopulation)[0] ?? null;
  };

  for (const [metroRef, members] of Object.entries(cur?.metros ?? {})) {
    const metro = find(metroRef);
    if (!metro) {
      console.warn(`  ${country}: metro "${metroRef}" not found`);
      continue;
    }
    for (const ref of members) {
      const member = find(ref, metro.stateCode);
      if (!member) {
        console.warn(`  ${country}: "${ref}" (member of ${metro.name}) not found`);
        continue;
      }
      if (member.id === metro.id) continue;
      member.metroId = metro.id;
      // A part cannot outgrow the whole: the dataset gives Victoria Island the
      // population of all Lagos. Drop figures like that rather than let them
      // push an area above its city in every "biggest first" list.
      if (
        member.population != null &&
        metro.population != null &&
        member.population > metro.population
      ) {
        member.population = null;
      }
    }
  }

  // Aliases: curated spellings, then the rows merged away inside a state.
  const seen = new Set(cities.map((c) => c.key));
  const aliases = [];
  const addAliases = (map) => {
    for (const [canonical, variants] of Object.entries(map ?? {})) {
      const target = find(canonical);
      if (!target) {
        console.warn(`  ${country}: alias target "${canonical}" not found`);
        continue;
      }
      for (const variant of variants) {
        const k = key(variant);
        if (!k) continue;
        if (seen.has(k)) {
          console.warn(
            `  ${country}: alias "${variant}" → ${canonical} already a place or alias — skipped`,
          );
          continue;
        }
        seen.add(k);
        aliases.push({ key: k, alias: variant, cityId: target.id });
      }
    }
  };
  addAliases(cur?.aliases);
  addAliases(cur?.extraAliases);
  for (const m of merged) {
    const k = key(m.name);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    aliases.push({ key: k, alias: m.name, cityId: m.keepId });
  }

  return { cities, aliases };
}

const CITY_COLUMNS = [
  "id",
  "country_code",
  "state_id",
  "top_state_id",
  "name",
  "slug",
  "key",
  "type",
  "population",
  "latitude",
  "longitude",
];
const CITY_CONFLICT = `ON CONFLICT(id) DO UPDATE SET
  country_code = excluded.country_code, state_id = excluded.state_id, top_state_id = excluded.top_state_id,
  name = excluded.name, slug = excluded.slug, key = excluded.key, type = excluded.type,
  population = excluded.population, latitude = excluded.latitude, longitude = excluded.longitude`;
const cityRow = (c) => [
  n(c.id),
  q(c.country),
  n(c.stateId),
  n(c.topStateId),
  q(c.name),
  q(c.slug),
  q(c.key),
  q(c.type),
  n(c.population),
  n(c.lat),
  n(c.lng),
];

function citySql(country, { cities, aliases }) {
  const parts = [insert("cities", CITY_COLUMNS, cities.map(cityRow), CITY_CONFLICT)];
  // Metro links go in afterwards: a member can have a lower id than its metro,
  // and D1 checks the self-referencing foreign key per statement.
  const members = new Map();
  for (const c of cities) {
    if (c.metroId == null) continue;
    (members.get(c.metroId) ?? members.set(c.metroId, []).get(c.metroId)).push(c.id);
  }
  if (members.size) {
    const updates = [`UPDATE cities SET metro_id = NULL WHERE country_code = '${country}';`];
    for (const [metroId, ids] of members) {
      const metro = cities.find((c) => c.id === metroId);
      updates.push(
        `-- ${metro.name}\nUPDATE cities SET metro_id = ${metroId} WHERE id IN (${ids.join(", ")});`,
      );
    }
    parts.push(updates.join("\n"));
  }
  if (aliases.length) {
    parts.push(
      insert(
        "city_aliases",
        ["country_code", "key", "alias", "city_id"],
        aliases.map((a) => [q(country), q(a.key), q(a.alias), n(a.cityId)]),
        `ON CONFLICT(country_code, key) DO UPDATE SET alias = excluded.alias, city_id = excluded.city_id`,
      ),
    );
  }
  return parts.join("\n\n");
}

// ── store backfill ──────────────────────────────────────────────────────────

const backfill = `-- ── Backfill: attach existing stores to canonical places ────────────────────
-- Vendors typed their city by hand until now. Match what they typed (ignoring
-- case, spaces, hyphens and dots) against place names and aliases in their
-- country: first a place in the state they typed, then the most populous
-- place of that name anywhere in the country, then the alias table.
-- Idempotent — only touches stores that have no city_id yet. (ORDER BY inside
-- the scalar subqueries deliberately never references the outer row: newer
-- SQLite builds reject that.)

UPDATE stores SET city_id = (
  SELECT c.id FROM cities c JOIN states s ON s.id = c.top_state_id
  WHERE c.country_code = stores.country AND c.key = ${sqlKey("stores.city")}
    AND (${sqlKey("s.name")} = ${sqlKey("stores.state")} OR lower(s.code) = lower(trim(stores.state)))
  ORDER BY COALESCE(c.population, 0) DESC, c.id
  LIMIT 1
)
WHERE city_id IS NULL AND city IS NOT NULL AND trim(city) <> '' AND state IS NOT NULL AND trim(state) <> '';

UPDATE stores SET city_id = (
  SELECT c.id FROM cities c
  WHERE c.country_code = stores.country AND c.key = ${sqlKey("stores.city")}
  ORDER BY COALESCE(c.population, 0) DESC, c.id
  LIMIT 1
)
WHERE city_id IS NULL AND city IS NOT NULL AND trim(city) <> '';

UPDATE stores SET city_id = (
  SELECT a.city_id FROM city_aliases a
  WHERE a.country_code = stores.country AND a.key = ${sqlKey("stores.city")}
)
WHERE city_id IS NULL AND city IS NOT NULL AND trim(city) <> '';

-- The canonical spelling, and the state the city is actually in.
UPDATE stores SET
  state_id = (SELECT c.top_state_id FROM cities c WHERE c.id = stores.city_id),
  city = (SELECT c.name FROM cities c WHERE c.id = stores.city_id),
  state = (SELECT s.name FROM cities c JOIN states s ON s.id = c.top_state_id WHERE c.id = stores.city_id)
WHERE city_id IS NOT NULL
  AND (state_id IS NULL OR state_id <> (SELECT c.top_state_id FROM cities c WHERE c.id = stores.city_id));

-- A state we recognise even when the city is a mystery.
UPDATE stores SET state_id = (
  SELECT s.id FROM states s
  WHERE s.country_code = stores.country AND s.parent_id IS NULL
    AND (${sqlKey("s.name")} = ${sqlKey("stores.state")} OR lower(s.code) = lower(trim(stores.state)))
  ORDER BY s.id LIMIT 1
)
WHERE state_id IS NULL AND state IS NOT NULL AND trim(state) <> '';

UPDATE stores SET state = (SELECT s.name FROM states s WHERE s.id = stores.state_id)
WHERE state_id IS NOT NULL AND city_id IS NULL;
`;

mkdirSync(join(ROOT, "database", "maintenance"), { recursive: true });
writeFileSync(
  join(ROOT, "database", "maintenance", "backfill-store-locations.sql"),
  `-- GENERATED by scripts/locations/build.mjs (also appended to database/seed/004-locations.sql).\n-- Re-run any time after loading more cities or aliases:\n--   npx wrangler d1 execute store-prod --remote --file=database/maintenance/backfill-store-locations.sql\n\n${backfill}`,
);

// ── 004-locations.sql (committed) ───────────────────────────────────────────

const home = buildCities(HOME, await source(`contributions/cities/${HOME}.json`), curated[HOME]);

const header = `-- Seed 004: the world's countries and states, and every Nigerian city.
--
-- GENERATED by scripts/locations/build.mjs — do not edit by hand.
-- Source: ${SOURCE_REPO} @ ${SOURCE_SHA.slice(0, 12)}
--         ${SOURCE_URL}
--         Open Database License (ODbL) 1.0 — attribution in the site footer.
--         Plus scripts/locations/aliases.json (our aliases, metros and areas).
--
-- One row per country (${countries.length}) and per state/province/region
-- (${states.length}), plus the cities, LGAs and areas of ${HOME} (${home.cities.length})
-- with ${home.aliases.length} aliases — the spellings people actually type. Cities
-- elsewhere load per country from database/seed/locations/<CC>.sql (generated
-- with --world; see docs/runbook.md). Idempotent: every statement upserts.
--
-- Ends with the store backfill: stores whose free-text city matches a known
-- place (by key or alias) get city_id/state_id and the canonical spelling, so
-- "Port-Harcourt", "PH" and "port harcourt " are one city page again.
`;

const countrySql = insert(
  "countries",
  [
    "code",
    "iso3",
    "numeric_code",
    "name",
    "native",
    "capital",
    "currency",
    "currency_name",
    "currency_symbol",
    "phone_code",
    "emoji",
    "region",
    "subregion",
    "latitude",
    "longitude",
    "sort_order",
  ],
  countries.map((c) => [
    q(c.code),
    q(c.iso3),
    q(c.numeric),
    q(c.name),
    q(c.native),
    q(c.capital),
    q(c.currency),
    q(c.currencyName),
    q(c.currencySymbol),
    q(c.phone),
    q(c.emoji),
    q(c.region),
    q(c.subregion),
    n(c.lat),
    n(c.lng),
    n(sortOrder(c.code)),
  ]),
  `ON CONFLICT(code) DO UPDATE SET
  iso3 = excluded.iso3, numeric_code = excluded.numeric_code, name = excluded.name, native = excluded.native,
  capital = excluded.capital, currency = excluded.currency, currency_name = excluded.currency_name,
  currency_symbol = excluded.currency_symbol, phone_code = excluded.phone_code, emoji = excluded.emoji,
  region = excluded.region, subregion = excluded.subregion, latitude = excluded.latitude,
  longitude = excluded.longitude, sort_order = excluded.sort_order`,
);

const stateSql = insert(
  "states",
  ["id", "country_code", "code", "name", "type", "level", "parent_id", "latitude", "longitude"],
  states.map((s) => [
    n(s.id),
    q(s.country),
    q(s.code),
    q(s.name),
    q(s.type),
    n(s.level),
    n(s.parent),
    n(s.lat),
    n(s.lng),
  ]),
  `ON CONFLICT(id) DO UPDATE SET
  country_code = excluded.country_code, code = excluded.code, name = excluded.name, type = excluded.type,
  level = excluded.level, parent_id = excluded.parent_id, latitude = excluded.latitude, longitude = excluded.longitude`,
);

writeFileSync(
  join(ROOT, "database", "seed", "004-locations.sql"),
  [header, countrySql, stateSql, citySql(HOME, home), backfill].join("\n\n"),
);
console.log(
  `004-locations.sql: ${countries.length} countries, ${states.length} states, ${home.cities.length} ${HOME} places, ${home.aliases.length} aliases`,
);

// ── src/lib/location/countries.generated.ts ─────────────────────────────────

const ts = `// GENERATED by scripts/locations/build.mjs — do not edit by hand.
// Source: ${SOURCE_REPO} @ ${SOURCE_SHA.slice(0, 12)} (ODbL 1.0).
// Nigeria first, then the countries this market most often trades with, then
// everyone else alphabetically. States and cities live in the database.
export const COUNTRY_DATA = ${JSON.stringify(
  [...countries]
    .sort((a, b) => sortOrder(a.code) - sortOrder(b.code) || a.name.localeCompare(b.name, "en"))
    .map((c) => ({
      code: c.code,
      name: c.name,
      flag: c.emoji ?? "",
      currency: c.currency ?? "",
      currencySymbol: c.currencySymbol ?? "",
      dialCode: c.phone ? `+${c.phone}` : "",
    })),
  null,
  2,
)} as const;
`;
writeFileSync(join(ROOT, "src", "lib", "location", "countries.generated.ts"), ts);

// ── the world (gitignored) ──────────────────────────────────────────────────

if (WORLD) {
  const dir = join(ROOT, "database", "seed", "locations");
  mkdirSync(dir, { recursive: true });
  const index = [];
  let total = 0;
  for (const c of countries) {
    if (c.code === HOME) continue;
    const rows = await source(`contributions/cities/${c.code}.json`);
    const built = buildCities(c.code, rows, curated[c.code]);
    if (built.cities.length === 0) continue;
    writeFileSync(
      join(dir, `${c.code}.sql`),
      `-- ${c.name} (${c.code}): ${built.cities.length} places. GENERATED — see 004-locations.sql for provenance.\n\n${citySql(c.code, built)}\n`,
    );
    index.push({ code: c.code, name: c.name, cities: built.cities.length });
    total += built.cities.length;
  }
  writeFileSync(
    join(dir, "index.json"),
    JSON.stringify({ source: SOURCE_URL, countries: index }, null, 2) + "\n",
  );
  console.log(`world: ${index.length} countries, ${total} places → database/seed/locations/`);
}
