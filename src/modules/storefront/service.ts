import { catalogueDisplayDescription, catalogueDisplayName } from "~/modules/seo/catalogue-copy";
import { activePromotion } from "~/modules/monetization/promotion";
import type { BoostKind } from "~/modules/monetization/plans";
import { and, asc, count, desc, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Database } from "~/lib/db";
import { prepared } from "~/lib/db/prepared";
import {
  categories,
  cities,
  enquiries,
  merchants,
  productImages,
  products,
  stores,
} from "~/lib/db/schema";
import { normalizeCityFilter } from "./search";
import { distanceSql } from "~/modules/locations/distance";
import { cityFilterSql, placeScopeSql } from "~/modules/locations/service";
import {
  parseAttributes,
  toListingKind,
  type Attributes,
  type ListingKind,
  type PricePeriod,
  type PriceType,
} from "~/modules/listings/kinds";
import { listStoreChannelsBySlug } from "~/modules/channels";
import type { StoreChannelRow } from "~/lib/db/schema";
import { topSlots } from "~/lib/db/schema";

/** Public storefront queries. Everything here filters to published rows only. */

/**
 * "A shopper can reach this row": the product is published and its store is
 * published. Every public count in the storefront derives from this one
 * condition, because two definitions of *live* is how a homepage ends up
 * advertising 17 items in a category whose shelf holds 16.
 *
 * Exported for `navigation.ts` and `cities.ts`, which add their own extra
 * conditions on top of it rather than restating it.
 */
export const PUBLISHED = and(eq(products.status, "published"), eq(stores.status, "published"));

export type PublicStore = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string;
  postalCode: string | null;
  currency: string;
  whatsappE164: string;
  logoKey: string | null;
  viewCount: number;
  createdAt: Date;
  deliveryTerms: string | null;
  paymentTerms: string | null;
  /**
   * Whether the store accepts payment on delivery (migration 0027). Three
   * states that must stay distinct: null means the vendor has not said, true
   * means they accept it, false means they do not. A shop that never filled the
   * field in is never published as *refusing* it.
   */
  payOnDelivery: boolean | null;
  /** When the shop is open, in the vendor's own words. Null = not said. */
  tradingHours: string | null;
  /** A pasted map link. Null = not said. */
  mapUrl: string | null;
  kingschatUserId: string | null;
  /**
   * The vendor's own number, rendered as a `tel:` link (#26). Null means "not
   * published", and nothing renders — the WhatsApp spine is the primary contact
   * and this is a second door for a buyer who would rather ring.
   */
  phoneE164: string | null;
  /**
   * How the vendor takes payment (#43). A statement about the vendor, never a
   * checkout step: Bizz does not hold money. `unknown` renders nothing.
   */
  paymentMethods: "unknown" | "cash" | "transfer" | "cash_or_transfer";
  /** Structured delivery; `deliverySummary` turns these into one line. */
  deliversTo: "nationwide" | "local" | "pickup" | null;
  deliveryFeeMinor: number | null;
  deliveryEtaDays: number | null;
  deliveryAreas: string | null;
  /** NULL = never asked, 0 = no returns, N = a window in days. */
  returnDays: number | null;
  /**
   * The store's declared optional channels (email, Telegram, phone, Instagram,
   * Facebook, website), active rows only, in presentation order. Empty means
   * "WhatsApp only". The WhatsApp spine is never a row here — it is the
   * NOT NULL `whatsappE164` above, and the contact sheet renders it first.
   */
  channels: StoreChannelRow[];
};

