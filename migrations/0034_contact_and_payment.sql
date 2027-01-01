-- A vendor's own phone number, and how they take payment.
--
-- Both are statements about the vendor rather than platform behaviour, which is
-- why they are nullable/defaulted and why nothing renders when they are unset:
-- a store that has not said is not a store that has said no.
ALTER TABLE `stores` ADD COLUMN `phone_e164` text;
ALTER TABLE `stores` ADD COLUMN `payment_methods` text DEFAULT 'unknown' NOT NULL;

-- The buyer's own "hide this store" list (#22). JSON on the user row rather
-- than a table: the list is small, it is only ever read whole, and a join per
-- listing would cost the hottest query in the product.
ALTER TABLE `users` ADD COLUMN `hidden_store_ids_json` text;
