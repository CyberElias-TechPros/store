-- Optional client request ID. The same Android/browser draft can be safely
-- retried when a network timeout hid an otherwise successful response.
ALTER TABLE products ADD COLUMN creation_key TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX products_store_creation_key_uq ON products(store_id, creation_key);
