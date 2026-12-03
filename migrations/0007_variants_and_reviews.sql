-- Product variations and buyer reviews.
--
-- Two features that share a shape: both are rows *about* a product that the
-- storefront has to read in bulk on a page it already renders, so both are
-- indexed by product and read with the product in one round trip.
--
-- ── Variations ──────────────────────────────────────────────────────────────
-- A vendor selling "Ankara fabric" has one page and forty (colour, length)
-- combinations, each with its own price and stock. Modelling that as forty
-- products would give forty near-duplicate pages for Google to choose between
-- (the thin-content problem the sitemap code already worries about) and forty
-- links for the vendor to keep in sync.
--
-- So a variation is a row under one product: the option axes it varies on
-- (`Size: XL`, `Colour: Indigo`) plus its own price and stock. A product with no
-- variation rows is the simple product it always was — every existing row and
-- every existing query keeps working untouched, which is why this is additive
-- rather than a redesign.
--
-- The axes are stored denormalised in `options_json` (an ordered array of
-- `{name, value}`) rather than in a separate options table. The question the UI
-- asks is always "what does *this* variation differ by", never "list every
-- distinct colour in the catalogue", and a join to answer the first question is
-- a cost with no payoff. The order is preserved because "Size then Colour" and
-- "Colour then Size" read differently to a shopper.

CREATE TABLE IF NOT EXISTS product_variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  -- Stable, human-readable handle for deep links (?variant=indigo-xl) and for
  -- the vendor's own reference. Unique per product, not globally.
  sku TEXT,
  options_json TEXT NOT NULL DEFAULT '[]',
  -- Null price means "same as the parent product" — the common case for a
  -- variation that only changes colour, and it keeps the vendor from retyping
  -- a price forty times.
  price_minor INTEGER,
  stock_status TEXT NOT NULL DEFAULT 'in_stock',
  -- Which product_images row shows when this variation is selected. Null falls
  -- back to the product's first image.
  image_id TEXT REFERENCES product_images(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS product_variants_product_idx
  ON product_variants(product_id, sort_order);
CREATE UNIQUE INDEX IF NOT EXISTS product_variants_product_sku_uq
  ON product_variants(product_id, sku) WHERE sku IS NOT NULL;

-- ── Reviews ─────────────────────────────────────────────────────────────────
-- Only a buyer who actually opened the WhatsApp chat for this product can
-- review it. That is not a strong proof of purchase — the hand-off is where
-- this platform's visibility ends, by design — but it is the strongest claim
-- available without a checkout, and it is honest about what it is: an enquiry
-- is recorded with a per-buyer token, so `enquiry_id` ties the review to an
-- interaction that really happened rather than to an email anyone could type.
--
-- `status` starts `pending`: nothing a stranger writes appears on a storefront
-- until a moderator or the vendor approves it. The alternative — publish then
-- remove — is how a marketplace ends up with a defamation complaint and a
-- screenshot.

CREATE TABLE IF NOT EXISTS product_reviews (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  -- Null when the reviewer has an account; set when they do not. At least one
  -- is always present, enforced below.
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  enquiry_id TEXT REFERENCES enquiries(id) ON DELETE SET NULL,
  -- Shown as the reviewer's name. Vendors read these; so do other buyers.
  author_name TEXT NOT NULL,
  -- 1–5 whole stars. No half stars: the UI has no way to render one, and a
  -- rating average that disagrees with the stars a buyer can click is a bug.
  rating INTEGER NOT NULL,
  title TEXT,
  body TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  -- Set when a moderator overrides the vendor's decision; `reason` is required
  -- by the API for that path so an enforcement action is never anonymous.
  moderated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  moderation_note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (rating BETWEEN 1 AND 5),
  CHECK (status IN ('pending', 'published', 'rejected', 'hidden')),
  CHECK (user_id IS NOT NULL OR enquiry_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS product_reviews_product_idx
  ON product_reviews(product_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS product_reviews_store_idx
  ON product_reviews(store_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS product_reviews_status_idx
  ON product_reviews(status, created_at DESC);
-- One review per buyer per product. `coalesce` because SQLite treats NULLs as
-- distinct in a unique index, which would let an anonymous reviewer post
-- unlimited reviews of the same item.
CREATE UNIQUE INDEX IF NOT EXISTS product_reviews_one_per_buyer_uq
  ON product_reviews(product_id, coalesce(user_id, enquiry_id));

-- Reviews are written by people who have not agreed to anything yet, so the
-- product's rating is recomputed from published rows only — a pending review
-- must never move the number a crawler reads in structured data.
CREATE TABLE IF NOT EXISTS product_rating_summary (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  rating_count INTEGER NOT NULL DEFAULT 0,
  rating_sum INTEGER NOT NULL DEFAULT 0,
  -- How many reviews the vendor has hidden after they were published.
  --
  -- This column exists so the number can be *shown*: "4.7 from 3 reviews, 2
  -- hidden by the seller". A vendor needs the ability to hide a review (the
  -- buyer was abusive, the refund went through, the item was never theirs), but
  -- an ability to hide with no trace is an ability to hide every one-star review
  -- and show a clean five. Publishing the count keeps the ability and removes
  -- the temptation — the same reason moderation actions are audited.
  hidden_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- ── Daily check-in race guard ────────────────────────────────────────────────
-- `claimDailyCheckin` awards its points with a single `INSERT ... WHERE NOT
-- EXISTS`, so the database — not a prior SELECT — decides who wins a race. That
-- statement needs an index that can answer "has this user already claimed
-- today" without scanning the whole ledger, and the partial predicate keeps it
-- to the daily_checkin rows rather than every point ever awarded.
--
-- This is the durable half of the fix; the code half landed alongside it. Three
-- simultaneous claims used to pay 30 points for one check-in.
CREATE UNIQUE INDEX IF NOT EXISTS points_ledger_daily_checkin_uq
  ON points_ledger(user_id, ref_id)
  WHERE reason = 'daily_checkin';
