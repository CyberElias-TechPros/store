-- Opening hours and a map link (docs/jiji-feature-gap-analysis.md §2.2 #14).
--
-- A vendor with a physical shop — a tailor, a spare-parts dealer, a food
-- vendor — is asked two questions before almost any other: "are you open now?"
-- and "where exactly are you?". Bizz had an address as free text and nothing
-- else, so both questions went into the WhatsApp chat and cost a round trip.
--
-- Jiji's offline-verified store pages carry exactly these two fields, added by
-- an agent who visited. Bizz cannot visit, so the vendor declares them — which
-- is the same rule that governs every other term on this platform: publish
-- only what the seller declared, and publish nothing when they have not.
--
-- `trading_hours` is prose, not a structured schedule, on purpose. A Nigerian
-- shop's hours are routinely "Mon–Sat 9–7, closed when I travel" or "open till
-- the generator finishes", and a seven-day grid would force a vendor into a
-- fiction. The buyer reads a sentence; the vendor writes one.
--
-- The column is deliberately NOT called `opening_hours`: a retired migration
-- (0020_store_opening_hours.sql) used that name for a structured schedule that
-- was abandoned before it was promoted. A database that ran it already has an
-- `opening_hours` column, so an `ADD COLUMN` with that name would fail there —
-- and the retired migration is gone from this repo, which makes the collision
-- invisible until production. Do not rename it back.
--
-- `map_url` is a link the vendor pastes from Google Maps (or any map app),
-- rather than coordinates we geocode from the address. Geocoding a free-text
-- address in a market is unreliable, and a wrong pin is worse than no pin.
--
-- Purely additive: two nullable columns. No drop, rename or delete.
ALTER TABLE `stores` ADD COLUMN `trading_hours` text;

--> statement-breakpoint

ALTER TABLE `stores` ADD COLUMN `map_url` text;
