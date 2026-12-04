import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb } from "~/lib/db";
import { stores } from "~/lib/db/schema";
import { fail, ok } from "~/lib/http";
import { ApiError } from "~/lib/http";
import { requireOwnedStore, requireUserFromRequest } from "~/modules/auth/guards";
import { listStoresForUser } from "~/modules/auth/session";
import { checkSlugSchema, createStoreSchema, e164Schema } from "./schema";
import { rewardReferrerForStoreOpened } from "~/modules/monetization/points";
import { checkSlugAvailability, createStoreForUser } from "./service";

export const patchStoreSchema = z
  .object({
    title: z.string().trim().min(2).max(100),
    description: z.string().trim().max(1000).nullable(),
    city: z.string().trim().min(2).max(80).nullable(),
    whatsappE164: e164Schema,
    logoKey: z.string().min(1).max(300).nullable(),
    deliveryTerms: z.string().trim().max(400).nullable(),
    paymentTerms: z.string().trim().max(400).nullable(),
  })
  .partial();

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
    // The referral card promises the referrer +100 pts "when they open a
    // store" — this is where that store comes into existence. A points
    // hiccup must never undo a successful store creation, so it is not
    // allowed to fail the request.
    await rewardReferrerForStoreOpened(c.env.DB, user.id).catch(() => undefined);
    return c.json(ok({ store }), 201);
  })

  .get("/mine", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const stores = await listStoresForUser(db, user.id);
    return c.json(ok({ stores }));
  })

  /** Update store settings (tenant-guarded — exercises requireOwnedStore). */
  .patch("/:id", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const store = await requireOwnedStore(db, user.id, c.req.param("id"));
    const parsed = patchStoreSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        issue ? `${issue.path.join(".")}: ${issue.message}` : "Invalid store data.",
      );
    }
    if (Object.keys(parsed.data).length === 0) {
      throw new ApiError(400, "EMPTY_PATCH", "Nothing to update.");
    }
    await db.update(stores).set(parsed.data).where(eq(stores.id, store.id));
    return c.json(ok({ updated: true }));
  })

  .onError((err, c) => {
    if (err instanceof ApiError) {
      return c.json(fail(err.code, err.message), err.status as 400);
    }
    console.error("Stores API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
