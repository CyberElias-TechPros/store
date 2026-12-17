import {
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
  index,
  primaryKey,
} from "drizzle-orm/sqlite-core";

/**
 * v1 MVP schema (docs/implementation-plan.md §6).
 * All ids are UUIDv7 text; timestamps are UTC epoch milliseconds.
 */

const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());

const updatedAt = () =>
  integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull().unique(),
    role: text("role", { enum: ["vendor", "admin"] })
      .notNull()
      .default("vendor"),
    status: text("status", { enum: ["active", "suspended"] })
      .notNull()
      .default("active"),
    /** Gamification balance (points). Earned via check-ins, rewarded ads and
     *  referrals; spent on boosts. See `monetization/points.ts`. */
    pointsBalance: integer("points_balance").notNull().default(0),
    /** The user's own shareable referral code (generated on demand). */
    referralCode: text("referral_code").unique(),
    /** Set when the user signed up through someone else's code. */
    referredBy: text("referred_by"),
    /**
     * Channel preferences for the notification spine. Both default on: a missed
     * lead is the expensive failure, and every email carries its own opt-out.
     * In-app notifications are never suppressed — the bell is the record.
     */
    notifyEmail: integer("notify_email", { mode: "boolean" }).notNull().default(true),
    notifyPush: integer("notify_push", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("users_email_idx").on(t.email),
    uniqueIndex("idx_users_referral_code").on(t.referralCode),
  ],
);

export const userSessions = sqliteTable(
  "user_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    userAgentHash: text("user_agent_hash"),
    createdAt: createdAt(),
  },
  (t) => [index("user_sessions_user_idx").on(t.userId)],
);

export const magicLinks = sqliteTable("magic_links", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  consumedAt: integer("consumed_at", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
});

