-- Circlo DEMO data. For local development and demos only. NEVER run it on a production project.
--
-- What it creates: 6 demo businesses in South Florida (with lat/lon), their contact rows, 12 published
-- listings and 2 needs. Every business name starts with "Demo " and every listing title with "[DEMO] ";
-- all ids start with 'de000000-' so they are easy to find and remove.
-- What it does NOT create: auth users, passwords, profiles, photos or storage files. Demo listings
-- therefore have no photos (the UI must show its no-photo placeholder), created_by is null, and no one can
-- edit them (no profile is linked to these businesses); they are read-only demo content.
--
-- How it is used:
--   * Local Supabase: `supabase db reset` applies the migrations and then this file automatically
--     (config.toml [db.seed] sql_paths = ["./seed.sql"], the default).
--   * Hosted demo project: paste into the SQL Editor (runs as postgres, bypasses RLS) AFTER the migrations.
--   * Tests: tests/db/run-db-tests.sh applies it twice to prove it is idempotent and checks it.
--   * To see "my own" demo data, sign up normally and create a business through the app; do not insert
--     users or passwords here.
-- Remove: delete from public.businesses where id::text like 'de000000-%';  (cascades to all demo rows)
--
-- COORDINATES ARE APPROXIMATE DEMO CENTRES. Business, listing and geocode_cache lat/lon below are rounded
-- hand-picked points near each town, NOT Open-Meteo results (for ZIP 33127 Open-Meteo gives the Miami
-- city centre, 25.77427, -80.19366; the seed has 25.8010, -80.2030). Differences of a few miles are
-- expected and harmless for demo distances. cache_geocode() never overwrites an existing entry, so a
-- signed-in lookup of a seeded ZIP keeps the demo value.
--
-- Runs as the owner, so the listing triggers' user-only rules do not apply, but the hazard prescreen
-- still runs: no demo text contains a prescreen word (the seed test asserts hazard_flag = false).

insert into public.businesses (id, name, city, zip, lat, lon, verification, verified_at) values
  ('de000000-0000-4000-8000-000000000001', 'Demo Miami Pallet Yard',            'Miami',           '33127', 25.8010, -80.2030, 'verified', now()),
  ('de000000-0000-4000-8000-000000000002', 'Demo Hialeah Metal Recovery',       'Hialeah',         '33010', 25.8576, -80.2781, 'verified', now()),
  ('de000000-0000-4000-8000-000000000003', 'Demo Doral Plastics Reclaim',       'Doral',           '33172', 25.8195, -80.3553, 'email',    null),
  ('de000000-0000-4000-8000-000000000004', 'Demo Broward Builders Surplus',     'Fort Lauderdale', '33311', 26.1450, -80.1700, 'verified', now()),
  ('de000000-0000-4000-8000-000000000005', 'Demo Palm Beach Packaging Outlet',  'West Palm Beach', '33401', 26.7153, -80.0534, 'email',    null),
  ('de000000-0000-4000-8000-000000000006', 'Demo Homestead Concrete and Stone', 'Homestead',       '33030', 25.4687, -80.4776, 'none',     null)
on conflict (id) do nothing;

insert into public.business_contacts (business_id, email, phone)
select id, 'demo+' || right(id::text, 2) || '@example.com', '305 555 01' || right(id::text, 2)
  from public.businesses where id::text like 'de000000-%'
on conflict (business_id) do nothing;