export type PublicProductSummary = {
  promoted?: boolean;
  id: string;
  slug: string;
  name: string;
  priceMinor: number;
  currency: string;
  priceType: PriceType;
  pricePeriod: PricePeriod | null;
  stockStatus: "in_stock" | "out_of_stock";
  /** NULL = the vendor is not counting (see `products/stock.ts`). */
  stockQuantity: number | null;
  /** Pre-discount price, only when it is a genuine sale. */
  compareAtPriceMinor: number | null;
  /**
   * The listing's condition, as one of the kind's own option values
   * (`new`, `used_good`, `foreign_used`, …). Null when the vendor has not said.
   * Carried on the summary because the search card is where a buyer compares
   * two used phones, and a card that hides the condition forces them into
   * every listing to find out.
   */
  condition: string | null;
  /**
   * True while the listing holds a live TOP slot in its category
   * (docs/jiji-feature-gap-analysis.md #36). A TOP slot outranks an ordinary
   * boost, and the card renders a badge for it, so the summary carries the flag
   * rather than making every card re-derive it.
   */
  topSlot: boolean;
  /**
   * When the listing was first published, or null for a listing created before
   * the column existed. A saved search needs this to know which matches are
   * *new* rather than everything the search returns.
   */
  publishedAt: Date | null;
  listingType: ListingKind;
  storeSlug: string;
  storeTitle: string;
  storeCity: string | null;
  storeState: string | null;
  storeCountry: string;
  /** Wholesale offer: per-unit price at `moq`+ units. Both or neither. */
  moq: number | null;
  wholesalePriceMinor: number | null;
  image: string | null; // first image base key
};

export type PublicProduct = PublicProductSummary & {
  description: string | null;
  /** The kind's own details (year, bedrooms, employment type…), already sanitised. */
  attributes: Attributes;
  categoryName: string | null;
  categorySlug: string | null;
  storeId: string;
  storeLogoKey: string | null;
  storeWhatsappE164: string;
  /**
   * The shop's declared delivery and return terms, carried with the listing
   * because the product page is where a buyer decides whether to trust them —
   * and where the merchant-listing markup reads them from. All nullable: a
   * shop that has said nothing publishes nothing.
   */
  storeDeliversTo: "nationwide" | "local" | "pickup" | null;
  storeDeliveryFeeMinor: number | null;
  storeDeliveryEtaDays: number | null;
  storeDeliveryAreas: string | null;
  storeReturnDays: number | null;
  /**
   * The shop's declared pay-on-delivery answer, carried with the listing for
   * the same reason the delivery terms are: the product page is where a buyer
   * decides whether to trust the terms, and the chat message that opens the
   * conversation should not have to ask a question the vendor already answered.
   */
  storePayOnDelivery: boolean | null;
  images: string[];
  /**
   * The listing's short clip, as an R2 base key (`products/<uuid>.mp4`), or
   * null when the vendor uploaded none. A clip answers more questions than
   * three photos — which is why the completeness meter has always scored it —
   * but it is never required, and a listing without one is a complete listing.
   */
  videoKey: string | null;
  viewCount: number;
  waClicks: number;
  publishedAt: Date | null;
};

const SUMMARY_COLUMNS = {
  id: products.id,
  slug: products.slug,
  name: products.name,
  priceMinor: products.priceMinor,
  currency: products.currency,
  priceType: products.priceType,
  pricePeriod: products.pricePeriod,
  stockStatus: products.stockStatus,
  stockQuantity: products.stockQuantity,
  compareAtPriceMinor: products.compareAtPriceMinor,
  condition: products.condition,
  publishedAt: products.publishedAt,
  listingType: products.listingType,
  moq: products.moq,
  wholesalePriceMinor: products.wholesalePriceMinor,
  storeSlug: stores.slug,
  storeTitle: stores.title,
  storeCity: stores.city,
  storeState: stores.state,
  storeCountry: stores.country,
};

export async function getPublishedStoreBySlug(
  db: Database,
  slug: string,
): Promise<PublicStore | null> {
  const [rows, channelRows] = await Promise.all([
    prepared(db, "store-by-slug", (db) =>
      db
        .select()
        .from(stores)
        .where(and(eq(stores.slug, sql.placeholder("slug")), eq(stores.status, "published")))
        .limit(1)
        .prepare(),
    ).all({ slug }),
    listStoreChannelsBySlug(db, slug),
  ]);
  const row = rows[0];
  if (!row) return null;
  const channels = channelRows.filter((c) => c.active);
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    address: row.address,
    city: row.city,
    state: row.state,
    country: row.country,
    postalCode: row.postalCode,
    currency: row.currency,
    whatsappE164: row.whatsappE164,
    logoKey: row.logoKey,
    viewCount: row.viewCount,
    createdAt: row.createdAt,
    deliveryTerms: row.deliveryTerms,
    paymentTerms: row.paymentTerms,
    payOnDelivery: row.payOnDelivery,
    tradingHours: row.tradingHours,
    mapUrl: row.mapUrl,
    kingschatUserId: row.kingschatUserId,
    phoneE164: row.phoneE164,
    paymentMethods: row.paymentMethods,
    deliversTo: row.deliversTo,
    deliveryFeeMinor: row.deliveryFeeMinor,
    deliveryEtaDays: row.deliveryEtaDays,
    deliveryAreas: row.deliveryAreas,
    returnDays: row.returnDays,
    channels,
  };
}

