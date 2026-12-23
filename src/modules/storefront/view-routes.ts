import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { fail, ok } from "~/lib/http";
import { parseVisit, recordVisit } from "./visits";

/** `POST /api/v1/visits`; see `visits.ts`. */
export const viewRoutes = new Hono<{ Bindings: CloudflareEnvironment }>().post(
  "/visits",
  async (c) => {
    const visit = parseVisit(await c.req.json().catch(() => null));
    if (!visit) return c.json(fail("VALIDATION_ERROR", "Invalid visit."), 400);
    const data = await recordVisit(getDb(c.env), c.req.raw, visit);
    c.header("Cache-Control", "no-store");
    return c.json(ok(data));
  },
);
