-- Consolidate the known legacy Port Harcourt spelling without changing
-- storefront or product URLs. Leave stores in other countries, other states
-- or with a different canonical city ID alone.
UPDATE stores
SET city_id = c.id,
    city = c.name,
    state_id = s.id,
    state = s.name,
    updated_at = max(stores.updated_at, CAST(strftime('%s', 'now') AS INTEGER) * 1000)
FROM cities AS c
JOIN states AS s ON s.id = c.top_state_id
WHERE c.country_code = 'NG' AND c.slug = 'port-harcourt'
  AND s.country_code = 'NG' AND s.code = 'RI'
  AND stores.country = 'NG'
  AND (stores.city_id IS NULL OR stores.city_id = c.id)
  AND (stores.state_id IS NULL OR stores.state_id = s.id)
  AND (stores.state IS NULL OR lower(trim(stores.state)) IN ('', 'rivers', 'rivers state', 'ri'))
  AND replace(replace(replace(lower(trim(stores.city)), ' ', ''), '-', ''), '.', '')
      IN ('porthacourtriversstate', 'portharcourtriversstate');
