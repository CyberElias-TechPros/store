import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Database } from "~/lib/db";
import { cities, cityAliases, states, stores } from "~/lib/db/schema";
import { ApiError } from "~/lib/http";
import { findCountry } from "~/lib/location/countries";
import { locationKey } from "~/lib/location/key";

/**
 * Canonical places.
 *
 * The problem this module exists for: a vendor in Port Harcourt typed
 * "Port-Harcourt", the next one "PH", the next "port harcourt " — and the
 * storefront had five Port Harcourts, each with its own page, its own filter
 * value and its own slot in the ordering. Now a place is a row with an id
 * (`cities`, seeded from an open dataset plus our own aliases and areas), and
 * everything a vendor types is *resolved* to one of those rows before it is
 * saved. The text columns on `stores` still exist, but they hold the canonical
 * spelling, written from the row.
 *
 * Two ideas carry the rest:
 *
 *  - **key** — `locationKey(name)`: lower-case letters and digits only, so the
 *    spelling noise (case, spaces, hyphens, dots) never reaches the comparison.
 *    Variants the key cannot absorb ("PH", "Oshogbo") are rows in
 *    `city_aliases`.
 *  - **metro** — `cities.metro_id`: Lekki, Ikeja and Yaba are *part of* Lagos.
 *    A store keeps its own area, and the Lagos page, the Lagos filter and the
 *    Lagos count include it. `placeScopeSql` is that rule as SQL.
 */

export type StateOption = {
  id: number;
  code: string | null;
  name: string;
  type: string | null;
};

export type Place = {
  id: number;
  name: string;
  slug: string;
  type: string | null;
  countryCode: string;
  /** The first-level state (Lagos, Rivers, Greater Accra). */
  stateId: number;
  stateName: string;
  stateCode: string | null;
  /** The city this place is part of, when it is an area or LGA of one. */
  metroId: number | null;
  metroName: string | null;
  metroSlug: string | null;
  population: number | null;
  latitude: number | null;
  longitude: number | null;
};

const metro = alias(cities, "metro");

const PLACE_COLUMNS = {
  id: cities.id,
  name: cities.name,
  slug: cities.slug,
  type: cities.type,
  countryCode: cities.countryCode,
  stateId: cities.topStateId,
  stateName: states.name,
  stateCode: states.code,
  metroId: cities.metroId,
  metroName: metro.name,
  metroSlug: metro.slug,
  population: cities.population,
  latitude: cities.latitude,
  longitude: cities.longitude,
};

/** Big places first, then alphabetical — the order every list here uses. */
const BY_SIZE = [desc(sql`COALESCE(${cities.population}, 0)`), asc(cities.name)];

function placeQuery(db: Database) {
  return db
    .select(PLACE_COLUMNS)
    .from(cities)
    .innerJoin(states, eq(states.id, cities.topStateId))
    .leftJoin(metro, eq(metro.id, cities.metroId));
}

/** The first-level divisions of a country, for the State picker. */
export async function listStates(db: Database, countryCode: string): Promise<StateOption[]> {
  const code = countryCode.trim().toUpperCase();
  return db
    .select({ id: states.id, code: states.code, name: states.name, type: states.type })
    .from(states)
    .where(and(eq(states.countryCode, code), isNull(states.parentId)))
    .orderBy(asc(states.name));
}

export async function getState(db: Database, id: number): Promise<StateOption | null> {
  const rows = await db
    .select({ id: states.id, code: states.code, name: states.name, type: states.type })
    .from(states)
    .where(eq(states.id, id))
    .limit(1);
  return rows[0] ?? null;
}