/** Resolve the internal store id a product belongs to (for click attribution). */
export async function getPublishedProductById(db: Database, productId: string) {
  const rows = await db
    .select({
      productId: products.id,
      productSlug: products.slug,
      productName: products.name,
      description: products.description,
      imageKey: sql<
        string | null
      >`(SELECT pi.r2_key FROM product_images pi WHERE pi.product_id = ${products.id} ORDER BY pi.sort_order LIMIT 1)`,
      priceMinor: products.priceMinor,
      currency: products.currency,
      priceType: products.priceType,
      pricePeriod: products.pricePeriod,
      listingType: products.listingType,
      stockStatus: products.stockStatus,
      storeId: stores.id,
      storeSlug: stores.slug,
      storeTitle: stores.title,
      whatsappE164: stores.whatsappE164,
      // The shop's declared payment answer, so the prefilled chat message can
      // carry it instead of making the buyer ask a question the storefront
      // already answered.
      storePayOnDelivery: stores.payOnDelivery,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .where(and(eq(products.id, productId), PUBLISHED))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const { description, imageKey, ...product } = row;
  return {
    ...product,
    productName: catalogueDisplayName({
      slug: row.productSlug,
      storeSlug: row.storeSlug,
      name: row.productName,
      description,
      imageKey,
    }),
  };
}

export async function getPublishedProductBySlug(
  db: Database,
  slug: string,
): Promise<PublicProduct | null> {
  const [rows, imageRows] = await Promise.all([
    prepared(db, "product-by-slug", (db) =>
      db
        .select({
          ...SUMMARY_COLUMNS,
          description: products.description,
          attributesJson: products.attributesJson,
          videoKey: products.videoKey,
          viewCount: products.viewCount,
          waClicks: products.waClicks,
          publishedAt: products.publishedAt,
          storeId: stores.id,
          storeLogoKey: stores.logoKey,
          storeWhatsappE164: stores.whatsappE164,
          storeDeliversTo: stores.deliversTo,
          storeDeliveryFeeMinor: stores.deliveryFeeMinor,
          storeDeliveryEtaDays: stores.deliveryEtaDays,
          storeDeliveryAreas: stores.deliveryAreas,
          storeReturnDays: stores.returnDays,
          storePayOnDelivery: stores.payOnDelivery,
          categoryName: categories.name,
          categorySlug: categories.slug,
        })
        .from(products)
        .innerJoin(stores, eq(products.storeId, stores.id))
        .leftJoin(categories, eq(products.categoryId, categories.id))
        .where(and(eq(products.slug, sql.placeholder("slug")), PUBLISHED))
        .limit(1)
        .prepare(),
    ).all({ slug }),
    // By slug, not by the id the first query finds, so both go in one trip.
    prepared(db, "product-images", (db) =>
      db
        .select({ r2Key: productImages.r2Key })
        .from(productImages)
        .innerJoin(products, eq(productImages.productId, products.id))
        .where(eq(products.slug, sql.placeholder("slug")))
        .orderBy(asc(productImages.sortOrder))
        .prepare(),
    ).all({ slug }),
  ]);
  const row = rows[0];
  if (!row) return null;

  const images = imageRows.map((i) => i.r2Key);

  const { attributesJson, ...rest } = row;
  const listingType = toListingKind(rest.listingType);
  const source = { ...rest, imageKey: images[0] };
  return {
    ...rest,
    // A single-listing read has no top-slot join; the product page renders the
    // badge from the loader, not from this shape. `false` keeps the type honest
    // without adding a query nothing consumes.
    topSlot: false,
    name: catalogueDisplayName(source),
    description: catalogueDisplayDescription(source),
    listingType,
    attributes: parseAttributes(listingType, attributesJson),
    image: images[0] ?? null,
    images,
  };
}

type Scope = {
  storeId?: string;
  categorySlug?: string;
  excludeProductId?: string;
  dealsOnly?: boolean;
};

/** The fixed-shape filters, as placeholders. `scopeKey` says which are present. */
function scopeConditions(opts: Scope) {
  return [
    opts.storeId ? eq(products.storeId, sql.placeholder("storeId")) : undefined,
    opts.categorySlug ? eq(categories.slug, sql.placeholder("categorySlug")) : undefined,
    opts.excludeProductId ? ne(products.id, sql.placeholder("excludeProductId")) : undefined,
    // A deal is a listing that states a previous price above its current one.
    // `compare_at_price_minor > price_minor` rather than "is not null" because a
    // vendor who types the same number twice has not made an offer, and
    // rendering "was ₦15,000, now ₦15,000" as a saving is a lie about a
    // discount. The comparison also excludes a vendor who put the *higher*
    // number in `price_minor` by mistake — that listing is not on sale.
    opts.dealsOnly
      ? sql`${products.compareAtPriceMinor} is not null and ${products.compareAtPriceMinor} > ${products.priceMinor}`
      : undefined,
  ].filter((condition) => condition !== undefined);
}

const scopeKey = (opts: Scope) =>
  [
    opts.storeId && "store",
    opts.categorySlug && "category",
    opts.excludeProductId && "exclude",
    opts.dealsOnly && "deals",
  ]
    .filter(Boolean)
    .join("+");

const scopeValues = ({ storeId, categorySlug, excludeProductId }: Scope) => ({
  storeId,
  categorySlug,
  excludeProductId,
});

export async function listPublishedProducts(
  db: Database,
  opts: {
    storeId?: string;
    promotion?: BoostKind;
    categorySlug?: string;
    /** Case-insensitive substring filter within the listing. */
    q?: string | null;
    /** A city as typed in a URL ("Lagos", "PH", "port-harcourt") — resolved
     *  through the canonical places, areas of a metro included. */
    city?: string | null;
    /** Only listings stating a previous price above their current one. */
    dealsOnly?: boolean;
    /** A canonical place id; wins over `city` when both are given. */
    cityId?: number | null;
    limit?: number;
    /** Skip this many rows. Present so a "show more" shelf can append instead
     *  of re-fetching from the top — see `listPublishedProductsPage`, which
     *  pairs it with a total so the caller knows when to stop. */
    offset?: number;
    excludeProductId?: string;
    /**
     * Order by distance from this point rather than by recency (#2). The buyer
     * has already said where they are by choosing a city; asking for GPS to do
     * what a dropdown did would be a permission prompt that costs a conversion.
     */
    near?: { lat: number; lng: number };
  } = {},
): Promise<PublicProductSummary[]> {
  const conditions = [PUBLISHED, ...scopeConditions(opts)];

  const city = normalizeCityFilter(opts.city);
  if (opts.cityId) conditions.push(placeScopeSql(sql`${stores.cityId}`, opts.cityId));
  else if (city) {
    conditions.push(
      cityFilterSql(city, { cityId: sql`${stores.cityId}`, city: sql`${stores.city}` }),
    );
  }

  const needle = opts.q?.trim().toLowerCase();
  if (needle) {
    // `instr()`, not `LIKE '%q%'`. D1 rejects LIKE patterns longer than ~60
    // characters outright ("LIKE or GLOB pattern too complex") and this text is
    // typed by shoppers, so a long paste used to be a 500. instr has no pattern
    // to be too complex, and treats % and _ literally — nothing to escape.
    // Site-wide *search* is the FTS5 engine's job (src/modules/search); this is
    // only the narrow "filter this listing" box on a category page.
    conditions.push(
      or(
        sql`instr(lower(${products.name}), ${needle}) > 0`,
        sql`instr(lower(${products.description}), ${needle}) > 0`,
      ),
    );
  }

  const promoted = opts.promotion
    ? activePromotion(products.id, stores.id, opts.promotion)
    : sql<number>`0`;
  // A live TOP slot (docs/jiji-feature-gap-analysis.md #36). Computed on every
  // shelf, not only the promoted ones: the card renders the badge, so the flag
  // has to be available wherever a card renders. The subquery is bounded by the
  // primary key of `top_slots` and the row's own product id.
  const topSlot = sql<number>`(SELECT count(*) FROM ${topSlots} ts
    WHERE ts.product_id = ${products.id}
      AND ts.expires_at > datetime('now'))`;
  const build = (db: Database) =>
    db
      .select({
        ...SUMMARY_COLUMNS,
        description: products.description,
        promoted,
        firstImage: productImages.r2Key,
        firstImageOrder: productImages.sortOrder,
        publishedAt: products.publishedAt,
        topSlot,
      })
      .from(products)
      .innerJoin(stores, eq(products.storeId, stores.id))
      .leftJoin(categories, eq(products.categoryId, categories.id))
      // A store's coordinates live on its canonical city. Always joined: it is
      // a left join on a primary key, and branching the chain on it made the
      // prepared-statement cache hold two shapes for one query.
      .leftJoin(cities, eq(stores.cityId, cities.id))
      .leftJoin(
        productImages,
        and(eq(productImages.productId, products.id), eq(productImages.sortOrder, 0)),
      )
      .where(and(...conditions))
      .orderBy(
        ...(opts.near ? [asc(distanceSql(cities.latitude, cities.longitude, opts.near))] : []),
        ...(opts.promotion ? [desc(promoted)] : []),
        desc(products.publishedAt),
        desc(products.createdAt),
        asc(products.id),
      )
      .limit(sql.placeholder("limit"))
      .offset(sql.placeholder("offset"))
      .prepare();
  // A place or a typed filter puts its own values in the text, so those are built fresh.
  const reusable = !opts.cityId && !city && !needle;
  const query = reusable
    ? prepared(db, `products:${scopeKey(opts)}:${opts.promotion ?? ""}`, build)
    : build(db);
  const rows = await query.all({
    ...scopeValues(opts),
    limit: opts.limit ?? 24,
    offset: opts.offset ?? 0,
  });

  return rows.map((r) => ({
    id: r.id,
    promoted: Boolean(r.promoted),
    /** True while the listing holds a live TOP slot in its category. */
    topSlot: Number(r.topSlot) > 0,
    slug: r.slug,
    name: catalogueDisplayName({ ...r, imageKey: r.firstImage }),
    priceMinor: r.priceMinor,
    currency: r.currency,
    priceType: r.priceType,
    pricePeriod: r.pricePeriod,
    stockStatus: r.stockStatus,
    stockQuantity: r.stockQuantity ?? null,
    compareAtPriceMinor: r.compareAtPriceMinor ?? null,
    condition: r.condition ?? null,
    publishedAt: r.publishedAt ?? null,
    moq: r.moq ?? null,
    wholesalePriceMinor: r.wholesalePriceMinor ?? null,
    listingType: toListingKind(r.listingType),
    storeSlug: r.storeSlug,
    storeTitle: r.storeTitle,
    storeCity: r.storeCity,
    storeState: r.storeState,
    storeCountry: r.storeCountry,
    image: r.firstImage ?? null,
  }));
}

/**
 * The listings one browser has enquired about, newest first.
 *
 * This is the buyer's own trail, rebuilt from the signed enquiry cookie: the
 * review form needs to know which products this browser may review, and "the
 * thing I messaged about last week" is otherwise un-findable. Same published-rows
 * rule as the rest of the storefront, so a listing that was hidden or whose store
 * was suspended drops out rather than offering a review of an invisible page.
 */
export async function listPublishedProductsByIds(
  db: Database,
  ids: string[],
): Promise<PublicProductSummary[]> {
  const unique = [...new Set(ids.filter(Boolean))].slice(0, 25);
  if (unique.length === 0) return [];
  const rows = await db
    .select({
      ...SUMMARY_COLUMNS,
      description: products.description,
      firstImage: productImages.r2Key,
      firstImageOrder: productImages.sortOrder,
      publishedAt: products.publishedAt,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .leftJoin(categories, eq(products.categoryId, categories.id))
    .leftJoin(
      productImages,
      and(eq(productImages.productId, products.id), eq(productImages.sortOrder, 0)),
    )
    .where(and(PUBLISHED, inArray(products.id, unique)))
    .orderBy(desc(products.publishedAt), desc(products.createdAt), asc(products.id));

  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: catalogueDisplayName({ ...r, imageKey: r.firstImage }),
    priceMinor: r.priceMinor,
    currency: r.currency,
    priceType: r.priceType,
    pricePeriod: r.pricePeriod,
    stockStatus: r.stockStatus,
    stockQuantity: r.stockQuantity ?? null,
    compareAtPriceMinor: r.compareAtPriceMinor ?? null,
    condition: r.condition ?? null,
    publishedAt: r.publishedAt ?? null,
    moq: r.moq ?? null,
    wholesalePriceMinor: r.wholesalePriceMinor ?? null,
    listingType: toListingKind(r.listingType),
    storeSlug: r.storeSlug,
    storeTitle: r.storeTitle,
    storeCity: r.storeCity,
    storeState: r.storeState,
    storeCountry: r.storeCountry,
    image: r.firstImage ?? null,
    // This query selects by id for a known list (saved searches, the enquiry
    // basket), so it does not join `top_slots` and the badge is not rendered
    // there. `false` rather than a subquery per row that nothing consumes.
    topSlot: false,
  }));
}

/**
 * Live item count for one store.
 *
 * The seller card shows it because "how much is behind this link?" is the first
 * question a shopper asks of an unfamiliar shop, and a number is a better answer
 * than an adjective. Same published-rows rule as every other query here, so the
 * count can never exceed what the store page actually lists.
 */
/**
 * One page of the public shelf, plus how many there are in total.
 *
 * The homepage used to ask for 24 and stop, with no page parameter and no way
 * forward: with 39 live listings, 15 were unreachable from `/`. A grid that
 * silently truncates is a bug that looks like a small shop.
 *
 * Counting and fetching run together because the count is what tells the caller
 * whether to render a "show more" control at all — without it the button either
 * appears when there is nothing behind it, or never appears.
 */
export async function listPublishedProductsPage(
  db: Database,
  opts: Parameters<typeof listPublishedProducts>[1] & { page?: number; pageSize?: number },
): Promise<{ items: PublicProductSummary[]; total: number; page: number; pageCount: number }> {
  const pageSize = opts.pageSize ?? 24;
  // `Math.max(1, NaN)` is NaN, not 1 — a hand-edited `?page=abc` reaches here as
  // NaN and would silently ask the database for OFFSET NaN.
  const requested = Math.floor(opts.page ?? 1);
  const page = Number.isFinite(requested) && requested > 0 ? requested : 1;
  const { page: _page, pageSize: _size, ...filters } = opts;

  const [items, total] = await Promise.all([
    listPublishedProducts(db, { ...filters, limit: pageSize, offset: (page - 1) * pageSize }),
    countPublishedProducts(db, filters),
  ]);

  return { items, total, page, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

/** How many listings match the same filters `listPublishedProducts` takes. */
export async function countPublishedProducts(
  db: Database,
  opts: Parameters<typeof listPublishedProducts>[1] = {},
): Promise<number> {
  const conditions = [PUBLISHED, ...scopeConditions(opts)];

  const city = normalizeCityFilter(opts.city);
  if (opts.cityId) conditions.push(placeScopeSql(sql`${stores.cityId}`, opts.cityId));
  else if (city) {
    conditions.push(
      cityFilterSql(city, { cityId: sql`${stores.cityId}`, city: sql`${stores.city}` }),
    );
  }

  const needle = opts.q?.trim().toLowerCase();
  if (needle) {
    conditions.push(
      or(
        sql`instr(lower(${products.name}), ${needle}) > 0`,
        sql`instr(lower(${products.description}), ${needle}) > 0`,
      ),
    );
  }

  const build = (db: Database) =>
    db
      .select({ total: count(products.id) })
      .from(products)
      .innerJoin(stores, eq(products.storeId, stores.id))
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .where(and(...conditions))
      .prepare();
  const reusable = !opts.cityId && !city && !needle;
  const query = reusable ? prepared(db, `count:${scopeKey(opts)}`, build) : build(db);
  const rows = await query.all(scopeValues(opts));

  return rows[0]?.total ?? 0;
}

export async function countStoreProducts(db: Database, storeId: string): Promise<number> {
  return countPublishedProducts(db, { storeId });
}

export type CategoryWithCount = {
  id: string;
  slug: string;
  name: string;
  kind: ListingKind;
  groupSlug: string;
  groupName: string;
  productCount: number;
};

export async function listCategoriesWithCounts(db: Database): Promise<CategoryWithCount[]> {
  const rows = await prepared(db, "categories-with-counts", (db) =>
    db
      .select({
        id: categories.id,
        slug: categories.slug,
        name: categories.name,
        kind: categories.kind,
        groupSlug: categories.groupSlug,
        groupName: categories.groupName,
        sortOrder: categories.sortOrder,
        /** Reachable products only — the same predicate the shelf itself uses, so
         *  a chip that says 16 opens a shelf holding 16. A plain `count()` here
         *  used to include drafts, archived items and suspended stores, which is
         *  a number no shopper could ever verify. */
        productCount: sql<number>`coalesce(sum(case when ${PUBLISHED} then 1 else 0 end), 0)`,
      })
      .from(categories)
      .leftJoin(products, eq(products.categoryId, categories.id))
      .leftJoin(stores, eq(products.storeId, stores.id))
      .groupBy(categories.id)
      .orderBy(asc(categories.sortOrder), asc(categories.name))
      .prepare(),
  ).all();

  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    kind: toListingKind(r.kind),
    groupSlug: r.groupSlug,
    groupName: r.groupName,
    productCount: r.productCount,
  }));
}

