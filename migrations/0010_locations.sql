-- Canonical places: countries → states → cities, with the spellings people type.
--
-- Until now a store's city was whatever the vendor wrote in a text box, so
-- Port Harcourt existed five times ("Port Harcourt", "Port-Harcourt",
-- "Portharcourt", "PH", "port harcourt ") and each spelling was its own city
-- page, its own filter value and its own slot in the ordering. These tables
-- make a place a *thing with an id*; the text columns on stores stay as the
-- canonical display names and are rewritten from the id on every save.
--
-- Rows come from database/seed/004-locations.sql (generated from an open
-- dataset — see scripts/locations/build.mjs); cities for countries other than
-- Nigeria load per country from database/seed/locations/<CC>.sql.
--
-- ── countries ───────────────────────────────────────────────────────────────
-- ISO 3166-1 alpha-2 is the key because that is what `stores.country` and
-- `merchants.country` already hold. `sort_order` puts the home market and its
-- trading partners at the top of pickers; everything else sorts by name.
--
-- ── states ──────────────────────────────────────────────────────────────────
-- First-level divisions (Lagos, Rivers, Greater Accra, California) and, where
-- the dataset has them, the second level beneath (English counties under
-- England). `parent_id` links the levels; pickers show `parent_id IS NULL`.
--
-- ── cities ──────────────────────────────────────────────────────────────────
-- `key`      the match key — the name lower-cased with everything but letters
--            and digits removed ("portharcourt"). What vendor input is compared
--            against. Not unique: Obi exists in Benue and Nasarawa.
-- `slug`     the URL (/city/<slug>) — unique. Nigeria owns the bare slugs; other
--            countries end in their code ("lagos-pt"). Same-name places in two
--            states carry the state ("obi-benue").
-- `top_state_id`  the level-1 state, so "cities in Lagos state" is one lookup
--            even where the dataset nests a second level in between.
-- `metro_id` the city this place is part of: Lekki → Lagos, Obio/Akpor → Port
--            Harcourt, Garki → Abuja. A store keeps its own area, and the metro
--            page and the metro filter include it.
-- `type`     city | town | municipality (LGA) | locality | adm1/adm2 | capital |
--            area (our additions). Informational; ranks ties in search.
--
-- ── city_aliases ────────────────────────────────────────────────────────────
-- One row per spelling that is not a place name itself: "ph" → Port Harcourt,
-- "oshogbo" → Osogbo, "wuse2" → Wuse. Keyed per country.
--
-- ── stores ──────────────────────────────────────────────────────────────────
-- `city_id` / `state_id` — the canonical place. NULL when the vendor's place is
-- not in the dataset yet (the text is kept; admins see those in the places
-- report and promote them with an alias or a new row).

CREATE TABLE IF NOT EXISTS countries (
  code TEXT PRIMARY KEY,
  iso3 TEXT,
  numeric_code TEXT,
  name TEXT NOT NULL,
  native TEXT,
  capital TEXT,
  currency TEXT,
  currency_name TEXT,
  currency_symbol TEXT,
  phone_code TEXT,
  emoji TEXT,
  region TEXT,
  subregion TEXT,
  latitude REAL,
  longitude REAL,
  sort_order INTEGER NOT NULL DEFAULT 100
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS states (
  id INTEGER PRIMARY KEY,
  country_code TEXT NOT NULL REFERENCES countries(code),
  code TEXT,
  name TEXT NOT NULL,
  type TEXT,
  level INTEGER,
  parent_id INTEGER,
  latitude REAL,
  longitude REAL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS states_country_idx ON states(country_code, parent_id, name);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS cities (
  id INTEGER PRIMARY KEY,
  country_code TEXT NOT NULL REFERENCES countries(code),
  state_id INTEGER NOT NULL REFERENCES states(id),
  top_state_id INTEGER NOT NULL REFERENCES states(id),
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  key TEXT NOT NULL,
  type TEXT,
  population INTEGER,
  latitude REAL,
  longitude REAL,
  metro_id INTEGER REFERENCES cities(id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS cities_slug_idx ON cities(slug);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS cities_country_key_idx ON cities(country_code, key);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS cities_state_idx ON cities(top_state_id, name);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS cities_metro_idx ON cities(metro_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS city_aliases (
  country_code TEXT NOT NULL REFERENCES countries(code),
  key TEXT NOT NULL,
  alias TEXT NOT NULL,
  city_id INTEGER NOT NULL REFERENCES cities(id),
  PRIMARY KEY (country_code, key)
);
--> statement-breakpoint
ALTER TABLE stores ADD COLUMN city_id INTEGER REFERENCES cities(id);
--> statement-breakpoint
ALTER TABLE stores ADD COLUMN state_id INTEGER REFERENCES states(id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stores_city_id_idx ON stores(city_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stores_state_id_idx ON stores(state_id);