export const merchants = sqliteTable(
  "merchants",
  {
    id: text("id").primaryKey(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => users.id),
    businessName: text("business_name").notNull(),
    country: text("country").notNull().default("NG"),
    status: text("status", { enum: ["pending", "active", "suspended"] })
      .notNull()
      .default("pending"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("merchants_owner_idx").on(t.ownerUserId)],
);

/**
 * Canonical places (migration 0010, seeded by database/seed/004-locations.sql
 * from an open dataset — see scripts/locations/build.mjs). A store points at a
 * `cities` row; the text columns it also carries are the canonical names,
 * rewritten from the row on every save, so "PH", "Port-Harcourt" and
 * "port harcourt " cannot become three city pages again.
 */
export const countries = sqliteTable("countries", {
  /** ISO 3166-1 alpha-2 — the key `stores.country` already uses. */
  code: text("code").primaryKey(),
  iso3: text("iso3"),
  numericCode: text("numeric_code"),
  name: text("name").notNull(),
  native: text("native"),
  capital: text("capital"),
  currency: text("currency"),
  currencyName: text("currency_name"),
  currencySymbol: text("currency_symbol"),
  phoneCode: text("phone_code"),
  emoji: text("emoji"),
  region: text("region"),
  subregion: text("subregion"),
  latitude: real("latitude"),
  longitude: real("longitude"),
  /** Home market and its trading partners first in pickers; 100 = alphabetical. */
  sortOrder: integer("sort_order").notNull().default(100),
});

export const states = sqliteTable(
  "states",
  {
    /** The dataset's stable id. */
    id: integer("id").primaryKey(),
    countryCode: text("country_code")
      .notNull()
      .references(() => countries.code),
    /** ISO 3166-2 suffix ("LA" for Lagos) where one exists. */
    code: text("code"),
    name: text("name").notNull(),
    /** state | province | region | county | capital territory … */
    type: text("type"),
    level: integer("level"),
    /** Second-level divisions point at their first-level parent; pickers show the roots. */
    parentId: integer("parent_id"),
    latitude: real("latitude"),
    longitude: real("longitude"),
  },
  (t) => [index("states_country_idx").on(t.countryCode, t.parentId, t.name)],
);

export const cities = sqliteTable(
  "cities",
  {
    /** Dataset id, or ≥ 9,000,000 for areas we added ourselves. */
    id: integer("id").primaryKey(),
    countryCode: text("country_code")
      .notNull()
      .references(() => countries.code),
    stateId: integer("state_id")
      .notNull()
      .references(() => states.id),
    /** The first-level state, even where the dataset nests a second level between. */
    topStateId: integer("top_state_id")
      .notNull()
      .references(() => states.id),
    name: text("name").notNull(),
    /** URL (/city/<slug>) — unique across every country. */
    slug: text("slug").notNull(),
    /** `locationKey(name)` — what vendor input is matched against. */
    key: text("key").notNull(),
    /** city | town | municipality (LGA) | locality | adm1 | adm2 | capital | area */
    type: text("type"),
    population: integer("population"),
    latitude: real("latitude"),
    longitude: real("longitude"),
    /** The city this place is part of (Lekki → Lagos). Null for a city itself. */
    metroId: integer("metro_id"),
  },
  (t) => [
    uniqueIndex("cities_slug_idx").on(t.slug),
    index("cities_country_key_idx").on(t.countryCode, t.key),
    index("cities_state_idx").on(t.topStateId, t.name),
    index("cities_metro_idx").on(t.metroId),
  ],
);

/** Spellings that are not a place name themselves: "ph" → Port Harcourt. */
export const cityAliases = sqliteTable(
  "city_aliases",
  {
    countryCode: text("country_code")
      .notNull()
      .references(() => countries.code),
    key: text("key").notNull(),
    alias: text("alias").notNull(),
    cityId: integer("city_id")
      .notNull()
      .references(() => cities.id),
  },
  (t) => [primaryKey({ columns: [t.countryCode, t.key] })],
);

export const stores = sqliteTable(
  "stores",
  {
    id: text("id").primaryKey(),
    merchantId: text("merchant_id")
      .notNull()
      .references(() => merchants.id),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    description: text("description"),
    address: text("address"),
    /** Canonical display names — derived from `cityId` / `stateId` on save.
     *  Free text only for a place the dataset does not have yet (cityId NULL). */
    city: text("city"),
    state: text("state"),
    country: text("country").notNull().default("NG"),
    cityId: integer("city_id").references(() => cities.id),
    stateId: integer("state_id").references(() => states.id),
    postalCode: text("postal_code"),
    whatsappE164: text("whatsapp_e164").notNull(),
    /**
     * Optional second messaging channel. KingsChat user ids are opaque and
     * unrelated to a phone number, so the vendor pastes theirs and we do not
     * try to derive it. NULL means "WhatsApp only", which stays the default
     * for every existing store and every new one that does not fill it in.
     */
    kingschatUserId: text("kingschat_user_id"),
    logoKey: text("logo_key"),
    currency: text("currency").notNull().default("NGN"),
    status: text("status", { enum: ["draft", "published", "suspended"] })
      .notNull()
      .default("draft"),
    waClicks: integer("wa_clicks").notNull().default(0),
    viewCount: integer("view_count").notNull().default(0),
    /**
     * When the merchant ticked the merchant-rules checkbox at store creation.
     * Clickwrap: without a recorded assent the rules are a notice, not an
     * agreement. Stores created before the field existed were backfilled by
     * migration 0004 with their creation time (pre-launch: no store had seen
     * rules it never assented to).
     */
    rulesAcceptedAt: integer("rules_accepted_at", { mode: "timestamp_ms" }).notNull(),
    /** How this store delivers, in the merchant's own words. Shown above the
     *  chat CTA so a buyer learns the terms before the conversation, not
     *  inside it. Optional: an empty field simply renders nothing. */
    deliveryTerms: text("delivery_terms"),
    /** How this store expects to be paid — the sentence the advance-payment
     *  warning tells buyers to compare the chat against. */
    paymentTerms: text("payment_terms"),
    /**
     * Where this store delivers: "nationwide", "local", "pickup", or null when
     * the vendor has not said. A fixed vocabulary, not prose, so the storefront
     * can show it as a badge and search can filter on it.
     */
    deliversTo: text("delivers_to", { enum: ["nationwide", "local", "pickup"] }),
    /** Flat delivery fee in minor units, or null for "ask in the chat". */
    deliveryFeeMinor: integer("delivery_fee_minor"),
    /** Typical delivery time in days, or null when the vendor has not said. */
    deliveryEtaDays: integer("delivery_eta_days"),
    /** The places covered, in the vendor's own words, when not nationwide. */
    deliveryAreas: text("delivery_areas"),
    /**
     * Returns, as the vendor declared them (`0022_return_policy.sql`):
     * NULL = never asked, 0 = no returns, N = accepted within N days. The
     * three cases are distinct — a shop nobody has asked must not read as
     * "no returns" in a search result.
     */
    returnDays: integer("return_days"),
    /** Paid plan tier (`0004_monetization_gamification.sql`). Defaults to the
     *  free "Starter" tier; see `monetization/plans.ts` for what each allows. */
    plan: text("plan", { enum: ["free", "pro", "business"] })
      .notNull()
      .default("free"),
    /** ISO-8601 UTC. A plan with a past expiry behaves as `free`. */
    planExpiresAt: text("plan_expires_at"),
    /** Whether the store shows the verified badge (set on paid plans). */
    verified: integer("verified", { mode: "boolean" }).notNull().default(false),
    /**
     * The Trust Passport queue: `none` → `pending` → `verified` | `rejected`.
     * `verified` above stays the boolean every surface reads; it is written in
     * step with this column so there is one truth with two shapes.
     */
    verificationStatus: text("verification_status", {
      enum: ["none", "pending", "verified", "rejected"],
    })
      .notNull()
      .default("none"),
    verifiedAt: integer("verified_at", { mode: "timestamp_ms" }),
    /** `manual` for a human review, otherwise the provider's name. */
    verificationMethod: text("verification_method"),
    /** Provider reference or the reviewing admin's note — never a document. */
    verificationRef: text("verification_ref"),
    /** CAC registration number as the vendor typed it, and when it was checked. */
    cacNumber: text("cac_number"),
    cacCheckedAt: integer("cac_checked_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("stores_merchant_idx").on(t.merchantId),
    index("stores_city_id_idx").on(t.cityId),
    index("stores_state_id_idx").on(t.stateId),
  ],
);

/**
 * Merchant appeals against enforcement (hide / suspend).
 *
 * Enforcement already wrote the audit log and named the support email as the
 * appeal path; this is that path given a shape inside the product, so an appeal
 * is a row a human can queue, decide and leave a trail on — instead of an
 * email thread nobody can count. An appeal only exists against something that
 * was actually enforced, and overturning it republishes the target through the
 * same statement batch that writes the audit row.
 */
export const appeals = sqliteTable(
  "appeals",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    targetType: text("target_type", { enum: ["product", "store"] }).notNull(),
    targetId: text("target_id").notNull(),
    message: text("message").notNull(),
    status: text("status", { enum: ["open", "upheld", "overturned"] })
      .notNull()
      .default("open"),
    decidedByUserId: text("decided_by_user_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("appeals_store_idx").on(t.storeId), index("appeals_status_idx").on(t.status)],
);

export const categories = sqliteTable(
  "categories",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    /** What a listing in this category *is* — see `~/modules/listings/kinds`. */
    kind: text("kind", { enum: ["goods", "vehicle", "property", "service", "job"] })
      .notNull()
      .default("goods"),
    /** The section it sits under in pickers and on the home page. */
    groupSlug: text("group_slug").notNull().default("shop"),
    groupName: text("group_name").notNull().default("Shop"),
    createdAt: createdAt(),
  },
  (t) => [
    index("categories_slug_idx").on(t.slug),
    index("categories_group_idx").on(t.groupSlug, t.sortOrder),
  ],
);

export const products = sqliteTable(
  "products",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    priceMinor: integer("price_minor").notNull(),
    currency: text("currency").notNull().default("NGN"),
    categoryId: text("category_id").references(() => categories.id),
    stockStatus: text("stock_status", { enum: ["in_stock", "out_of_stock"] })
      .notNull()
      .default("in_stock"),
    /**
     * How many the vendor has left. NULL means "the vendor is not counting" —
     * which is different from zero, and must stay different: zero means sold
     * out, and a listing that has never been counted must not claim that.
     *
     * `stock_status` is kept as the vendor-facing toggle ("In stock" /
     * "Out of stock") that every surface already reads, and stays the source
     * of truth for *availability*. This column adds the number the buyer sees
     * ("Only 3 left") and the number low-stock alerts fire from. The two are
     * written together by `applyStock`: a quantity of 0 forces
     * `out_of_stock`, and marking a counted listing in-stock with no quantity
     * is refused rather than silently published as available.
     */
    stockQuantity: integer("stock_quantity"),
    /**
     * The pre-discount price, when the vendor is running a sale. NULL is the
     * ordinary case. A value here is only shown when it is strictly greater
     * than `price_minor` — otherwise it is ignored, so a stale column can
     * never render "-20%" against itself.
     */
    compareAtPriceMinor: integer("compare_at_price_minor"),
    status: text("status", { enum: ["draft", "published", "hidden"] })
      .notNull()
      .default("draft"),
    /** Derived from the category's `kind` on every write; never chosen directly. */
    listingType: text("listing_type", {
      enum: ["goods", "vehicle", "property", "service", "job"],
    })
      .notNull()
      .default("goods"),
    /** fixed | from | negotiable — only a negotiable listing may have priceMinor 0. */
    priceType: text("price_type", { enum: ["fixed", "from", "negotiable"] })
      .notNull()
      .default("fixed"),
    /** NULL for a one-off price; a salary is per month, rent per year, hire per day. */
    pricePeriod: text("price_period", { enum: ["hour", "day", "week", "month", "year"] }),
    /** The kind's own details as a small JSON object (see `sanitizeAttributes`). */
    attributesJson: text("attributes_json"),
    /**
     * Wholesale offer (Bizz Supply, first slice). `moq` is the minimum order
     * quantity and `wholesalePriceMinor` the per-unit price at that quantity.
     * Both must be present for the listing to render as a trade offer; either
     * one alone is ignored rather than half-advertised.
     */
    moq: integer("moq"),
    wholesalePriceMinor: integer("wholesale_price_minor"),
    viewCount: integer("view_count").notNull().default(0),
    waClicks: integer("wa_clicks").notNull().default(0),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("products_store_slug_uq").on(t.storeId, t.slug),
    index("products_status_published_idx").on(t.status, t.publishedAt),
    index("products_store_idx").on(t.storeId),
    index("products_category_idx").on(t.categoryId),
  ],
);

export const productImages = sqliteTable(
  "product_images",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    r2Key: text("r2_key").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    width: integer("width"),
    height: integer("height"),
    bytes: integer("bytes"),
    createdAt: createdAt(),
  },
  (t) => [index("product_images_product_idx").on(t.productId)],
);

