-- Global Location and Address Fields for Stores
ALTER TABLE stores ADD COLUMN address TEXT;
ALTER TABLE stores ADD COLUMN state TEXT;
ALTER TABLE stores ADD COLUMN postal_code TEXT;

CREATE INDEX IF NOT EXISTS stores_country_state_idx ON stores(country, state);