const storeCity = alias(cities, "store_city");
const metroCity = alias(cities, "metro_city");

/**
 * Cities that have at least one published store (homepage / category filter).
 * Counted at the metro level — a store in Lekki counts for Lagos — so the
 * filter offers "Lagos (12)" rather than Lagos, Lekki, Ikeja and Yaba as four
 * rival options. Legacy free-text cities appear under their own text.
 */
export async function listCities(db: Database): Promise<Array<{ city: string; count: number }>> {
  const canonical = sql<string>`COALESCE(${metroCity.name}, ${storeCity.name}, ${stores.city})`;
  const rows = await db
    .select({ city: canonical, count: count(stores.id) })
    .from(stores)
    .leftJoin(storeCity, eq(storeCity.id, stores.cityId))
    .leftJoin(metroCity, eq(metroCity.id, storeCity.metroId))
    .where(and(eq(stores.status, "published"), isNotNull(stores.city)))
    .groupBy(sql`lower(trim(${canonical}))`)
    .orderBy(desc(count(stores.id)), asc(canonical))
    .limit(40);

  return rows.flatMap((r) => (r.city ? [{ city: r.city, count: r.count }] : []));
}

export async function bumpProductView(db: Database, productId: string): Promise<void> {
  await db
    .update(products)
    .set({ viewCount: sql`${products.viewCount} + 1` })
    .where(eq(products.id, productId));
}