/**
 * A variation of a product: one purchasable combination of its option axes.
 *
 * See `migrations/0007_variants_and_reviews.sql` for why this is a row under a
 * product rather than forty near-duplicate products. `options` is ordered —
 * `[{name:"Size",value:"XL"},{name:"Colour",value:"Indigo"}]` — because the
 * order is what the shopper reads back.
 */
export type VariantOption = { name: string; value: string };

export const productVariants = sqliteTable(
  "product_variants",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** Vendor's own handle for the combination; unique within the product. */
    sku: text("sku"),
    /** JSON array of `VariantOption`. Parsed by `modules/products/variants.ts`. */
    optionsJson: text("options_json").notNull().default("[]"),
    /** Null means "the parent product's price" — the common colour-only case. */
    priceMinor: integer("price_minor"),
    stockStatus: text("stock_status", { enum: ["in_stock", "out_of_stock"] })
      .notNull()
      .default("in_stock"),
    imageId: text("image_id").references(() => productImages.id, { onDelete: "set null" }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("product_variants_product_idx").on(t.productId, t.sortOrder),
    uniqueIndex("product_variants_product_sku_uq").on(t.productId, t.sku),
  ],
);

export const enquiries = sqliteTable(
  "enquiries",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    productId: text("product_id").references(() => products.id, { onDelete: "set null" }),
    storeId: text("store_id").references(() => stores.id, { onDelete: "set null" }),
    referrerHost: text("referrer_host"),
    source: text("source"),
    /**
     * Which channel this enquiry's tracked link opened: "whatsapp" (the
     * original) or the deep-link channel it belongs to. Lets the vendor inbox
     * and analytics say *how* a lead arrived without re-deriving it from the
     * token. NULL = the legacy, WhatsApp-only rows.
     */
    channel: text("channel", { enum: ["whatsapp", "email", "telegram", "phone"] }),
    /**
     * What the vendor says happened. The platform never sees the chat, so this
     * is the only honest source of conversion data — and the reason the vendor
     * comes back to the dashboard after every conversation.
     *
     * `null` means "not recorded", which is different from `no_reply` and must
     * stay different: an unrecorded enquiry is a nudge, not a failure.
     */
    outcome: text("outcome", {
      enum: ["replied", "negotiating", "won", "lost", "no_reply"],
    }),
    outcomeNote: text("outcome_note"),
    /** The agreed amount, when the vendor records a win. Minor units. */
    outcomeAmountMinor: integer("outcome_amount_minor"),
    outcomeAt: integer("outcome_at", { mode: "timestamp_ms" }),
    /** First moment the vendor marked this answered — the response-time input. */
    respondedAt: integer("responded_at", { mode: "timestamp_ms" }),
    /** The customer record this enquiry was filed under, when the vendor made one. */
    customerId: text("customer_id"),
    createdAt: createdAt(),
  },
  (t) => [
    index("enquiries_product_idx").on(t.productId),
    index("enquiries_store_idx").on(t.storeId),
    index("enquiries_outcome_idx").on(t.outcome),
  ],
);

