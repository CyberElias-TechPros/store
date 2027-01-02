-- Capture the buyer's contact details on an enquiry.
--
-- Before this, an enquiry row recorded that a lead happened — which listing,
-- which store, which channel, when — but never who the lead was. The buyer's
-- identity existed only inside the vendor's WhatsApp chat. If that chat was
-- lost, the vendor was too busy to answer, or the buyer tapped through and never
-- actually sent the message, the lead was unrecoverable: the vendor's inbox said
-- "someone opened a chat" with nobody to reply to.
--
-- All three columns are nullable and the WhatsApp handoff does not depend on
-- them. A buyer who taps through without leaving a number gets the same instant
-- redirect as before, so asking for contact is an offer rather than a gate and
-- cannot cost a conversion.
--
-- No index: enquiries are read by store, and `enquiries_store_idx` already
-- covers that.
ALTER TABLE `enquiries` ADD COLUMN `buyer_name` text;
--> statement-breakpoint
ALTER TABLE `enquiries` ADD COLUMN `buyer_phone` text;
--> statement-breakpoint
ALTER TABLE `enquiries` ADD COLUMN `buyer_note` text;
