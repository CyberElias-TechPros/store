-- A reused request ID may replay the original write, but may not silently
-- acknowledge edited content after an ambiguous save. Keep the receipt hash.
ALTER TABLE products ADD COLUMN creation_fingerprint TEXT;