/**
 * A buyer's review of a product.
 *
 * `status` starts `pending`: nothing a stranger writes reaches a storefront
 * until someone approves it. `enquiryId` is the optional proof that this person
 * really opened the chat for this item — the strongest evidence the platform can
 * have without holding the money, which it deliberately does not.
 */
export const productReviews = sqliteTable(
  "product_reviews",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    enquiryId: text("enquiry_id").references(() => enquiries.id, { onDelete: "set null" }),
    authorName: text("author_name").notNull(),
    rating: integer("rating").notNull(),
    title: text("title"),
    body: text("body"),
    status: text("status", { enum: ["pending", "published", "rejected", "hidden"] })
      .notNull()
      .default("pending"),
    moderatedByUserId: text("moderated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    moderationNote: text("moderation_note"),
    /**
     * The vendor's public answer, and when they wrote it.
     *
     * One reply per review, stored on the row: a negative review with a calm
     * answer reads as service, and the same review with no answer reads as a
     * warning. Editable and clearable — a vendor may need to correct themselves.
     */
    vendorReply: text("vendor_reply"),
    vendorRepliedAt: integer("vendor_replied_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("product_reviews_product_idx").on(t.productId, t.status),
    index("product_reviews_store_idx").on(t.storeId, t.status),
    index("product_reviews_status_idx").on(t.status, t.createdAt),
  ],
);

/**
 * Denormalised rating per product, recomputed on every moderation decision.
 *
 * `rating_sum` rather than only an average, because rounding an average and then
 * averaging again is how a "4.5" becomes a "4.4". The storefront divides when it
 * renders; nothing mutates this except `recomputeRatingSummary`.
 *
 * A product with no row here has no published reviews — callers render no stars
 * rather than five empty ones.
 */
export const productRatingSummary = sqliteTable("product_rating_summary", {
  productId: text("product_id")
    .primaryKey()
    .references(() => products.id, { onDelete: "cascade" }),
  ratingCount: integer("rating_count").notNull().default(0),
  ratingSum: integer("rating_sum").notNull().default(0),
  /** Reviews a vendor hid after publication — shown on the storefront. */
  hiddenCount: integer("hidden_count").notNull().default(0),
  updatedAt: updatedAt(),
});

/**
 * A store's rating, rolled up from its published product reviews.
 *
 * Recomputed read-through, never incremented: see `productRatingSummary`. The
 * denominator is every published review across the store's products, so a vendor
 * cannot lift an average by adding listings.
 */
export const storeRatingSummary = sqliteTable("store_rating_summary", {
  storeId: text("store_id")
    .primaryKey()
    .references(() => stores.id, { onDelete: "cascade" }),
  ratingCount: integer("rating_count").notNull().default(0),
  ratingSum: integer("rating_sum").notNull().default(0),
  hiddenCount: integer("hidden_count").notNull().default(0),
  updatedAt: updatedAt(),
});

export const reports = sqliteTable(
  "reports",
  {
    id: text("id").primaryKey(),
    targetType: text("target_type", { enum: ["product", "store"] }).notNull(),
    targetId: text("target_id").notNull(),
    reason: text("reason").notNull(),
    /** Free text from the reporter. Optional — most reports are one tap. */
    note: text("note"),
    /**
     * `resolved` = action was taken; `dismissed` = the report was invalid. The
     * distinction matters for the report rate per vendor: dismissing a flood of
     * junk reports against one seller is evidence about the reporter, not them.
     */
    status: text("status", { enum: ["open", "resolved", "dismissed"] })
      .notNull()
      .default("open"),
    createdAt: createdAt(),
    resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("reports_status_idx").on(t.status)],
);

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id").references(() => users.id),
    action: text("action").notNull(),
    target: text("target"),
    metaJson: text("meta_json"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_logs_actor_idx").on(t.actorUserId)],
);

/**
 * First-party analytics (M4).
 *
 * The counters on products/stores are cumulative, so they can answer "how
 * popular is this?" but never "how did this week go?". A daily Cron snapshots
 * the movement into per-day rows; `statsCursors` records what has already been
 * attributed, which is what makes the job safe to re-run.
 */
export const dailyStats = sqliteTable(
  "daily_stats",
  {
    /** UTC calendar day, `YYYY-MM-DD`. */
    day: text("day").notNull(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    views: integer("views").notNull().default(0),
    waClicks: integer("wa_clicks").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.productId] }),
    index("daily_stats_store_day_idx").on(t.storeId, t.day),
  ],
);

