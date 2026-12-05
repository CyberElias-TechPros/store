-- Seed 001: the category taxonomy.
--
-- One row per category, arranged in six groups (Shop, Vehicles, Property,
-- Artisans & Services, Digital Skills, Jobs & Gigs). `kind` says what a
-- listing in the category *is* — goods, vehicle, property, service or job —
-- and is what the listing form, the cards, the page copy and the structured
-- data switch on (see src/modules/listings/kinds.ts). A group is not a kind:
-- vehicle parts sit under Vehicles but are goods; car hire is a service.
--
-- Idempotent and *updating*: an upsert on the unique slug, so re-running it
-- on a database that already has the launch categories renames and re-homes
-- them in place (their ids — and every product pointing at them — survive)
-- and adds the rest. Ids are fixed 32-hex values a UUIDv7 can never produce.
--
-- Sort order doubles as the display order inside each group. Fashion stays
-- first: tests/e2e/helpers.ts lists a product in categories[0] and expects a
-- goods listing.
--
--   npm run db:seed:local            (local D1)
--   node scripts/turso.mjs seed-categories   (Turso)

INSERT INTO categories (id, slug, name, sort_order, kind, group_slug, group_name, created_at) VALUES
  ('0199b000000000000000000000000001', 'fashion', 'Fashion & Clothing', 1, 'goods', 'shop', 'Shop', 1764547200000),
  ('0199b00000000000000000000000000b', 'shoes-bags', 'Shoes, Bags & Accessories', 2, 'goods', 'shop', 'Shop', 1764547200000),
  ('0199b000000000000000000000000002', 'electronics', 'Electronics & Gadgets', 3, 'goods', 'shop', 'Shop', 1764547200000),
  ('0199b00000000000000000000000000c', 'phones-tablets', 'Phones & Tablets', 4, 'goods', 'shop', 'Shop', 1764547200000),
  ('0199b00000000000000000000000000d', 'computers', 'Computers & Office Equipment', 5, 'goods', 'shop', 'Shop', 1764547200000),
  ('0199b000000000000000000000000003', 'beauty', 'Beauty & Personal Care', 6, 'goods', 'shop', 'Shop', 1764547200000),
  ('0199b000000000000000000000000004', 'furniture-home', 'Furniture & Home Living', 7, 'goods', 'shop', 'Shop', 1764547200000),
  ('0199b000000000000000000000000005', 'food-groceries', 'Food, Drinks & Groceries', 8, 'goods', 'shop', 'Shop', 1764547200000),
  ('0199b00000000000000000000000000e', 'baby-kids', 'Baby & Kids', 9, 'goods', 'shop', 'Shop', 1764547200000),
  ('0199b00000000000000000000000000f', 'health-fitness', 'Health, Fitness & Sports', 10, 'goods', 'shop', 'Shop', 1764547200000),
  ('0199b000000000000000000000000010', 'books-stationery', 'Books, Stationery & School', 11, 'goods', 'shop', 'Shop', 1764547200000),
  ('0199b000000000000000000000000011', 'agriculture', 'Agriculture & Farm Supplies', 12, 'goods', 'shop', 'Shop', 1764547200000),
  ('0199b000000000000000000000000012', 'building-materials', 'Building Materials & Hardware', 13, 'goods', 'shop', 'Shop', 1764547200000),
  ('0199b00000000000000000000000000a', 'general-retail', 'General Retail & Gifts', 14, 'goods', 'shop', 'Shop', 1764547200000),
  ('0199b000000000000000000000000013', 'cars', 'Cars', 15, 'vehicle', 'vehicles', 'Vehicles', 1764547200000),
  ('0199b000000000000000000000000014', 'motorcycles-tricycles', 'Motorcycles & Tricycles', 16, 'vehicle', 'vehicles', 'Vehicles', 1764547200000),
  ('0199b000000000000000000000000015', 'buses-trucks', 'Buses, Trucks & Commercial Vehicles', 17, 'vehicle', 'vehicles', 'Vehicles', 1764547200000),
  ('0199b000000000000000000000000016', 'vehicle-parts', 'Vehicle Parts & Accessories', 18, 'goods', 'vehicles', 'Vehicles', 1764547200000),
  ('0199b000000000000000000000000017', 'vehicle-hire', 'Car Hire & Rentals', 19, 'service', 'vehicles', 'Vehicles', 1764547200000),
  ('0199b000000000000000000000000018', 'property-rent', 'Houses & Flats for Rent', 20, 'property', 'property', 'Property', 1764547200000),
  ('0199b000000000000000000000000019', 'property-sale', 'Houses & Flats for Sale', 21, 'property', 'property', 'Property', 1764547200000),
  ('0199b00000000000000000000000001a', 'land-plots', 'Land & Plots', 22, 'property', 'property', 'Property', 1764547200000),
  ('0199b00000000000000000000000001b', 'commercial-property', 'Shops, Offices & Warehouses', 23, 'property', 'property', 'Property', 1764547200000),
  ('0199b00000000000000000000000001c', 'short-lets', 'Short Lets & Event Spaces', 24, 'property', 'property', 'Property', 1764547200000),
  ('0199b000000000000000000000000007', 'artisan-services', 'Artisans & Trades', 25, 'service', 'services', 'Artisans & Services', 1764547200000),
  ('0199b00000000000000000000000001d', 'tailoring', 'Tailoring & Fashion Design', 26, 'service', 'services', 'Artisans & Services', 1764547200000),
  ('0199b00000000000000000000000001e', 'beauty-services', 'Hair, Makeup & Beauty Services', 27, 'service', 'services', 'Artisans & Services', 1764547200000),
  ('0199b00000000000000000000000001f', 'cleaning-domestic', 'Cleaning, Laundry & Domestic Help', 28, 'service', 'services', 'Artisans & Services', 1764547200000),
  ('0199b000000000000000000000000020', 'repairs', 'Phone, Laptop & Appliance Repairs', 29, 'service', 'services', 'Artisans & Services', 1764547200000),
  ('0199b000000000000000000000000021', 'auto-services', 'Mechanics & Auto Services', 30, 'service', 'services', 'Artisans & Services', 1764547200000),
  ('0199b000000000000000000000000022', 'events-catering', 'Events, Catering & Rentals', 31, 'service', 'services', 'Artisans & Services', 1764547200000),
  ('0199b000000000000000000000000023', 'logistics-delivery', 'Logistics, Dispatch & Moving', 32, 'service', 'services', 'Artisans & Services', 1764547200000),
  ('0199b000000000000000000000000024', 'wellness-care', 'Fitness, Wellness & Care Services', 33, 'service', 'services', 'Artisans & Services', 1764547200000),
  ('0199b000000000000000000000000025', 'lessons-tutoring', 'Lessons, Tutoring & Training', 34, 'service', 'services', 'Artisans & Services', 1764547200000),
  ('0199b000000000000000000000000026', 'professional-services', 'Legal, Accounting & Business Services', 35, 'service', 'services', 'Artisans & Services', 1764547200000),
  ('0199b000000000000000000000000006', 'digital-services', 'Software, Web & App Development', 36, 'service', 'digital', 'Digital Skills', 1764547200000),
  ('0199b000000000000000000000000027', 'design-branding', 'Graphic Design & Branding', 37, 'service', 'digital', 'Digital Skills', 1764547200000),
  ('0199b000000000000000000000000008', 'creative-media', 'Photography, Video & Media', 38, 'service', 'digital', 'Digital Skills', 1764547200000),
  ('0199b000000000000000000000000028', 'digital-marketing', 'Social Media & Digital Marketing', 39, 'service', 'digital', 'Digital Skills', 1764547200000),
  ('0199b000000000000000000000000029', 'writing-virtual', 'Writing, Data & Virtual Assistance', 40, 'service', 'digital', 'Digital Skills', 1764547200000),
  ('0199b00000000000000000000000002a', 'digital-products', 'Digital Products, Courses & Templates', 41, 'goods', 'digital', 'Digital Skills', 1764547200000),
  ('0199b000000000000000000000000009', 'professional-gigs', 'Office & Professional Jobs', 42, 'job', 'jobs', 'Jobs & Gigs', 1764547200000),
  ('0199b00000000000000000000000002b', 'service-jobs', 'Service & Hospitality Jobs', 43, 'job', 'jobs', 'Jobs & Gigs', 1764547200000),
  ('0199b00000000000000000000000002c', 'skilled-trade-jobs', 'Artisan & Skilled Trade Jobs', 44, 'job', 'jobs', 'Jobs & Gigs', 1764547200000),
  ('0199b00000000000000000000000002d', 'sales-retail-jobs', 'Sales, Retail & Marketing Jobs', 45, 'job', 'jobs', 'Jobs & Gigs', 1764547200000),
  ('0199b00000000000000000000000002e', 'remote-digital-jobs', 'Remote & Digital Jobs', 46, 'job', 'jobs', 'Jobs & Gigs', 1764547200000),
  ('0199b00000000000000000000000002f', 'domestic-care-jobs', 'Domestic & Care Work', 47, 'job', 'jobs', 'Jobs & Gigs', 1764547200000),
  ('0199b000000000000000000000000030', 'gigs-casual', 'Gigs, Casual & One-off Work', 48, 'job', 'jobs', 'Jobs & Gigs', 1764547200000)
ON CONFLICT(slug) DO UPDATE SET
  name = excluded.name,
  sort_order = excluded.sort_order,
  kind = excluded.kind,
  group_slug = excluded.group_slug,
  group_name = excluded.group_name;
