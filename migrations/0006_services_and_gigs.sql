-- Add listing_type to support goods, digital/artisan services, and jobs/gigs
ALTER TABLE products ADD COLUMN listing_type TEXT NOT NULL DEFAULT 'goods';
CREATE INDEX IF NOT EXISTS products_listing_type_idx ON products(listing_type);
