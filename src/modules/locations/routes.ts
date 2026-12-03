import { Hono } from "hono";
import { ok } from "~/lib/http";
import { COUNTRIES, getCountryByCode } from "~/lib/location/countries";

export const locationsRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .get("/countries", (c) => {
    return c.json(ok({ countries: COUNTRIES }));
  })
  .get("/countries/:code", (c) => {
    const code = c.req.param("code");
    const country = getCountryByCode(code);
    return c.json(ok({ country }));
  });
