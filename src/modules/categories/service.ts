import { asc } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { categories } from "~/lib/db/schema";
import { toListingKind, type ListingKind } from "~/modules/listings/kinds";

export type CategoryOption = {
  id: string;
  slug: string;
  name: string;
  /** What a listing in this category is — decides the posting form's fields. */
  kind: ListingKind;
  groupSlug: string;
  groupName: string;
};

/**
 * Every category in display order, with the kind and group the pickers need.
 * One query for the posting form, the edit form, onboarding and the public
 * category pages, so no picker can forget the kind and post a flat as goods.
 */
export async function listCategoryOptions(db: Database): Promise<CategoryOption[]> {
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
    .orderBy(asc(categories.sortOrder), asc(categories.name));
  return rows.map((row) => ({ ...row, kind: toListingKind(row.kind) }));
}