export async function bumpStoreView(db: Database, storeId: string): Promise<void> {
  await db
    .update(stores)
    .set({ viewCount: sql`${stores.viewCount} + 1` })
    .where(eq(stores.id, storeId));
}

export type MarketplaceStats = {
  publishedProducts: number;
  publishedStores: number;
  waClicks: number;
};

/**
 * Public totals for the homepage hero.
 *
 * These are real counters, not marketing copy: a shopper reading "312 items" on a
 * marketplace with nine items learns to distrust every other number on the page.
 * One round trip with three scalar subselects, so the most-visited page does not
 * pay for it three times.
 */
export async function getMarketplaceStats(db: Database): Promise<MarketplaceStats> {
  const rows = await db.all<{
    publishedProducts: number;
    publishedStores: number;
    waClicks: number;
  }>(sql`SELECT
      (SELECT COUNT(*) FROM products p
         JOIN stores s ON s.id = p.store_id
        WHERE p.status = 'published' AND s.status = 'published') AS publishedProducts,
      (SELECT COUNT(*) FROM stores WHERE status = 'published') AS publishedStores,
      (SELECT COUNT(*) FROM enquiries) AS waClicks`);
  const row = rows[0];

  return {
    publishedProducts: row?.publishedProducts ?? 0,
    publishedStores: row?.publishedStores ?? 0,
    waClicks: row?.waClicks ?? 0,
  };
}