/**
 * One anonymous search, kept for 30 days so the operator can answer "what are
 * buyers looking for that the catalogue does not have?".
 *
 * Deliberately has no user, session, IP or filter column: a row is a term, a day
 * and a result count. That is enough to rank gaps and not enough to identify
 * anyone, which is what makes the report publishable internally without a
 * privacy review every time it is opened.
 */
export const searchQueries = sqliteTable(
  "search_queries",
  {
    id: text("id").primaryKey(),
    term: text("term").notNull(),
    /** UTC day bucket, `YYYY-MM-DD` — every query is a range over this. */
    day: text("day").notNull(),
    resultCount: integer("result_count").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    index("search_queries_day_idx").on(t.day),
    index("search_queries_term_idx").on(t.term, t.day),
  ],
);

export const statsCursors = sqliteTable("stats_cursors", {
  productId: text("product_id")
    .primaryKey()
    .references(() => products.id, { onDelete: "cascade" }),
  viewsSeen: integer("views_seen").notNull().default(0),
  waClicksSeen: integer("wa_clicks_seen").notNull().default(0),
  updatedAt: updatedAt(),
});

/**
 * A time-boxed paid promotion on a product (featured / city-pin). Written by
 * `monetization/points.boostProduct` and read by the search ranker, so a
 * boosted product floats to the top of Home & Search while it is active.
 * Timestamps are ISO-8601 UTC strings, matching the monetization module.
 */
