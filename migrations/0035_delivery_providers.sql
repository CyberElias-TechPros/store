-- A delivery provider directory (#31).
--
-- The spec asked for Jiji Delivery — partner drop-off points with the fee paid
-- up front. That is fenced: it would make Bizz a logistics company, holding a
-- vendor's money for a third party's service and answerable for a parcel it
-- never touched.
--
-- This is the unbuilt middle ground: a list of real providers per metro with
-- their published rates, contacted directly by the vendor or buyer. It sells no
-- service, takes no fee and holds no money.
CREATE TABLE `delivery_providers` (
  `id` text PRIMARY KEY NOT NULL,
  `name` text NOT NULL,
  `city_id` integer REFERENCES `cities`(`id`),
  `city` text,
  `contact` text NOT NULL,
  `contact_kind` text DEFAULT 'phone' NOT NULL,
  `base_fee_minor` integer,
  `eta_days` integer,
  `coverage_note` text,
  `active` integer DEFAULT true NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `delivery_providers_city_idx` ON `delivery_providers` (`city_id`);
--> statement-breakpoint
CREATE INDEX `delivery_providers_active_idx` ON `delivery_providers` (`active`);
