import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { fail, ok } from "~/lib/http";
import { ApiError } from "~/lib/http";
import { requireUserFromRequest } from "~/modules/auth/guards";
import { listStoresForUser } from "~/modules/auth/session";
import { checkSlugSchema, createStoreSchema } from "./schema";
import { checkSlugAvailability, createStoreForUser } from "./service";

export const storeRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .post("/check-slug", async (c) => {
    const db = getDb(c.env);
    const parsed = checkSlugSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid slug.");
    const result = await checkSlugAvailability(db, parsed.data.slug);
    return c.json(ok(result));
  })

  .post("/", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const parsed = createStoreSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        issue ? `${issue.path.join(".")}: ${issue.message}` : "Invalid store data.",
      );
    }
    const store = await createStoreForUser(db, user, parsed.data);
    return c.json(ok({ store }), 201);
  })

  .get("/mine", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const stores = await listStoresForUser(db, user.id);
    return c.json(ok({ stores }));
  })

  .onError((err, c) => {
    if (err instanceof ApiError) {
      return c.json(fail(err.code, err.message), err.status as 400);
    }
    console.error("Stores API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