export const productBoosts = sqliteTable(
  "product_boosts",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    storeId: text("store_id").notNull(),
    kind: text("kind", { enum: ["featured", "city_pin"] })
      .notNull()
      .default("featured"),
    pointsSpent: integer("points_spent").notNull(),
    startsAt: text("starts_at").notNull(),
    expiresAt: text("expires_at").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("idx_product_boosts_active").on(t.productId, t.expiresAt)],
);

/**
 * Append-only ledger of every points movement (positive = earned, negative =
 * spent). The `users.points_balance` column is the running total; this table is
 * the auditable history.
 */
export const pointsLedger = sqliteTable(
  "points_ledger",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    delta: integer("delta").notNull(),
    reason: text("reason").notNull(),
    refId: text("ref_id"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("idx_points_ledger_user").on(t.userId)],
);

/**
 * A Paystack-backed purchase (a plan upgrade or a point pack). Created as
 * `pending`, settled to `succeeded` on verified payment. `metaJson` carries the
 * pack size / plan tier so settlement knows what to grant.
 */
export const paymentTransactions = sqliteTable(
  "payment_transactions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    storeId: text("store_id"),
    reference: text("reference").notNull().unique(),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull().default("NGN"),
    kind: text("kind").notNull(),
    metaJson: text("meta_json").notNull().default("{}"),
    status: text("status", { enum: ["pending", "succeeded", "failed"] })
      .notNull()
      .default("pending"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("idx_payment_tx_user").on(t.userId)],
);

/**
 * Firebase Cloud Messaging registration tokens.
 *
 * One row per (token, user). A device token is unique per *install*, not per
 * person: signing out and back in on the same phone reuses it, and a vendor
 * with a phone and a tablet has two. Hence the composite uniqueness below
 * rather than a token primary key — two users must never be able to shadow
 * each other's device, and one user must not accumulate duplicates of the
 * same device every time the app starts.
 *
 * Deliberately no `last_seen` timestamp on every launch: that would turn app
 * starts into writes. `created_at` is enough until a sender needs activity.
 */
export const fcmTokens = sqliteTable(
  "fcm_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The registration token from FirebaseMessaging.getInstance().token. */
    token: text("token").notNull(),
    /**
     * FCM tokens are long (150–200 chars) and opaque; the column is capped at
     * 512 so a hostile body cannot be used to fill the table with essays.
     */
    createdAt: createdAt(),
  },
  (t) => [
    /*
     * A registration token identifies one install and Firebase guarantees it is
     * globally unique, so this is the natural key — and the conflict target the
     * register route upserts on. It is what lets a token be *re-homed* when a
     * phone signs out of one shop and into another; scoping uniqueness to
     * (user_id, token) instead would let the old owner keep the device.
     */
    uniqueIndex("idx_fcm_tokens_token").on(t.token),
    // The sender looks tokens up by user when an enquiry arrives.
    index("idx_fcm_tokens_user").on(t.userId),
  ],
);

export type FcmToken = typeof fcmTokens.$inferSelect;

/**
 * KingsChat outbound messages, one row per attempt.
 *
 * KingsChat's developer platform authenticates with OAuth2 and can be called
 * with the `send_chat_message` scope, but it is a *user* token: the access
 * token belongs to whoever signed in, expires, and has to be refreshed. That
 * makes it unsuitable for a fire-and-forget call inside a request handler —
 * a vendor opening a product must never wait on (or fail because of) a third
 * party's OAuth dance.
 *
 * So a notification is written here first and delivered by a drain pass. The
 * row is the retry state: `status` moves pending → sending → sent/failed, and
 * `attempts` bounds the retries so a permanent failure (a user id that does
 * not exist) stops being retried instead of collecting forever.
 *
 * Nothing about a buyer's identity lives here — `enquiry_id` points at the
 * same anonymous token row the WhatsApp link uses, and `body` is the message
 * the vendor would have received.
 */
