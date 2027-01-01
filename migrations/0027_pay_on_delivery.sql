-- Pay on delivery as a declared flag (docs/jiji-feature-gap-analysis.md §2.5 #32).
--
-- "Pay on delivery" is the single most reassuring phrase in Nigerian online
-- trade, and it is the question a buyer asks before almost anything else. Bizz
-- had it only as free text inside `stores.payment_terms` — a sentence the
-- vendor wrote, which the storefront renders but nothing can filter on.
--
-- A free-text promise cannot be filtered, cannot be shown as a badge next to a
-- price, and cannot be prefilled into the chat message that asks the question.
-- This promotes it to a boolean the vendor declares, so all three become
-- possible.
--
-- The rule is the same one that governs `shippingDetails` and
-- `hasMerchantReturnPolicy` (AGENTS.md §4): the platform publishes **only what
-- the seller declared**. A shop that has not answered is `NULL`, which is
-- distinct from "no" — a vendor who never filled the field in must not be
-- published as refusing payment on delivery, any more than a ₦0 rate may be
-- invented for a shop that never set one.
--
-- Purely additive: one nullable column. No drop, rename or delete.
ALTER TABLE `stores` ADD COLUMN `pay_on_delivery` integer;

--> statement-breakpoint

-- The search filter is an equality on this column combined with the published
-- status, so the index leads with status to keep the scan narrow.
CREATE INDEX IF NOT EXISTS `stores_pay_on_delivery_idx` ON `stores` (`status`, `pay_on_delivery`);
