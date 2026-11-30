-- M4: full-text search index over products.
--
-- Hand-written and deliberately absent from migrations/meta/: drizzle-kit does
-- not model FTS5 virtual tables or triggers, so it cannot generate or diff
-- them. `wrangler d1 migrations apply` tracks this file by name in its own
-- d1_migrations table, which is all that is needed. If a future
-- `drizzle-kit generate` emits another 0002_*, rename it to keep the numeric
-- ordering intact -- nothing here depends on drizzle's journal.
--
-- Only product-owned text is indexed. Store name, city and category are
-- structured filters applied as SQL joins on the outer query: indexing them
-- here would make them impossible to filter on exactly, and would go stale the
-- moment a store renamed itself or moved city.
CREATE VIRTUAL TABLE IF NOT EXISTS products_fts USING fts5(
  name,
  description,
  content='products',
  content_rowid='rowid',
  tokenize = 'porter unicode61 remove_diacritics 2'
);

--> statement-breakpoint

-- External-content FTS5 stays in sync through triggers (SQLite docs pattern).
-- The 'delete' command form is required: without it, updates and deletes leave
-- orphan postings behind and search starts returning rows that no longer exist.
CREATE TRIGGER IF NOT EXISTS products_fts_ai AFTER INSERT ON products BEGIN
  INSERT INTO products_fts(rowid, name, description)
  VALUES (new.rowid, new.name, new.description);
END;

--> statement-breakpoint

CREATE TRIGGER IF NOT EXISTS products_fts_ad AFTER DELETE ON products BEGIN
  INSERT INTO products_fts(products_fts, rowid, name, description)
  VALUES ('delete', old.rowid, old.name, old.description);
END;

--> statement-breakpoint

CREATE TRIGGER IF NOT EXISTS products_fts_au AFTER UPDATE OF name, description ON products BEGIN
  INSERT INTO products_fts(products_fts, rowid, name, description)
  VALUES ('delete', old.rowid, old.name, old.description);
  INSERT INTO products_fts(rowid, name, description)
  VALUES (new.rowid, new.name, new.description);
END;

--> statement-breakpoint

-- Backfill products created before this index existed.
INSERT INTO products_fts(products_fts) VALUES ('rebuild');
