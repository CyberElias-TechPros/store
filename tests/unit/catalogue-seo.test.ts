import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { RouterContextProvider } from "react-router";
import { expect, it } from "vitest";
import { getDb } from "~/lib/db";
import { productImages, products, stores } from "~/lib/db/schema";
import { parseSearchFilters } from "~/modules/search/query";
import { searchProducts } from "~/modules/search/service";
import { catalogueDisplayName } from "~/modules/seo/catalogue-copy";
import { listingMetaDescription } from "~/modules/seo/listing-jsonld";
import { listProductEntries } from "~/modules/seo/service";
import { getPublishedProductById, listPublishedProducts } from "~/modules/storefront/service";
import { cloudflareContext } from "../../app/cloudflare";
import { loader, meta } from "../../app/routes/product.$slug";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

const source = {
  slug: "door-3",
  storeSlug: "slyelevator",
  name: "Door",
  description: "Queen Elizabeth door",
};

it("only corrects matches to the seller's reviewed source copy", () => {
  expect(catalogueDisplayName(source)).toBe("Queen Elizabeth Door");
  expect(catalogueDisplayName({ ...source, description: null })).toBe("Door");
  expect(catalogueDisplayName({ ...source, storeSlug: "other-store" })).toBe("Door");
  expect(catalogueDisplayName({ ...source, slug: "door-4" })).toBe("Door");
  expect(catalogueDisplayName({ ...source, name: "Seller's new name" })).toBe("Seller's new name");
});

it("uses actual price labels, store and city even for an empty description", () => {
  const input = {
    kind: "goods",
    name: "Bags",
    priceLabel: "₦50,000",
    storeTitle: "FJ LUXURY COLLECTION",
    city: "Enugu East",
  } as const;
  expect(listingMetaDescription(input)).toContain(
    "₦50,000, from FJ LUXURY COLLECTION in Enugu East",
  );
  expect(listingMetaDescription({ ...input, priceLabel: "Negotiable", city: null })).not.toContain(
    "₦0",
  );
  const detailed = listingMetaDescription({
    ...input,
    description: "0.5 kg. Ask the seller about colours. ".repeat(20),
  });
  expect(detailed).toContain("0.5 kg.");
  expect(detailed.length).toBeLessThanOrEqual(160);
});

it("updates public listings and metadata without a write to the listing or its URL", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bizz-catalogue-seo-"));
  try {
    const env = { DB: await openPreviewDatabase(join(dir, "store.db")) } as CloudflareEnvironment;
    const db = getDb(env);
    const [fixture] = await db
      .select()
      .from(products)
      .where(eq(products.slug, "leather-handbag-123"));
    await db
      .update(stores)
      .set({ title: "Slyelevator", slug: source.storeSlug, city: "Port Harcourt" })
      .where(eq(stores.id, fixture.storeId));
    await db
      .update(products)
      .set({
        slug: source.slug,
        name: source.name,
        description: source.description,
        priceMinor: 20_000_000,
      })
      .where(eq(products.id, fixture.id));
    const url = new URL("https://bizz.name.ng/product/door-3");
    const request = new Request(url, { headers: { "User-Agent": "Googlebot" } });
    const context = new RouterContextProvider();
    context.set(cloudflareContext, { env, ctx: {} as ExecutionContext });
    const data = await loader({
      request,
      url,
      params: { slug: source.slug },
      context,
      pattern: "/product/:slug",
    });
    expect(data.product).toMatchObject({
      name: "Queen Elizabeth Door",
      slug: source.slug,
      priceMinor: 20_000_000,
    });
    const tags = meta({ loaderData: data } as Parameters<typeof meta>[0]) ?? [];
    expect(tags).toContainEqual({
      title: "Queen Elizabeth Door in Port Harcourt — ₦200,000 | Slyelevator",
    });
    expect(tags).toContainEqual({ tagName: "link", rel: "canonical", href: url.href });
    expect(
      tags.some(
        (tag) =>
          "script:ld+json" in tag && JSON.stringify(tag).includes('"name":"Queen Elizabeth Door"'),
      ),
    ).toBe(true);
    expect(await getPublishedProductById(db, fixture.id)).toMatchObject({
      productName: "Queen Elizabeth Door",
    });
    expect(await listPublishedProducts(db, { storeId: fixture.storeId })).toContainEqual(
      expect.objectContaining({ slug: source.slug, name: "Queen Elizabeth Door" }),
    );
    const found = await searchProducts(
      db,
      parseSearchFilters(new URLSearchParams({ q: "Queen Elizabeth" })),
    );
    expect(found.items).toContainEqual(
      expect.objectContaining({ slug: source.slug, name: "Queen Elizabeth Door" }),
    );
    expect(await listProductEntries(db)).toContainEqual(
      expect.objectContaining({ loc: url.pathname }),
    );
    const [stored] = await db.select().from(products).where(eq(products.id, fixture.id));
    expect(stored).toMatchObject({
      name: source.name,
      description: source.description,
      priceMinor: 20_000_000,
      slug: source.slug,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("backfills the actual copy only on apply and makes new wording searchable", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bizz-catalogue-backfill-"));
  try {
    const file = join(dir, "store.db");
    const db = getDb({ DB: await openPreviewDatabase(file) } as CloudflareEnvironment);
    const [fixture] = await db
      .select()
      .from(products)
      .where(eq(products.slug, "leather-handbag-123"));
    await db
      .update(stores)
      .set({ slug: "fj-luxury-collection" })
      .where(eq(stores.id, fixture.storeId));
    await db
      .update(products)
      .set({ slug: "bags", name: "Bags", description: null })
      .where(eq(products.id, fixture.id));
    const run = (...args: string[]) =>
      execFileSync(process.execPath, ["scripts/apply-catalogue-copy.mjs", ...args], {
        encoding: "utf8",
        env: { ...process.env, TURSO_DATABASE_URL: `file:${file}`, TURSO_AUTH_TOKEN: "" },
      });
    const read = async () =>
      (await db.select().from(products).where(eq(products.id, fixture.id)))[0];
    const search = () =>
      searchProducts(db, parseSearchFilters(new URLSearchParams({ q: "duffel" })));
    expect(run()).toContain("0 matching listings");
    await db.insert(productImages).values({
      id: "image-fixture",
      productId: fixture.id,
      r2Key: "products/01a2411d-04dc-7228-bd93-21184be0440f.webp",
    });
    expect(run()).toContain("Would update /product/bags");
    expect(await read()).toMatchObject({ slug: "bags", name: "Bags", description: null });
    expect((await search()).items.some((item) => item.id === fixture.id)).toBe(false);
    expect(run("--apply")).toContain("Updated 1 listings");
    expect(await read()).toMatchObject({
      slug: "bags",
      name: "Travel & Gym Duffel Bag",
      priceMinor: fixture.priceMinor,
    });
    expect((await search()).items).toContainEqual(
      expect.objectContaining({ id: fixture.id, slug: "bags" }),
    );
    await db
      .update(products)
      .set({ description: "Seller measured this bag." })
      .where(eq(products.id, fixture.id));
    expect(run("--apply")).toContain("0 matching listings");
    expect((await read()).description).toBe("Seller measured this bag.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
