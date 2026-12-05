import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { ApiError, fail, ok } from "~/lib/http";
import { COUNTRIES, findCountry, getCountryByCode } from "~/lib/location/countries";
import {
  findPlaceBySlug,
  listMetroMembers,
  listPlacesInState,
  listStates,
  resolvePlace,
  searchPlaces,
} from "./service";

/**
 * Public, read-only location data for pickers and clients.
 *
 *   GET /countries                      every country (code, name, flag, currency, dial code)
 *   GET /countries/:code                one country + its first-level states
 *   GET /countries/:code/states         the states alone
 *   GET /states/:id/cities              every place in a state, biggest first
 *   GET /cities/search?country=NG&state=306&q=lek   type-ahead (keys + aliases)
 *   GET /cities/resolve?country=NG&q=PH             what free text means, or null
 *   GET /cities/:slug                   one place + the areas that are part of it
 *
 * Reference data changes with a deploy, not with traffic, so every response is
 * cacheable for a day.
 */
const CACHE = "public, max-age=86400, stale-while-revalidate=604800";

function parseId(value: string | undefined): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function requireCountry(code: string | undefined) {
  const country = findCountry(code);
  if (!country) throw new ApiError(404, "NOT_FOUND", "Unknown country code.");
  return country;
}

export const locationsRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .get("/countries", (c) => {
    c.header("Cache-Control", CACHE);
    return c.json(ok({ countries: COUNTRIES }));
  })

  .get("/countries/:code", async (c) => {
    const country = getCountryByCode(c.req.param("code"));
    const states = await listStates(getDb(c.env), country.code);
    c.header("Cache-Control", CACHE);
    return c.json(ok({ country, states }));
  })

  .get("/countries/:code/states", async (c) => {
    const country = requireCountry(c.req.param("code"));
    const states = await listStates(getDb(c.env), country.code);
    c.header("Cache-Control", CACHE);
    return c.json(ok({ states }));
  })

  .get("/states/:id/cities", async (c) => {
    const id = parseId(c.req.param("id"));
    if (!id) throw new ApiError(404, "NOT_FOUND", "Unknown state.");
    const limit = Math.min(Number(c.req.query("limit")) || 500, 1000);
    const cities = await listPlacesInState(getDb(c.env), id, limit);
    c.header("Cache-Control", CACHE);
    return c.json(ok({ cities }));
  })

  .get("/cities/search", async (c) => {
    const country = requireCountry(c.req.query("country") ?? "NG");
    const stateId = parseId(c.req.query("state"));
    const q = (c.req.query("q") ?? "").slice(0, 80);
    const limit = Math.min(Number(c.req.query("limit")) || 12, 50);
    const cities = await searchPlaces(getDb(c.env), {
      countryCode: country.code,
      stateId,
      q,
      limit,
    });
    c.header("Cache-Control", CACHE);
    return c.json(ok({ cities }));
  })

  .get("/cities/resolve", async (c) => {
    const country = requireCountry(c.req.query("country") ?? "NG");
    const q = (c.req.query("q") ?? "").slice(0, 80);
    const city = q.trim()
      ? await resolvePlace(getDb(c.env), {
          countryCode: country.code,
          text: q,
          stateId: parseId(c.req.query("state")),
          stateText: c.req.query("stateName") ?? null,
        })
      : null;
    c.header("Cache-Control", CACHE);
    return c.json(ok({ city }));
  })

  .get("/cities/:slug", async (c) => {
    const db = getDb(c.env);
    const city = await findPlaceBySlug(db, c.req.param("slug"));
    if (!city) throw new ApiError(404, "NOT_FOUND", "Unknown city.");
    const areas = await listMetroMembers(db, city.id);
    c.header("Cache-Control", CACHE);
    return c.json(ok({ city, areas }));
  })

  .onError((err, c) => {
    if (err instanceof ApiError) {
      return c.json(fail(err.code, err.message), err.status as 400);
    }
    console.error("Locations API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