export const kingschatOutbox = sqliteTable(
  "kingschat_outbox",
  {
    id: text("id").primaryKey(),
    /**
     * Which channel this row belongs to. The table is named after KingsChat
     * because it was built for that channel first; the column generalises it
     * so any server-sent channel reuses the same drain, retry bounds and
     * status machine. "kingschat" is the only value written today.
     */
    channel: text("channel", { enum: ["kingschat"] })
      .notNull()
      .default("kingschat"),
    /** KingsChat user id the vendor supplied for their store. */
    toUserId: text("to_user_id").notNull(),
    storeId: text("store_id").references(() => stores.id, { onDelete: "cascade" }),
    /** The enquiry that caused this, when there is one. */
    enquiryId: text("enquiry_id").references(() => enquiries.id, { onDelete: "set null" }),
    /** What was asked of KingsChat. Plain text, never HTML. */
    body: text("body").notNull(),
    status: text("status", { enum: ["pending", "sending", "sent", "failed"] })
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    /** Set once delivered, so a drain can prove it and a UI can show it. */
    sentAt: integer("sent_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    /* The drain query: oldest pending first, and never the ones that have
       already run out of attempts. */
    index("idx_kingschat_outbox_pending").on(t.status, t.createdAt),
    index("idx_kingschat_outbox_store").on(t.storeId),
  ],
);

/**
 * A store's extra contact channels, one row per channel kind.
 *
 * WhatsApp stays on `stores.whatsapp_e164` — it is the spine (NOT NULL, the
 * mobile serializer, the theme, the tracked link all read it), and moving it
 * into this table would touch every one of those. This table holds the
 * channels that are *optional by nature*: a vendor fills in the ones they
 * actually use, and `active` lets them switch a channel off without deleting
 * the value. A store that fills in none has no rows, which reads as
 * "WhatsApp only" — the same default every existing store already has.
 *
 * `kind` is an open enum, not a closed one, on purpose: adding Telegram was
 * the first entry, and the next channel is a new enum member plus a builder,
 * not a new migration. `value` is the verified identifier the vendor typed
 * (an email, a @handle, a URL, a phone), stored exactly as validated —
 * never defaulted and never invented.
 */
export const storeChannels = sqliteTable(
  "store_channels",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    /** The channel. WhatsApp is not a row here — it is the spine. */
    kind: text("kind", {
      enum: ["email", "telegram", "phone", "instagram", "facebook", "website"],
    })
      .notNull()
      .unique(),
    /** The vendor-declared identifier, exactly as they typed it. */
    value: text("value").notNull(),
    /** Display name for the storefront (e.g. the website's brand). */
    label: text("label"),
    /** Vendor can switch a channel off without deleting the value. */
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("store_channels_store_kind_uq").on(t.storeId, t.kind)],
);

export type StoreChannelRow = typeof storeChannels.$inferSelect;

/**
 * A thing one person should know about — the persistent half of "notify me".
 *
 * One row per event per user. `dedupeKey` is what makes delivery idempotent:
 * a retried webhook or a double-submitted form can never produce two rows for
 * the same event, because the partial unique index refuses the second one.
 *
 * `emailedAt` records a *sent* email, not a delivered one. Push is best-effort
 * and in-app is the durable record — the bell is the source of truth, and a
 * missed email loses nothing because the item is still there when they look.
 */
export const notifications = sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Stable vocabulary so a UI can group without parsing prose. */
    kind: text("kind", {
      enum: [
        "enquiry",
        "outcome_due",
        "review",
        "report",
        "boost_ending",
        "restock",
        "request_match",
        "booking",
        "verification",
        "receipt",
        "system",
      ],
    }).notNull(),
    title: text("title").notNull(),
    body: text("body"),
    /** In-app link, always relative so it works on any origin. */
    href: text("href"),
    dedupeKey: text("dedupe_key"),
    emailedAt: integer("emailed_at", { mode: "timestamp_ms" }),
    readAt: integer("read_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("notifications_user_created_idx").on(t.userId, t.createdAt),
    index("notifications_unread_idx").on(t.userId, t.readAt),
  ],
);

/**
 * A person the vendor has talked to, derived from enquiries rather than typed
 * into a form.
 *
 * Deliberately store-scoped: two vendors may both know "Ada 0803…" and they are
 * not the same customer relationship. `phoneE164` is optional because a vendor
 * may only know a name, and `tags` is a comma-separated list of the vendor's own
 * labels ("VIP", "owes", "Lagos") — the same taxonomy WhatsApp already taught
 * them, not a new one.
 */
