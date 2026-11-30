-- Seed: 10 launch categories (plan §18)
-- Apply locally: npm run db:seed:local
INSERT OR IGNORE INTO categories (id, slug, name, sort_order, created_at) VALUES
  ('0199b000000000000000000000000001', 'fashion',            'Fashion & Clothing',   1,  1764547200000),
  ('0199b000000000000000000000000002', 'electronics',        'Electronics',          2,  1764547200000),
  ('0199b000000000000000000000000003', 'beauty',             'Beauty & Personal Care', 3, 1764547200000),
  ('0199b000000000000000000000000004', 'furniture-home',     'Furniture & Home',    4,  1764547200000),
  ('0199b000000000000000000000000005', 'food-groceries',     'Food & Groceries',    5,  1764547200000),
  ('0199b000000000000000000000000006', 'arts-crafts-gifts',  'Arts, Crafts & Gifts', 6,  1764547200000),
  ('0199b000000000000000000000000007', 'sports-fitness',     'Sports & Fitness',    7,  1764547200000),
  ('0199b000000000000000000000000008', 'books-educational',  'Books & Educational', 8,  1764547200000),
  ('0199b000000000000000000000000009', 'office-supplies',    'Office Supplies',     9,  1764547200000),
  ('0199b00000000000000000000000000a', 'general-retail',     'General Retail',      10, 1764547200000);