export async function getPlace(db: Database, id: number): Promise<Place | null> {
  const rows = await placeQuery(db).where(eq(cities.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function findPlaceBySlug(db: Database, slug: string): Promise<Place | null> {
  const wanted = slug.trim().toLowerCase();
  if (!wanted) return null;
  const rows = await placeQuery(db).where(eq(cities.slug, wanted)).limit(1);
  return rows[0] ?? null;
}

/** Every place in a state, biggest first — the City picker before anything is typed. */
export async function listPlacesInState(
  db: Database,
  stateId: number,
  limit = 500,
): Promise<Place[]> {
  return placeQuery(db)
    .where(eq(cities.topStateId, stateId))
    .orderBy(...BY_SIZE)
    .limit(limit);
}

/** The areas and LGAs that are part of a city (Lagos → Lekki, Ikeja, …). */
export async function listMetroMembers(db: Database, metroId: number): Promise<Place[]> {
  return placeQuery(db)
    .where(eq(cities.metroId, metroId))
    .orderBy(...BY_SIZE);
}

/**
 * Type-ahead over a country's places. Matches the start of a name first
 * ("lek" → Lekki), then anywhere in it ("harcourt" → Port Harcourt), then the
 * aliases ("ph" → Port Harcourt, "oshogbo" → Osogbo). Exact matches lead,
 * then prefixes, then by size.
 */
export async function searchPlaces(
  db: Database,
  opts: { countryCode: string; stateId?: number | null; q: string; limit?: number },
): Promise<Place[]> {
  const limit = Math.min(Math.max(opts.limit ?? 12, 1), 50);
  const country = opts.countryCode.trim().toUpperCase();
  const key = locationKey(opts.q).slice(0, 40);
  if (!key) {
    if (opts.stateId) return listPlacesInState(db, opts.stateId, limit);
    return placeQuery(db)
      .where(eq(cities.countryCode, country))
      .orderBy(...BY_SIZE)
      .limit(limit);
  }

  const prefix = sql`substr(${cities.key}, 1, ${key.length}) = ${key}`;
  const anywhere = sql`instr(${cities.key}, ${key}) > 0`;
  const viaAlias = sql`${cities.id} IN (
    SELECT ${cityAliases.cityId} FROM ${cityAliases}
    WHERE ${cityAliases.countryCode} = ${country}
      AND substr(${cityAliases.key}, 1, ${key.length}) = ${key}
  )`;
  const conditions = [
    eq(cities.countryCode, country),
    sql`(${prefix} OR ${anywhere} OR ${viaAlias})`,
  ];

  // A chosen state ranks its places first but does not hide the rest: a vendor
  // who picked Rivers and then types "Lagos" meant Lagos, and picking it moves
  // the state along with it.
  const inState = opts.stateId
    ? [sql`CASE WHEN ${cities.topStateId} = ${opts.stateId} THEN 0 ELSE 1 END`]
    : [];

  return placeQuery(db)
    .where(and(...conditions))
    .orderBy(
      ...inState,
      sql`CASE WHEN ${cities.key} = ${key} THEN 0 WHEN ${prefix} THEN 1 ELSE 2 END`,
      ...BY_SIZE,
    )
    .limit(limit);
}

/**
 * What a vendor typed → the place they meant, or null.
 *
 * Exact key match inside the country first — if two states have the place
 * (Obi in Benue and in Nasarawa), the one in the state they named wins, then
 * the most populous. Failing that, the alias table. Anything else is genuinely
 * unknown and stays as text until an admin adds it.
 */
export async function resolvePlace(
  db: Database,
  opts: { countryCode: string; text: string; stateId?: number | null; stateText?: string | null },
): Promise<Place | null> {
  const country = opts.countryCode.trim().toUpperCase();
  const key = locationKey(opts.text);
  if (!key) return null;

  const stateKey = locationKey(opts.stateText);
  const matches = await placeQuery(db)
    .where(and(eq(cities.countryCode, country), eq(cities.key, key)))
    .orderBy(...BY_SIZE)
    .limit(20);
  if (matches.length > 0) {
    if (opts.stateId) {
      const inState = matches.find((m) => m.stateId === opts.stateId);
      if (inState) return inState;
    }
    if (stateKey) {
      const inNamedState = matches.find(
        (m) => locationKey(m.stateName) === stateKey || locationKey(m.stateCode) === stateKey,
      );
      if (inNamedState) return inNamedState;
    }
    return matches[0]!;
  }

  const aliasRows = await db
    .select({ cityId: cityAliases.cityId })
    .from(cityAliases)
    .where(and(eq(cityAliases.countryCode, country), eq(cityAliases.key, key)))
    .limit(1);
  const viaAlias = aliasRows[0];
  return viaAlias ? getPlace(db, viaAlias.cityId) : null;
}

/** A state by id, name or code within a country — "Lagos", "LA", "lagos state". */
export async function resolveState(
  db: Database,
  opts: { countryCode: string; stateId?: number | null; text?: string | null },
): Promise<StateOption | null> {
  if (opts.stateId) {
    const byId = await getState(db, opts.stateId);
    if (byId) return byId;
  }
  const key = locationKey(opts.text);
  if (!key) return null;
  const all = await listStates(db, opts.countryCode);
  return (
    all.find((s) => locationKey(s.name) === key) ??
    all.find((s) => locationKey(s.code) === key) ??
    // "Lagos State", "Rivers State" — the word people add.
    all.find((s) => `${locationKey(s.name)}state` === key) ??
    null
  );
}

// ── SQL fragments shared by the storefront, search and mobile queries ───────

/** Rows whose city is `placeId` or any area/LGA that is part of it. */
export function placeScopeSql(cityIdColumn: SQL, placeId: number): SQL {
  return sql`(${cityIdColumn} = ${placeId} OR ${cityIdColumn} IN (SELECT id FROM cities WHERE metro_id = ${placeId}))`;
}

/**
 * A free-text city filter ("Lagos", "PH", "port-harcourt", "Lekki") as a WHERE
 * fragment. Resolved through keys and aliases so every spelling of a place
 * lands on the same canonical rows — including the areas of a metro — and a
 * store the dataset does not know yet still matches on its own text.
 */
export function cityFilterSql(
  text: string,
  columns: { cityId: SQL; city: SQL },
  countryCode?: string | null,
): SQL {
  const key = locationKey(text);
  const plain = text.trim().toLowerCase();
  const inCountry = countryCode
    ? sql` AND country_code = ${countryCode.trim().toUpperCase()}`
    : sql``;
  const targets = sql`(
    SELECT id FROM cities WHERE (key = ${key} OR slug = ${plain})${inCountry}
    UNION SELECT city_id FROM city_aliases WHERE key = ${key}${inCountry}
  )`;
  return sql`(
    ${columns.cityId} IN (SELECT id FROM cities WHERE id IN ${targets} OR metro_id IN ${targets})
    OR (${columns.cityId} IS NULL AND lower(trim(${columns.city})) = ${plain})
  )`;
}

/** Same idea for a state filter ("Lagos", "LA", "Rivers State"). */
export function stateFilterSql(
  text: string,
  columns: { stateId: SQL; state: SQL },
  countryCode?: string | null,
): SQL {
  const key = locationKey(text);
  const plain = text.trim().toLowerCase();
  const inCountry = countryCode
    ? sql` AND country_code = ${countryCode.trim().toUpperCase()}`
    : sql``;
  const keyed = (column: SQL) =>
    sql`replace(replace(replace(replace(lower(${column}), ' ', ''), '-', ''), '.', ''), '''', '')`;
  return sql`(
    ${columns.stateId} IN (
      SELECT id FROM states WHERE parent_id IS NULL${inCountry}
        AND (${keyed(sql`name`)} = ${key} OR ${keyed(sql`name`)} || 'state' = ${key} OR lower(code) = ${key})
    )
    OR (${columns.stateId} IS NULL AND lower(trim(${columns.state})) = ${plain})
  )`;
}

// ── store writes ────────────────────────────────────────────────────────────

export type StoreLocationInput = {
  country: string;
  cityId?: number | null;
  city?: string | null;
  stateId?: number | null;
  state?: string | null;
};

export type StoreLocation = {
  country: string;
  cityId: number | null;
  city: string | null;
  stateId: number | null;
  state: string | null;
  /** The place the store resolved to — null when the city stayed free text. */
  place: Place | null;
};

/**
 * Everything a store write needs from a location choice. A picked city (by id)
 * is the source of truth and must belong to the store's country; typed text is
 * resolved through keys and aliases and kept as typed only when nothing
 * matches, so the storefront can still show "Somewhere, Oyo" rather than
 * nothing. Either way the state is derived from the city when there is one —
 * a store cannot be in Lekki and in Rivers.
 */
export async function resolveStoreLocation(
  db: Database,
  input: StoreLocationInput,
): Promise<StoreLocation> {
  const country = input.country.trim().toUpperCase();
  if (!findCountry(country)) {
    throw new ApiError(400, "VALIDATION_ERROR", "country: unknown country code.");
  }

  let place: Place | null = null;
  if (input.cityId != null) {
    place = await getPlace(db, input.cityId);
    if (!place || place.countryCode !== country) {
      throw new ApiError(400, "VALIDATION_ERROR", "cityId: not a city in that country.");
    }
  } else if (input.city?.trim()) {
    place = await resolvePlace(db, {
      countryCode: country,
      text: input.city,
      stateId: input.stateId ?? null,
      stateText: input.state ?? null,
    });
  }

  if (place) {
    return {
      country,
      cityId: place.id,
      city: place.name,
      stateId: place.stateId,
      state: place.stateName,
      place,
    };
  }

  const state = await resolveState(db, {
    countryCode: country,
    stateId: input.stateId ?? null,
    text: input.state ?? null,
  });
  return {
    country,
    cityId: null,
    city: input.city?.trim() || null,
    stateId: state?.id ?? null,
    state: state?.name ?? input.state?.trim() ?? null,
    place: null,
  };
}

// ── admin ───────────────────────────────────────────────────────────────────

export type UnresolvedCity = {
  city: string;
  state: string | null;
  country: string;
  storeCount: number;
};

/**
 * Cities vendors typed that nothing in the dataset or the alias list matched.
 * The to-do list for scripts/locations/aliases.json: each row becomes an alias
 * (a misspelling) or an `extra` place (a real area we lack), and the backfill
 * then attaches the stores.
 */
export async function listUnresolvedCities(db: Database, limit = 100): Promise<UnresolvedCity[]> {
  const rows = await db
    .select({
      city: stores.city,
      state: stores.state,
      country: stores.country,
      storeCount: sql<number>`count(*)`,
    })
    .from(stores)
    .where(
      sql`${stores.cityId} IS NULL AND ${stores.city} IS NOT NULL AND trim(${stores.city}) <> ''`,
    )
    .groupBy(stores.country, sql`lower(trim(${stores.city}))`, stores.state)
    .orderBy(desc(sql`count(*)`), asc(stores.city))
    .limit(limit);
  return rows.flatMap((r) =>
    r.city
      ? [{ city: r.city, state: r.state, country: r.country, storeCount: Number(r.storeCount) }]
      : [],
  );
}