export const customers = sqliteTable(
  "customers",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    name: text("name"),
    phoneE164: text("phone_e164"),
    tags: text("tags"),
    note: text("note"),
    enquiriesCount: integer("enquiries_count").notNull().default(0),
    wonCount: integer("won_count").notNull().default(0),
    lastEnquiryAt: integer("last_enquiry_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("customers_store_idx").on(t.storeId)],
);

/**
 * A receipt the vendor issued for a sale that happened in their chat.
 *
 * `items_json` is a small array of `{ name, quantity, unitMinor }`. The totals
 * are stored rather than derived so a later price edit cannot rewrite history.
 * `publicToken` is the unguessable link the buyer gets — it is the only way to
 * read a receipt, and it never exposes the store's customer list.
 */
export const receipts = sqliteTable(
  "receipts",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    /** Human-readable serial, unique per store: `BZ-2026-0001`. */
    number: text("number").notNull(),
    publicToken: text("public_token").notNull(),
    buyerName: text("buyer_name"),
    buyerPhone: text("buyer_phone"),
    itemsJson: text("items_json").notNull(),
    subtotalMinor: integer("subtotal_minor").notNull(),
    deliveryMinor: integer("delivery_minor").notNull().default(0),
    totalMinor: integer("total_minor").notNull(),
    currency: text("currency").notNull().default("NGN"),
    note: text("note"),
    status: text("status", { enum: ["issued", "void"] })
      .notNull()
      .default("issued"),
    issuedAt: integer("issued_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("receipts_public_token_uq").on(t.publicToken),
    uniqueIndex("receipts_store_number_uq").on(t.storeId, t.number),
    index("receipts_store_issued_idx").on(t.storeId, t.issuedAt),
  ],
);

/**
 * A buyer's public "I'm looking for…" post — the demand side of the catalogue.
 *
 * No account is required: `contactEmail` is the minimum needed to deliver an
 * answer, and `publicToken` is the link the requester uses to read responses.
 * Neither the email nor the token is ever listed publicly.
 */
export const requests = sqliteTable(
  "requests",
  {
    id: text("id").primaryKey(),
    publicToken: text("public_token").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    kind: text("kind", {
      enum: ["goods", "vehicle", "property", "service", "job"],
    })
      .notNull()
      .default("goods"),
    categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
    cityId: integer("city_id").references(() => cities.id, { onDelete: "set null" }),
    budgetMinor: integer("budget_minor"),
    currency: text("currency").notNull().default("NGN"),
    buyerName: text("buyer_name"),
    contactEmail: text("contact_email").notNull(),
    status: text("status", { enum: ["open", "closed", "expired"] })
      .notNull()
      .default("open"),
    responsesCount: integer("responses_count").notNull().default(0),
    createdAt: createdAt(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    uniqueIndex("requests_public_token_uq").on(t.publicToken),
    index("requests_status_created_idx").on(t.status, t.createdAt),
    index("requests_city_idx").on(t.cityId),
  ],
);

/** One vendor's answer to a request. One per store per request, by unique index. */
export const requestResponses = sqliteTable(
  "request_responses",
  {
    id: text("id").primaryKey(),
    requestId: text("request_id")
      .notNull()
      .references(() => requests.id, { onDelete: "cascade" }),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    message: text("message").notNull(),
    priceMinor: integer("price_minor"),
    status: text("status", { enum: ["sent", "accepted", "declined"] })
      .notNull()
      .default("sent"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("request_responses_unique").on(t.requestId, t.storeId),
    index("request_responses_request_idx").on(t.requestId),
  ],
);

/**
 * A buyer asking for a time slot — the service seller's equivalent of an
 * enquiry. A request, not an appointment: the vendor accepts or declines, and
 * no money moves through the platform.
 */
export const bookings = sqliteTable(
  "bookings",
  {
    id: text("id").primaryKey(),
    publicToken: text("public_token").notNull(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    productId: text("product_id").references(() => products.id, { onDelete: "set null" }),
    buyerName: text("buyer_name").notNull(),
    buyerPhone: text("buyer_phone").notNull(),
    /** Optional, and the only channel a confirmation can leave on. No SMS. */
    buyerEmail: text("buyer_email"),
    startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
    note: text("note"),
    status: text("status", {
      enum: ["requested", "confirmed", "declined", "cancelled", "completed"],
    })
      .notNull()
      .default("requested"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("bookings_public_token_uq").on(t.publicToken),
    index("bookings_store_starts_idx").on(t.storeId, t.startsAt),
  ],
);

/**
 * A listing someone wants to hear about again — saved, and optionally watched
 * for a restock. The watch is the "notify me" feature: a persistent in-app
 * notification plus an email when the listing comes back, never an SMS.
 *
 * One row per (person, listing). `notifiedAt` makes the alert fire once per
 * restock: the product write that restocks a listing clears it for the next
 * cycle rather than leaving the row permanently spent.
 */
export const savedItems = sqliteTable(
  "saved_items",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    notifyOnRestock: integer("notify_on_restock", { mode: "boolean" }).notNull().default(true),
    notifiedAt: integer("notified_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("saved_items_user_product_uq").on(t.userId, t.productId),
    index("saved_items_product_pending_idx").on(t.productId, t.notifiedAt),
  ],
);

export type KingschatOutboxRow = typeof kingschatOutbox.$inferSelect;

export type User = typeof users.$inferSelect;
export type Merchant = typeof merchants.$inferSelect;
export type Store = typeof stores.$inferSelect;
export type City = typeof cities.$inferSelect;
export type State = typeof states.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Appeal = typeof appeals.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type DailyStat = typeof dailyStats.$inferSelect;
export type StatsCursor = typeof statsCursors.$inferSelect;
export type ProductBoost = typeof productBoosts.$inferSelect;
export type PointsLedger = typeof pointsLedger.$inferSelect;
export type PaymentTransaction = typeof paymentTransactions.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Receipt = typeof receipts.$inferSelect;
export type RequestRow = typeof requests.$inferSelect;
export type RequestResponse = typeof requestResponses.$inferSelect;
export type SavedItem = typeof savedItems.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
