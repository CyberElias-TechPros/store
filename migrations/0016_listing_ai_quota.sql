-- One durable per-seller daily budget (not a copy or listing store).
CREATE TABLE IF NOT EXISTS listing_ai_quota (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  used INTEGER NOT NULL
);
