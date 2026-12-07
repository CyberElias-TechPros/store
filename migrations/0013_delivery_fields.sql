-- Structured delivery, next to the free text that already exists.
--
-- `stores.delivery_terms` lets a vendor say "we deliver nationwide, 1-3 days"
-- in their own words, which is readable and unqueryable. A buyer's actual
-- questions are two: does it come here, and what does it cost. Those want
-- columns, so they can be shown as a badge, searched, and answered without
-- opening a chat.
--
-- All nullable and all unbackfilled: a store that has only ever written prose
-- keeps exactly the prose it has, and nothing invents a delivery promise on a
-- vendor's behalf.

ALTER TABLE stores ADD COLUMN delivers_to TEXT;
ALTER TABLE stores ADD COLUMN delivery_fee_minor INTEGER;
ALTER TABLE stores ADD COLUMN delivery_eta_days INTEGER;

-- Free text for the places covered, when the vendor is not nationwide. Kept
-- as text rather than a join table: a shop that delivers to "Lagos, Ogun and
-- Abuja" is describing itself, not building a logistics matrix, and a
-- normalized table here would be three edits per shop for one sentence.
ALTER TABLE stores ADD COLUMN delivery_areas TEXT;
