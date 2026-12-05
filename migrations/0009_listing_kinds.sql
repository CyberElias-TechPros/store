-- Listing kinds: one marketplace table, five kinds of listing.
--
-- The vendors who signed up were not only shops. Mechanics, letting agents,
-- people selling a used Corolla, tailors, developers for hire and businesses
-- looking for a sales assistant all arrived at a form that said "Product name",
-- "Price" and "In stock". Every one of those listings still ends in the same
-- WhatsApp chat, so `products` stays the one table — but a listing now knows
-- what kind of thing it is, and the kind comes from its category.
--
-- ── categories ──────────────────────────────────────────────────────────────
-- `kind`       goods | vehicle | property | service | job — what a listing in
--              this category *is*. Drives the form, the card, the page copy, the
--              chat message and the structured data.
-- `group_slug` / `group_name`  the section the category sits under in pickers
--              and on the home page (Shop, Vehicles, Property, Artisans &
--              Services, Digital Skills, Jobs & Gigs). A group is not a kind:
--              "Vehicle parts" sits under Vehicles but is goods; "Car hire" is
--              a service.
--
-- ── products ────────────────────────────────────────────────────────────────
-- `price_type`     fixed | from | negotiable. "From ₦5,000" is how a service is
--                  quoted; "Negotiable" is how most jobs and used cars are. Only
--                  a negotiable listing may carry price_minor = 0.
-- `price_period`   NULL | hour | day | week | month | year — a salary per month,
--                  rent per year, a hire per day.
-- `attributes_json` the kind's own details (year/mileage/transmission for a
--                  vehicle, bedrooms/purpose for a property, employment type
--                  for a job) as a small JSON object. Kept as JSON for the same
--                  reason as `options_json` on variations: a handful of
--                  per-kind fields that are only ever read with the row.
--
-- The launch categories already in production are re-homed here so a database
-- that is migrated but not re-seeded is still correct, and products in the
-- service/job categories pick up the right listing_type. Run
-- `npm run db:seed:local` / `scripts/turso.mjs seed-categories` afterwards for
-- the full taxonomy (the seed is an upsert and safe to re-run).

ALTER TABLE categories ADD COLUMN kind TEXT NOT NULL DEFAULT 'goods';
--> statement-breakpoint
ALTER TABLE categories ADD COLUMN group_slug TEXT NOT NULL DEFAULT 'shop';
--> statement-breakpoint
ALTER TABLE categories ADD COLUMN group_name TEXT NOT NULL DEFAULT 'Shop';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS categories_group_idx ON categories(group_slug, sort_order);
--> statement-breakpoint
ALTER TABLE products ADD COLUMN price_type TEXT NOT NULL DEFAULT 'fixed';
--> statement-breakpoint
ALTER TABLE products ADD COLUMN price_period TEXT;
--> statement-breakpoint
ALTER TABLE products ADD COLUMN attributes_json TEXT;
--> statement-breakpoint
UPDATE categories SET kind = 'service', group_slug = 'digital', group_name = 'Digital Skills'
  WHERE slug IN ('digital-services', 'creative-media');
--> statement-breakpoint
UPDATE categories SET kind = 'service', group_slug = 'services', group_name = 'Artisans & Services'
  WHERE slug = 'artisan-services';
--> statement-breakpoint
UPDATE categories SET kind = 'job', group_slug = 'jobs', group_name = 'Jobs & Gigs'
  WHERE slug = 'professional-gigs';
--> statement-breakpoint
UPDATE products
  SET listing_type = (SELECT kind FROM categories WHERE categories.id = products.category_id)
  WHERE category_id IN (SELECT id FROM categories WHERE kind <> 'goods');
