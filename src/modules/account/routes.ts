import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { ApiError, fail } from "~/lib/http";
import { requireUserFromRequest } from "~/modules/auth/guards";
import { listHiddenStores, setHidden } from "~/modules/enquiries/hidden-stores";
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

  /**
   * "Hide this store" (#22).
   *
   * Two routes because the buyer needs to see the list as well as add to it: a
   * control that hides a shop with no way back to it is a trap, and the spec's
   * ask was a filter rather than a permanent decision.
   */
  .get("/hidden-stores", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    return c.json({ success: true, data: { stores: await listHiddenStores(db, user.id) } });
  })
  .post("/hidden-stores", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const body = (await c.req.json().catch(() => null)) as {
      storeId?: unknown;
      hidden?: unknown;
    } | null;
    const storeId = String(body?.storeId ?? "");
    if (!storeId) {
      throw new ApiError(400, "INVALID_INPUT", "storeId is required.");
    }
    const result = await setHidden(db, user.id, storeId, body?.hidden !== false);
    if (!result.ok) throw new ApiError(409, "HIDDEN_STORE_LIMIT", result.reason);
    return c.json({ success: true, data: { hidden: result.hidden } });
  })

  .onError((err, c) => {
    if (err instanceof ApiError) return c.json(fail(err.code, err.message), err.status as 400);
    console.error("Account API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
