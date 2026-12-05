import { asc } from "drizzle-orm";
import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { categories } from "~/lib/db/schema";
import { fail, ok } from "~/lib/http";
import { CATEGORY_GROUPS } from "~/modules/listings/kinds";

export const categoryRoutes = new Hono<{ Bindings: CloudflareEnvironment }>().get(
  "/",
  async (c) => {
    const db = getDb(c.env);
    const rows = await db
      .select({
        id: categories.id,
        slug: categories.slug,
        name: categories.name,
        kind: categories.kind,
        groupSlug: categories.groupSlug,
        groupName: categories.groupName,
      })
      .from(categories)
      .orderBy(asc(categories.sortOrder));
    return c.json(ok({ categories: rows, groups: CATEGORY_GROUPS }));
  },
);

categoryRoutes.onError((err, c) => {
  console.error("Categories API error:", err);
  return c.json(fail("INTERNAL", "Something went wrong."), 500);
});
