-- Record successful zero-traffic runs as well as batches with movement.
CREATE TABLE analytics_rollup_health (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_run_ms INTEGER NOT NULL
);