/**
 * One thing the merchant should do next, derived from rows already fetched.
 *
 * The overview's job is not to display numbers, it is to end with the merchant
 * knowing their next move (onboarding-cro: one goal per session). Each item
 * carries the label of the action it leads to, so the UI never has to invent a
 * verb for a state the database did not report.
 */
export type VendorNextMove = {
  id: string;
  slug: string;
  name: string;
  /** sold_out → restock or hide · draft → finish and publish ·
   *  unseen → the listing has traffic and no chats yet */
  kind: "sold_out" | "draft" | "unseen";
  detail: string;
  action: string;
};

export type VendorTotals = {
  productCount: number;
  publishedCount: number;
  viewCount: number;
  waClicks: number;
  nextMoves: VendorNextMove[];
  recentEnquiries: Array<{
    id: string;
    productName: string | null;
    productSlug: string | null;
    referrerHost: string | null;
    createdAt: Date;
  }>;
};

/** Merchant dashboard overview: real counters + the latest WhatsApp clicks. */
export async function getVendorTotals(db: Database, userId: string): Promise<VendorTotals> {
  const productRows = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      status: products.status,
      stockStatus: products.stockStatus,
      viewCount: products.viewCount,
      waClicks: products.waClicks,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(merchants.ownerUserId, userId));

  const enquiryRows = await db
    .select({
      id: enquiries.id,
      productName: products.name,
      productSlug: products.slug,
      referrerHost: enquiries.referrerHost,
      createdAt: enquiries.createdAt,
    })
    .from(enquiries)
    .innerJoin(stores, eq(enquiries.storeId, stores.id))
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .leftJoin(products, eq(enquiries.productId, products.id))
    .where(eq(merchants.ownerUserId, userId))
    .orderBy(desc(enquiries.createdAt))
    .limit(8);

  // The queue, most consequential first: a sold-out published item is losing
  // chats right now, a draft is invisible, and a listing with views but no
  // clicks has a price or a photo worth a second look. Capped at three —
  // a to-do list longer than that is a backlog, and backlogs get closed.
  const soldOut = productRows.filter(
    (p) => p.status === "published" && p.stockStatus === "out_of_stock",
  );
  const drafts = productRows.filter((p) => p.status === "draft");
  const unseen = productRows
    .filter((p) => p.status === "published" && p.viewCount >= 20 && p.waClicks === 0)
    .sort((a, b) => b.viewCount - a.viewCount);

  const nextMoves: VendorNextMove[] = [
    ...soldOut.map<VendorNextMove>((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      kind: "sold_out",
      detail: "Marked sold out — buyers can still ask about a restock.",
      action: "Restock or hide",
    })),
    ...drafts.map<VendorNextMove>((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      kind: "draft",
      detail: "Draft — nobody can see this yet.",
      action: "Finish & publish",
    })),
    ...unseen.map<VendorNextMove>((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      kind: "unseen",
      detail: `${p.viewCount} views and no chats started yet.`,
      action: "Improve the listing",
    })),
  ].slice(0, 3);

  return {
    productCount: productRows.length,
    publishedCount: productRows.filter((p) => p.status === "published").length,
    viewCount: productRows.reduce((sum, p) => sum + p.viewCount, 0),
    waClicks: productRows.reduce((sum, p) => sum + p.waClicks, 0),
    nextMoves,
    recentEnquiries: enquiryRows,
  };
}