insert into public.listings (id, business_id, status, category, subtype, title, description, condition,
                             quantity, unit, weight_lbs, price, price_unit, warm_material, ai_confidence,
                             not_hazardous_declared, lat, lon, pickup_from, expires_at) values
  ('de000000-0000-4000-9000-000000000001', 'de000000-0000-4000-8000-000000000001', 'published', 'wood', 'pallets',
   '[DEMO] 48x40 wood pallets, grade B', 'Demo listing. Standard GMA pallets, sorted, some repairs.', 'used',
   120, 'pallets', 5400, 4.50, 'per pallet', 'Dimensional Lumber', 0.9, true, 25.8010, -80.2030, current_date, now() + interval '90 days'),
  ('de000000-0000-4000-9000-000000000002', 'de000000-0000-4000-8000-000000000001', 'published', 'wood', 'lumber offcuts',
   '[DEMO] Pine 2x4 offcuts, mixed lengths', 'Demo listing. Clean construction offcuts, 2 to 6 ft.', 'used',
   300, 'pieces', 1800, 0.75, 'per piece', 'Dimensional Lumber', 0.8, true, 25.8010, -80.2030, current_date, now() + interval '60 days'),
  ('de000000-0000-4000-9000-000000000003', 'de000000-0000-4000-8000-000000000002', 'published', 'metal', 'structural steel',
   '[DEMO] Structural steel I-beams, 12 ft', 'Demo listing. Surplus from a cancelled build, light surface rust.', 'new',
   18, 'pieces', 9000, 180, 'per piece', 'Structural Steel', 0.85, true, 25.8576, -80.2781, current_date, now() + interval '90 days'),
  ('de000000-0000-4000-9000-000000000004', 'de000000-0000-4000-8000-000000000002', 'published', 'metal', 'aluminum',
   '[DEMO] Aluminum sheet offcuts, 0.063 in', 'Demo listing. Mixed sizes, mill finish.', 'new',
   2500, 'lbs', 2500, 0.55, 'per lb', 'Aluminum Ingot', 0.8, true, 25.8576, -80.2781, current_date, now() + interval '60 days'),
  ('de000000-0000-4000-9000-000000000005', 'de000000-0000-4000-8000-000000000002', 'published', 'metal', 'copper',
   '[DEMO] Bare copper wire, stripped', 'Demo listing. Clean stripped copper wire, bagged.', 'used',
   800, 'lbs', 800, 3.10, 'per lb', 'Copper Wire', 0.75, true, 25.8576, -80.2781, current_date, now() + interval '60 days'),
  ('de000000-0000-4000-9000-000000000006', 'de000000-0000-4000-8000-000000000003', 'published', 'plastic', 'HDPE',
   '[DEMO] HDPE regrind, natural color', 'Demo listing. Clean natural HDPE flake from bottle caps.', 'used',
   12000, 'lbs', 12000, 0.28, 'per lb', 'HDPE', 0.8, true, 25.8195, -80.3553, current_date, now() + interval '90 days'),
  ('de000000-0000-4000-9000-000000000007', 'de000000-0000-4000-8000-000000000003', 'published', 'plastic', 'LDPE',
   '[DEMO] LDPE stretch film rolls, clear', 'Demo listing. Used clear stretch wrap, baled.', 'used',
   6, 'pallets', 3000, 0.12, 'per lb', 'LDPE', 0.8, true, 25.8195, -80.3553, current_date, now() + interval '45 days'),
  ('de000000-0000-4000-9000-000000000008', 'de000000-0000-4000-8000-000000000004', 'published', 'construction', 'concrete',
   '[DEMO] Crushed concrete, 3/4 in', 'Demo listing. Clean crushed concrete, suitable for base fill.', 'used',
   40, 'short_tons', 80000, 12, 'per short ton', 'Concrete', 0.7, true, 26.1450, -80.1700, current_date, now() + interval '60 days'),
  ('de000000-0000-4000-9000-000000000009', 'de000000-0000-4000-8000-000000000004', 'published', 'construction', 'lumber',
   '[DEMO] Plywood sheets, 3/4 in, 4x8', 'Demo listing. Leftover site plywood, dry-stored.', 'new',
   60, 'pieces', 2700, 28, 'per piece', 'Dimensional Lumber', 0.85, true, 26.1450, -80.1700, current_date, now() + interval '45 days'),
  ('de000000-0000-4000-9000-000000000010', 'de000000-0000-4000-8000-000000000005', 'published', 'paper_cardboard', 'corrugated',
   '[DEMO] Corrugated cardboard, baled', 'Demo listing. Baled OCC from a distribution center.', 'used',
   5, 'short_tons', 10000, 60, 'per short ton', 'Corrugated Containers', 0.9, true, 26.7153, -80.0534, current_date, now() + interval '30 days'),
  ('de000000-0000-4000-9000-000000000011', 'de000000-0000-4000-8000-000000000005', 'published', 'paper_cardboard', 'boxes',
   '[DEMO] Flat-packed shipping boxes, 24x18x18', 'Demo listing. Unused overstock, flat-packed.', 'new',
   450, 'pieces', 900, 0.90, 'per piece', 'Corrugated Containers', 0.85, true, 26.7153, -80.0534, current_date, now() + interval '60 days'),
  ('de000000-0000-4000-9000-000000000012', 'de000000-0000-4000-8000-000000000006', 'published', 'construction', 'concrete',
   '[DEMO] Concrete blocks, 8x8x16', 'Demo listing. Overstock CMU blocks on pallets.', 'new',
   25, 'pallets', 35000, 140, 'per pallet', 'Concrete', 0.85, true, 25.4687, -80.4776, current_date, now() + interval '90 days')
on conflict (id) do nothing;

insert into public.needs (id, business_id, category, subtype, qty_min, qty_max, unit, max_distance_mi, budget, wanted_by) values
  ('de000000-0000-4000-a000-000000000001', 'de000000-0000-4000-8000-000000000004', 'wood', 'pallets', 50, 200, 'pallets', 30, 600, current_date + 21),
  ('de000000-0000-4000-a000-000000000002', 'de000000-0000-4000-8000-000000000003', 'metal', 'aluminum', 1000, 3000, 'lbs', 40, 2000, current_date + 30)
on conflict (id) do nothing;

-- geocode_cache: the demo area's ZIP codes, so anonymous visitors can search "near 33127" without a
-- geocoding call (anonymous users cannot call /api/geocode). Keys are lower-case, trimmed ZIPs, as
-- cache_geocode() stores them. Coordinates are approximate DEMO centres, not Open-Meteo values (see the header; a real lookup by a signed-in user never overwrites an existing entry).
insert into public.geocode_cache (query, lat, lon, label) values
  ('33127', 25.8010, -80.2030, 'Miami, FL 33127 (demo)'),
  ('33101', 25.7743, -80.1937, 'Miami, FL 33101 (demo)'),
  ('33139', 25.7826, -80.1341, 'Miami Beach, FL 33139 (demo)'),
  ('33010', 25.8576, -80.2781, 'Hialeah, FL 33010 (demo)'),
  ('33172', 25.7826, -80.3650, 'Doral, FL 33172 (demo)'),
  ('33178', 25.8226, -80.3690, 'Doral, FL 33178 (demo)'),
  ('33311', 26.1450, -80.1700, 'Fort Lauderdale, FL 33311 (demo)'),
  ('33301', 26.1200, -80.1290, 'Fort Lauderdale, FL 33301 (demo)'),
  ('33020', 26.0112, -80.1495, 'Hollywood, FL 33020 (demo)'),
  ('33060', 26.2379, -80.1248, 'Pompano Beach, FL 33060 (demo)'),
  ('33432', 26.3683, -80.1289, 'Boca Raton, FL 33432 (demo)'),
  ('33401', 26.7153, -80.0534, 'West Palm Beach, FL 33401 (demo)'),
  ('33030', 25.4687, -80.4776, 'Homestead, FL 33030 (demo)'),
  ('33169', 25.9420, -80.2456, 'Miami Gardens, FL 33169 (demo)')
on conflict (query) do nothing;
