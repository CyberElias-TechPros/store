import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { ApiError, fail } from "~/lib/http";
import { requireUserFromRequest } from "~/modules/auth/guards";
import { buildAccountExport } from "./export";

/**
 * `GET /api/v1/account/export` — the access right, self-service.
 *
 * A data-subject request that needs an operator to run SQL is a right in name
 * only. This returns the same inventory the privacy policy describes, as a JSON
 * file, without needing a support ticket. Sign-in is enough: the export is the
 * caller's own rows and nothing else.
 *
 * `Cache-Control: no-store` because the response is personal data, and the
 * filename is dated so two exports do not overwrite each other on a laptop.
 */
export const accountRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .get("/export", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const payload = await buildAccountExport(db, user.id);
    const day = payload.generatedAt.slice(0, 10);
    return new Response(JSON.stringify(payload, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="bizz-export-${day}.json"`,
        "Cache-Control": "no-store",
      },
    });
  })

  .onError((err, c) => {
    if (err instanceof ApiError) return c.json(fail(err.code, err.message), err.status as 400);
    console.error("Account API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
