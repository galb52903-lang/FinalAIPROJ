-- RLS and RPC tests for supabase/migrations/*.sql. Every policy and every RPC has an allow and a deny
-- check. Each check raises 'FAIL <id>: ...' if it fails; the run stops at the first failure.
-- Run: bash tests/db/run-db-tests.sh   (throwaway local Postgres + tests/db/supabase-shim.sql)
\set ON_ERROR_STOP on

-- ---------- test helpers (owned by postgres; t.lid/t.bid look up ids regardless of RLS) ----------
create schema t;
grant usage on schema t to anon, authenticated;
create function t.denied(p_sql text, p_id text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'FAIL %: allowed: %', p_id, p_sql;
exception when insufficient_privilege then null;
end $$;
create function t.fails(p_sql text, p_state text, p_id text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'FAIL %: no error: %', p_id, p_sql;
exception when others then
  if sqlstate <> p_state then raise exception 'FAIL %: expected %, got % (%)', p_id, p_state, sqlstate, sqlerrm; end if;
end $$;
create function t.n(p_sql text) returns bigint language plpgsql as $$
declare v bigint; begin execute 'select count(*) from (' || p_sql || ') q' into v; return v; end $$;
create function t.affected(p_sql text) returns bigint language plpgsql as $$
declare v bigint; begin execute p_sql; get diagnostics v = row_count; return v; end $$;
create function t.eq(p_actual anyelement, p_expected anyelement, p_id text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected then raise exception 'FAIL %: got %, expected %', p_id, p_actual, p_expected; end if;
end $$;
create function t.lid(p_title text) returns uuid language sql security definer as $$ select id from public.listings where title = p_title $$;
create function t.bid(p_name text) returns uuid language sql security definer as $$ select id from public.businesses where name = p_name $$;
grant execute on all functions in schema t to anon, authenticated;

-- ===== 0. Grants and RLS switches, checked directly (each layer on its own) =====
do $$
declare r record;
begin
  -- RLS is on for every table in the exposed schema.
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity loop
    raise exception 'FAIL 0a: RLS is off on public.%', r.relname;
  end loop;
  -- Function-only and RPC-only tables: no insert/update/delete for anon or authenticated (decision 0010).
  for r in select unnest(array['ai_usage','geocode_cache','price_index','agent_proposals','audit_log',
                               'conversations','conversation_reads','businesses','profiles']) as tbl loop
    if has_table_privilege('authenticated', 'public.' || r.tbl, 'INSERT')
       or has_table_privilege('authenticated', 'public.' || r.tbl, 'DELETE')
       or has_table_privilege('anon', 'public.' || r.tbl, 'INSERT')
       or has_table_privilege('anon', 'public.' || r.tbl, 'UPDATE') then
      raise exception 'FAIL 0b: write grant on public.%', r.tbl;
    end if;
  end loop;
  -- No column grant can change a role, a business link or a hazard flag.
  if has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'business_id', 'UPDATE')
     or has_column_privilege('authenticated', 'public.listings', 'hazard_flag', 'UPDATE')
     or has_column_privilege('authenticated', 'public.listings', 'business_id', 'UPDATE')
     or has_column_privilege('authenticated', 'public.businesses', 'verification', 'UPDATE')
     or has_column_privilege('authenticated', 'public.messages', 'sender_id', 'INSERT') then
    raise exception 'FAIL 0c: a protected column is writable';
  end if;
  -- No security definer function in public is executable by anon; write_audit by nobody but the owner.
  for r in select p.oid::regprocedure as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prosecdef loop
    if has_function_privilege('anon', r.fn, 'EXECUTE') then
      raise exception 'FAIL 0d: anon can execute %', r.fn;
    end if;
    if not exists (select 1 from pg_proc p2 where p2.oid = r.fn::oid and 'search_path=""' = any(p2.proconfig)) then
      raise exception 'FAIL 0e: % has no empty search_path', r.fn;
    end if;
  end loop;
  if has_function_privilege('authenticated', 'public.write_audit(text, text, jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.handle_new_user()', 'EXECUTE') then
    raise exception 'FAIL 0f: an internal function is executable by authenticated';
  end if;
end $$;

-- Users: A, B, C (each gets a business), N (signed in, no business), ADM (super admin),
-- X (an anonymous sign-in: authenticated role with is_anonymous = true).

-- ===== 1. Sign-up trigger (auth admin inserts into auth.users; execute on the trigger fn is revoked) =====
set role supabase_auth_admin;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@acme.test',  '{"display_name": "Ana", "role": "super_admin"}'),
  ('00000000-0000-0000-0000-00000000000b', 'ben@beta.test',  '{"full_name": "Ben Builder", "name": "Ben"}'),
  ('00000000-0000-0000-0000-00000000000c', 'carl@coast.test', '{}'),
  ('00000000-0000-0000-0000-00000000000e', 'nina@none.test', '{}'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@circlo.test', '{}'),
  ('00000000-0000-0000-0000-0000000000ff', null, '{}');
reset role;
do $$ begin
  perform t.eq((select count(*) from public.profiles), 6::bigint, '1a profiles created by trigger');
  perform t.eq((select role from public.profiles where id = '00000000-0000-0000-0000-00000000000a'), 'user', '1b role from metadata ignored');
  perform t.eq((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000000a'), 'Ana', '1c display_name');
  perform t.eq((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000000b'), 'Ben Builder', '1d Google full_name');
  perform t.eq((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000000c'), 'carl', '1e email prefix');
end $$;
-- The manual promotion script runs as postgres (supabase/manual/promote-super-admin.sql).
update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-0000000000ad';

-- ===== 2. Businesses through create_business() =====
set role anon; set request.jwt.claim.sub = ''; set request.jwt.claims = '{}';
select t.denied($q$ select public.create_business('Anon Co') $q$, '2a anon cannot create a business');
reset role;

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ff'; set request.jwt.claims = '{"is_anonymous": true}';
select t.fails($q$ select public.create_business('Ghost Co') $q$, '28000', '2b anonymous sign-in cannot create a business');
reset role; set request.jwt.claims = '{}';

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.create_business('Acme Pallets', 'Miami', '33139', 'sales@acme.test', '305 555 0100');
select t.fails($q$ select public.create_business('Acme Two') $q$, '23505', '2c one business per user');
select t.denied($q$ insert into public.businesses (name) values ('Direct Co') $q$, '2d no direct business insert');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.create_business('Beta Builders', 'Hialeah', '33010', 'hi@beta.test', null);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.create_business('Coastal Reuse', 'Doral', '33172', null, null);
reset role;
do $$ begin
  perform t.eq((select business_id from public.profiles where id = '00000000-0000-0000-0000-00000000000a'), t.bid('Acme Pallets'), '2e profile linked to business');
  perform t.eq((select count(*) from public.audit_log where action = 'create_business'), 3::bigint, '2f create_business logged');
end $$;

-- ===== 3. Profiles: own row only; role and business can never be changed by the user =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  perform t.eq(t.n('select * from public.profiles'), 1::bigint, '3a user reads only own profile');
  perform t.eq(t.affected($q$ update public.profiles set display_name = 'Ana M' $q$), 1::bigint, '3b update own display_name');
  perform t.eq(t.affected($q$ update public.profiles set display_name = 'Hacked' where id = '00000000-0000-0000-0000-00000000000b' $q$), 0::bigint, '3c cannot update another profile');
end $$;
select t.denied($q$ update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000000a' $q$, '3d cannot change own role');
select t.denied($q$ update public.profiles set business_id = (select t.bid('Beta Builders')) where id = '00000000-0000-0000-0000-00000000000a' $q$, '3e cannot join another business');
select t.denied($q$ insert into public.profiles (id) values ('00000000-0000-0000-0000-000000000099') $q$, '3f no profile insert');
select t.denied($q$ delete from public.profiles $q$, '3g no profile delete');
reset role;
set role anon; set request.jwt.claim.sub = '';
select t.denied($q$ select * from public.profiles $q$, '3h anon cannot read profiles');
reset role;
-- Defence in depth: even if someone later grants update(role) by mistake, the trigger still blocks it.
grant update (role) on public.profiles to authenticated;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t.denied($q$ update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000000a' $q$, '3i trigger blocks role change');
reset role;
revoke update (role) on public.profiles from authenticated;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
do $$ begin perform t.eq(t.n('select * from public.profiles'), 6::bigint, '3j super admin reads all profiles'); end $$;
reset role;

-- ===== 4. Businesses and contact details =====
set role anon; set request.jwt.claim.sub = '';
do $$ begin perform t.eq(t.n('select * from public.businesses'), 3::bigint, '4a anon reads public business fields'); end $$;
select t.denied($q$ select * from public.business_contacts $q$, '4b anon never reads contact details');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
do $$ begin perform t.eq(t.n('select * from public.business_contacts'), 3::bigint, '4c signed-in user reads contacts'); end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ff'; set request.jwt.claims = '{"is_anonymous": true}';
do $$ begin perform t.eq(t.n('select * from public.business_contacts'), 0::bigint, '4d anonymous sign-in reads no contacts'); end $$;
reset role; set request.jwt.claims = '{}';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  perform t.eq(t.affected($q$ update public.businesses set name = 'Owned' where name = 'Acme Pallets' $q$), 0::bigint, '4e cannot update another business');
  perform t.eq(t.affected($q$ update public.business_contacts set phone = '305 000 0000' where business_id = t.bid('Acme Pallets') $q$), 0::bigint, '4f cannot update another business contacts');
  perform t.eq(t.affected($q$ update public.businesses set city = 'Hialeah Gardens' where name = 'Beta Builders' $q$), 1::bigint, '4g member updates own business');
end $$;
select t.denied($q$ update public.businesses set verification = 'verified' $q$, '4h member cannot self-verify');
select t.fails($q$ select public.set_business_verification(t.bid('Beta Builders'), 'verified') $q$, '42501', '4i user cannot call set_business_verification');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
select public.set_business_verification(t.bid('Beta Builders'), 'verified');
reset role;
do $$ begin perform t.eq((select verification from public.businesses where name = 'Beta Builders'), 'verified', '4j admin verifies'); end $$;

-- ===== 5. Listings: own business only; hazard rules (decision 0004) =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.listings (business_id, status, category, title, quantity, unit, not_hazardous_declared)
values (t.bid('Acme Pallets'), 'draft', 'wood', 'A draft pallets', 10, 'pieces', false),
       (t.bid('Acme Pallets'), 'published', 'wood', 'A pallets', 40, 'pieces', true),
       (t.bid('Acme Pallets'), 'published', 'other', 'A used solvent drums', 4, 'pieces', true);
do $$ begin
  perform t.eq((select status from public.listings where title = 'A pallets'), 'published', '5a clean listing publishes');
  perform t.eq((select status from public.listings where title = 'A used solvent drums'), 'pending_review', '5b prescreen sends to review');
  perform t.eq((select hazard_flag from public.listings where title = 'A used solvent drums'), true, '5c prescreen raises flag');
  perform t.eq(t.affected($q$ update public.listings set status = 'published' where title = 'A used solvent drums' $q$), 1::bigint, '5d update runs');
  perform t.eq((select status from public.listings where title = 'A used solvent drums'), 'pending_review', '5e member cannot publish a queued listing');
end $$;
select t.denied($q$ insert into public.listings (business_id, category, title, quantity, unit) values (t.bid('Beta Builders'), 'wood', 'Fake for B', 1, 'pieces') $q$, '5f cannot create for another business');
select t.denied($q$ update public.listings set hazard_flag = false $q$, '5g cannot clear the hazard flag');
select t.denied($q$ update public.listings set business_id = t.bid('Beta Builders') $q$, '5h cannot move a listing to another business');
select t.fails($q$ update public.listings set status = 'rejected' where title = 'A pallets' $q$, '42501', '5i only a reviewer rejects');
select t.fails($q$ insert into public.listings (business_id, status, category, title, quantity, unit) values (t.bid('Acme Pallets'), 'published', 'wood', 'No declaration', 1, 'pieces') $q$, '23514', '5j declaration required to publish');
reset role;

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.listings (business_id, status, category, title, quantity, unit, not_hazardous_declared)
values (t.bid('Beta Builders'), 'published', 'metal', 'B steel beams', 12, 'pieces', true),
       (t.bid('Beta Builders'), 'published', 'wood', 'B plywood sheets', 30, 'pieces', true),
       (t.bid('Beta Builders'), 'draft', 'wood', 'B secret draft', 1, 'pieces', false);
do $$ begin
  perform t.eq(t.n('select * from public.listings'), 4::bigint, '5k B sees published + own (A pallets, 2 published, 1 draft)');
  perform t.eq(t.affected($q$ update public.listings set title = 'Stolen' where title = 'A pallets' $q$), 0::bigint, '5l cannot edit another business listing');
  perform t.eq(t.affected($q$ delete from public.listings where title = 'A pallets' $q$), 0::bigint, '5m cannot delete another business listing');
end $$;
reset role;

set role anon; set request.jwt.claim.sub = '';
do $$ begin perform t.eq(t.n('select * from public.listings'), 3::bigint, '5n anon sees only published'); end $$;
select t.denied($q$ insert into public.listings (business_id, category, title, quantity, unit) values (t.bid('Acme Pallets'), 'wood', 'Anon', 1, 'pieces') $q$, '5o anon cannot create listings');
reset role;

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
select t.denied($q$ insert into public.listings (business_id, category, title, quantity, unit) values (t.bid('Acme Pallets'), 'wood', 'No business', 1, 'pieces') $q$, '5p user without a business cannot list');
reset role;

-- Review queue: super admin only, logged.
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t.fails($q$ select public.review_listing(t.lid('A used solvent drums'), 'publish') $q$, '42501', '5q member cannot review');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
do $$ begin
  perform t.eq(t.n($q$ select * from public.listings where status = 'pending_review' $q$), 1::bigint, '5r admin sees the queue');
  perform t.eq(t.affected($q$ update public.listings set status = 'published' where title = 'A used solvent drums' $q$), 0::bigint, '5s admin has no direct update path');
  perform t.eq(public.review_listing(t.lid('A used solvent drums'), 'publish', 'checked: empty clean drums'), 'published', '5t admin publishes after review');
end $$;
select t.fails($q$ select public.review_listing(t.lid('A pallets'), 'reject') $q$, 'P0002', '5u only queued listings can be reviewed');
reset role;
do $$ begin perform t.eq((select count(*) from public.audit_log where action = 'review_publish'), 1::bigint, '5v review logged'); end $$;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.listings set price = 5 where title = 'A used solvent drums';
do $$ begin perform t.eq((select status from public.listings where title = 'A used solvent drums'), 'pending_review', '5w editing an approved flagged listing re-queues it'); end $$;
reset role;

-- ===== 6. Listing photos table =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.listing_photos (listing_id, storage_path)
select id, business_id || '/' || id || '/p1.jpg' from public.listings where title = 'A pallets';
insert into public.listing_photos (listing_id, storage_path)
select id, business_id || '/' || id || '/p1.jpg' from public.listings where title = 'A draft pallets';
select t.denied($q$ insert into public.listing_photos (listing_id, storage_path) values (t.lid('A pallets'), 'elsewhere/p2.jpg') $q$, '6a photo path must be the listing folder');
select t.denied($q$ insert into public.listing_photos (listing_id, storage_path) values (t.lid('B steel beams'), t.bid('Acme Pallets') || '/' || t.lid('B steel beams') || '/x.jpg') $q$, '6b cannot add photos to another business listing');
reset role;
set role anon; set request.jwt.claim.sub = '';
do $$ begin perform t.eq(t.n('select * from public.listing_photos'), 1::bigint, '6c anon sees only photos of published listings'); end $$;
reset role;

-- ===== 7. Storage: private bucket, own listing folder =====
do $$ begin perform t.eq((select public from storage.buckets where id = 'listing-photos'), false, '7a bucket is private'); end $$;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into storage.objects (bucket_id, name) values ('listing-photos', t.bid('Acme Pallets') || '/' || t.lid('A pallets') || '/p1.jpg');
insert into storage.objects (bucket_id, name) values ('listing-photos', t.bid('Acme Pallets') || '/' || t.lid('A draft pallets') || '/p1.jpg');
select t.denied($q$ insert into storage.objects (bucket_id, name) values ('listing-photos', t.bid('Beta Builders') || '/' || t.lid('B steel beams') || '/x.jpg') $q$, '7b cannot upload into another business folder');
select t.denied($q$ insert into storage.objects (bucket_id, name) values ('listing-photos', t.bid('Acme Pallets') || '/' || t.lid('B steel beams') || '/x.jpg') $q$, '7c cannot upload under another business listing id');
select t.denied($q$ insert into storage.objects (bucket_id, name) values ('listing-photos', t.bid('Acme Pallets') || '/not-a-listing/x.jpg') $q$, '7d cannot upload outside a listing folder');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into storage.objects (bucket_id, name) values ('listing-photos', t.bid('Beta Builders') || '/' || t.lid('B secret draft') || '/p1.jpg');
do $$ begin perform t.eq(t.n($q$ select * from storage.objects where name like t.bid('Acme Pallets') || '%' $q$), 1::bigint, '7e B sees A''s published photo, not A''s draft photo'); end $$;
reset role;
set role anon; set request.jwt.claim.sub = '';
do $$ begin perform t.eq(t.n('select * from storage.objects'), 1::bigint, '7f anon sees only files of published listings'); end $$;
select t.denied($q$ insert into storage.objects (bucket_id, name) values ('listing-photos', 'x/y/z.jpg') $q$, '7g anon cannot upload');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
do $$ begin perform t.eq(t.n('select * from storage.objects'), 3::bigint, '7h admin sees every file for review'); end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin perform t.eq(t.affected($q$ delete from storage.objects where name like t.bid('Acme Pallets') || '%' $q$), 0::bigint, '7i cannot delete another business files'); end $$;
reset role;

-- ===== 8. Reports: three reports hide a listing until review =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.listing_reports (listing_id, reason) values (t.lid('B plywood sheets'), 'fake');
select t.fails($q$ insert into public.listing_reports (listing_id, reason) values (t.lid('B plywood sheets'), 'spam') $q$, '23505', '8a one report per user per listing');
select t.denied($q$ insert into public.listing_reports (listing_id, reason) values (t.lid('B secret draft'), 'spam') $q$, '8b cannot report an unpublished listing');
select t.denied($q$ insert into public.listing_reports (listing_id, reporter_id, reason) values (t.lid('B steel beams'), '00000000-0000-0000-0000-00000000000c', 'spam') $q$, '8c cannot report as someone else');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into public.listing_reports (listing_id, reason) values (t.lid('B plywood sheets'), 'fake');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
insert into public.listing_reports (listing_id, reason) values (t.lid('B plywood sheets'), 'spam');
reset role;
do $$ begin perform t.eq((select status from public.listings where title = 'B plywood sheets'), 'pending_review', '8d three reports hide the listing'); end $$;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin perform t.eq(t.n('select * from public.listing_reports'), 0::bigint, '8e the reported business cannot see who reported'); end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
do $$ begin perform t.eq(t.n('select * from public.listing_reports'), 3::bigint, '8f admin reads all reports'); end $$;
reset role;

-- ===== 9. Messaging: only the two businesses =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ declare v uuid; begin
  v := public.start_conversation(t.lid('B steel beams'));
  perform t.eq(public.start_conversation(t.lid('B steel beams')), v, '9a reopening returns the same conversation');
end $$;
select t.fails($q$ select public.start_conversation(t.lid('A pallets')) $q$, '22023', '9b cannot message your own listing');
select t.fails($q$ select public.start_conversation(t.lid('B secret draft')) $q$, 'P0002', '9c cannot message about an unpublished listing');
select t.denied($q$ insert into public.conversations (buyer_business_id, supplier_business_id) values (t.bid('Acme Pallets'), t.bid('Beta Builders')) $q$, '9d no direct conversation insert');
insert into public.messages (conversation_id, body)
select id, 'Hi, are the beams still available?' from public.conversations;
select t.denied($q$ insert into public.messages (conversation_id, sender_id, body) select id, '00000000-0000-0000-0000-00000000000b', 'spoof' from public.conversations $q$, '9e cannot spoof the sender');
select t.denied($q$ update public.messages set body = 'edited' $q$, '9f messages cannot be edited');
select t.denied($q$ delete from public.messages $q$, '9g messages cannot be deleted');
select t.fails($q$ insert into public.messages (conversation_id, body) select id, '' from public.conversations $q$, '23514', '9h empty message rejected');
select public.mark_conversation_read((select id from public.conversations));
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
select t.fails($q$ select public.start_conversation(t.lid('B steel beams')) $q$, '42501', '9i user without a business cannot message');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  perform t.eq(t.n('select * from public.messages'), 1::bigint, '9j supplier reads the message');
  perform t.eq(t.n('select * from public.conversation_reads'), 0::bigint, '9k read markers are per user');
end $$;
insert into public.messages (conversation_id, body) select id, 'Yes, 12 left.' from public.conversations;
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  perform t.eq(t.n('select * from public.conversations'), 0::bigint, '9l third business sees no conversation');
  perform t.eq(t.n('select * from public.messages'), 0::bigint, '9m third business reads no messages');
end $$;
select t.denied($q$ insert into public.messages (conversation_id, body) values ((select c.id from public.conversations c where false union all select null limit 1), 'x') $q$, '9n third business cannot post (null conversation)');
reset role;
do $$ declare v uuid := (select id from public.conversations limit 1); begin
  execute 'set role authenticated';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
  perform t.denied(format('insert into public.messages (conversation_id, body) values (%L, %L)', v, 'intruder'), '9o third business cannot post into the conversation');
  perform t.fails(format('select public.mark_conversation_read(%L)', v), '42501', '9p third business cannot mark it read');
  execute 'reset role';
end $$;
set role anon; set request.jwt.claim.sub = '';
select t.denied($q$ select * from public.messages $q$, '9q anon cannot read messages');
reset role;
-- 20 new conversations a day per business.
insert into public.conversations (listing_id, buyer_business_id, supplier_business_id)
select null, t.bid('Coastal Reuse'), t.bid('Acme Pallets') from generate_series(1, 20);
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select t.fails($q$ select public.start_conversation(t.lid('B steel beams')) $q$, '54000', '9r daily conversation limit');
reset role;

-- ===== 10. ai_usage through bump_ai_usage (decisions 0006, 0010, 0012) =====
set role anon; set request.jwt.claim.sub = '';
select t.denied($q$ select public.bump_ai_usage('identify') $q$, '10a anon cannot bump');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  perform t.eq(public.bump_ai_usage('identify'), 1, '10b first bump');
  perform t.eq(public.bump_ai_usage('identify'), 2, '10c second bump');
end $$;
select t.denied($q$ insert into public.ai_usage (user_id, day, kind, count) values ('00000000-0000-0000-0000-00000000000a', current_date, 'identify', 0) $q$, '10d no direct insert');
select t.denied($q$ update public.ai_usage set count = 0 $q$, '10e no direct update');
select t.fails($q$ select public.bump_ai_usage('free_spend') $q$, '23514', '10f unknown kind rejected');
select t.fails($q$ select public.bump_ai_usage('agent_chat') $q$, '42501', '10g agent counters are super admin only');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  perform t.eq(public.bump_ai_usage('identify'), 1, '10h counts are per user');
  perform t.eq(t.n('select * from public.ai_usage'), 1::bigint, '10i user reads only own usage');
end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
do $$ begin perform t.eq(public.bump_ai_usage('agent_chat'), 1, '10j super admin chat counter'); end $$;
reset role;

-- ===== 11. geocode_cache and price_index =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin perform t.eq((public.cache_geocode(' 33139 ', 25.79065, -80.13005, 'Miami Beach, FL')).lat, 25.79065::double precision, '11a cache a place'); end $$;
select t.denied($q$ insert into public.geocode_cache (query, lat, lon) values ('evil', 0, 0) $q$, '11b no direct cache insert');
select t.fails($q$ select public.upsert_price_index('[{"series_id":"WPU101","period":"2026-10","value":250.1}]') $q$, '42501', '11c user cannot write prices');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin perform t.eq((public.cache_geocode('33139', 30, -90, 'Somewhere else')).lat, 25.79065::double precision, '11d cache is never overwritten'); end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
do $$ begin perform t.eq(public.upsert_price_index('[{"series_id":"WPU101","period":"2026-10","value":250.1},{"series_id":"WPU101","period":"2026-11","value":251.4}]'), 2, '11e super admin refreshes prices'); end $$;
select t.fails($q$ select public.upsert_price_index('[{"series_id":"bad id","period":"2026-11","value":1}]') $q$, '23514', '11f bad series id rejected');
reset role;
set role anon; set request.jwt.claim.sub = '';
do $$ begin
  perform t.eq(t.n('select * from public.geocode_cache'), 1::bigint, '11g anon reads the cache');
  perform t.eq(t.n('select * from public.price_index'), 2::bigint, '11h anon reads prices');
end $$;
select t.denied($q$ select public.cache_geocode('x', 1, 1, 'x') $q$, '11i anon cannot write the cache');
reset role;

-- ===== 12. Agent proposals and audit log (super admin only; decision 0012 limits) =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t.fails($q$ select public.create_agent_proposal('qa-engineer', 'add a test') $q$, '42501', '12a user cannot create proposals');
do $$ begin
  perform t.eq(t.n('select * from public.agent_proposals'), 0::bigint, '12b user reads no proposals');
  perform t.eq(t.n('select * from public.audit_log'), 0::bigint, '12c user reads no audit log');
  perform t.eq(public.approvals_used_this_month(), null::integer, '12d user gets no approval count');
end $$;
select t.denied($q$ insert into public.audit_log (action) values ('approve') $q$, '12e user cannot write the audit log');
select t.denied($q$ select public.write_audit('approve', 'x') $q$, '12f user cannot call write_audit');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
do $$ declare v uuid; files jsonb; begin
  v := public.create_agent_proposal('qa-engineer', 'add a test');
  perform public.save_agent_proposal_result(v, 'ready', '--- diff', '[{"path":"tests/x.test.mjs","new_content":"ok"}]');
  files := public.approve_agent_proposal(v);
  perform t.eq(files ->> 0 is not null, true, '12g approve returns the files');
  perform t.fails(format('select public.approve_agent_proposal(%L)', v), 'P0002', '12h approve only once');
  perform t.eq(public.approvals_used_this_month(), 1, '12i monthly approval counter');
  perform public.record_agent_commit(v, repeat('a', 40));
  perform t.eq((select status from public.agent_proposals where id = v), 'committed', '12j commit recorded');
  perform t.fails(format('select public.save_agent_proposal_result(%L, %L)', v, 'ready'), 'P0002', '12k a committed proposal cannot change');
end $$;
reset role;
insert into public.audit_log (actor, action, target)
select '00000000-0000-0000-0000-0000000000ad', 'approve', 'seed' from generate_series(1, 11);
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
do $$ declare v uuid; begin
  v := public.create_agent_proposal('qa-engineer', 'one more');
  perform public.save_agent_proposal_result(v, 'ready', '--- diff', '[]');
  perform t.fails(format('select public.approve_agent_proposal(%L)', v), '54000', '12l 13th approval this month refused');
  for i in 1..8 loop v := public.create_agent_proposal('qa-engineer', 'loop ' || i); end loop;   -- v: a queued proposal
  perform t.fails($q$ select public.create_agent_proposal('qa-engineer', 'eleventh today') $q$, '54000', '12m 11th proposal today refused');
  perform t.fails(format('select public.save_agent_proposal_result(%L, %L, null, %L)', v, 'running', (select jsonb_agg(i) from generate_series(1, 11) i)), '23514', '12n more than 10 files refused');
end $$;
reset role;

-- ===== 13. Coverage added by qa-engineer review (allow paths and the needs table) =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  perform t.eq(t.affected($q$ update public.business_contacts set phone = '305 555 0199' where business_id = t.bid('Acme Pallets') $q$), 1::bigint, '13a member updates own contacts');
  perform t.eq(t.affected($q$ update public.listing_photos set position = 1 where listing_id = t.lid('A pallets') $q$), 1::bigint, '13b member reorders own photos');
  perform t.eq(t.n('select * from public.listing_reports'), 1::bigint, '13c reporter reads own report');
  perform t.eq(t.n('select * from public.conversation_reads'), 1::bigint, '13d user reads own read marker');
  perform t.eq(t.affected($q$ delete from storage.objects where name like t.bid('Acme Pallets') || '/' || t.lid('A draft pallets') || '/%' $q$), 1::bigint, '13e member deletes own file');
  perform t.eq(t.affected($q$ delete from public.listing_photos where listing_id = t.lid('A draft pallets') $q$), 1::bigint, '13f member deletes own photo row');
  perform t.eq(t.affected($q$ delete from public.listings where title = 'A draft pallets' $q$), 1::bigint, '13g member deletes own listing');
end $$;
insert into public.needs (business_id, category, qty_min, unit, max_distance_mi) values (t.bid('Acme Pallets'), 'wood', 10, 'pieces', 25);
select t.denied($q$ insert into public.needs (business_id, category) values (t.bid('Beta Builders'), 'wood') $q$, '13h cannot create a need for another business');
do $$ begin
  perform t.eq(t.n('select * from public.needs'), 1::bigint, '13i member reads own needs');
  perform t.eq(t.affected($q$ update public.needs set max_distance_mi = 50 $q$), 1::bigint, '13j member updates own need');
end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  perform t.eq(t.n('select * from public.needs'), 0::bigint, '13k other business reads no needs');
  perform t.eq(t.affected($q$ update public.needs set budget = 1 $q$), 0::bigint, '13l other business cannot update needs');
  perform t.eq(t.affected($q$ delete from public.needs $q$), 0::bigint, '13m other business cannot delete needs');
  perform t.eq(t.affected($q$ update public.listing_photos set position = 2 $q$), 0::bigint, '13n cannot reorder another business photos');
  perform t.eq(t.affected($q$ delete from public.listing_photos $q$), 0::bigint, '13o cannot delete another business photo rows');
end $$;
reset role;
set role anon; set request.jwt.claim.sub = '';
select t.denied($q$ select * from public.needs $q$, '13p anon cannot read needs');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin perform t.eq(t.affected($q$ delete from public.needs $q$), 1::bigint, '13q member deletes own need'); end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
do $$ begin perform t.eq(t.n($q$ select * from public.audit_log where action = 'approve' $q$) >= 12, true, '13r super admin reads the audit log'); end $$;
reset role;

-- ===== 14. New-account listing limit (migration 7) and delete_my_account() (migration 6) =====
set role supabase_auth_admin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000d01', 'limit@new.test'),
  ('00000000-0000-0000-0000-000000000d02', 'old@acct.test'),
  ('00000000-0000-0000-0000-000000000d03', 'gone@bye.test'),
  ('00000000-0000-0000-0000-000000000d04', 'member@beta.test');
reset role;

-- 14a-f: five listings a day for a new account, then the clear error code.
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000d01';
select public.create_business('Limit Co', 'Miami', '33101');
do $$ begin
  for i in 1..5 loop
    insert into public.listings (business_id, category, title, quantity, unit) values (t.bid('Limit Co'), 'wood', 'Limit draft ' || i, 1, 'pieces');
  end loop;
  perform t.eq(t.n($q$ select * from public.listings where title like 'Limit draft %' $q$), 5::bigint, '14a five listings allowed');
end $$;
select t.fails($q$ insert into public.listings (business_id, category, title, quantity, unit) values (t.bid('Limit Co'), 'wood', 'Limit draft 6', 1, 'pieces') $q$, '54000', '14b sixth listing in a day is refused (54000)');
do $$ begin
  begin
    insert into public.listings (business_id, category, title, quantity, unit) values (t.bid('Limit Co'), 'wood', 'Limit draft 6', 1, 'pieces');
  exception when sqlstate '54000' then
    perform t.eq(left(sqlerrm, 25), 'listing_limit_new_account', '14c error message code the UI maps');
  end;
end $$;
reset role;
-- Another business is not affected by Limit Co's count (Coastal Reuse still creates freely).
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into public.listings (business_id, category, title, quantity, unit) values (t.bid('Coastal Reuse'), 'wood', 'Coastal draft', 1, 'pieces');
reset role;
-- Listings older than a day no longer count.
update public.listings set created_at = now() - interval '2 days' where title like 'Limit draft %';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000d01';
insert into public.listings (business_id, category, title, quantity, unit) values (t.bid('Limit Co'), 'wood', 'Limit draft 7', 1, 'pieces');
reset role;
do $$ begin perform t.eq((select count(*) from public.listings where title = 'Limit draft 7'), 1::bigint, '14d rolling 24 hours'); end $$;
-- A verified business is exempt.
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
select public.set_business_verification(t.bid('Limit Co'), 'verified');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000d01';
do $$ begin
  for i in 8..14 loop
    insert into public.listings (business_id, category, title, quantity, unit) values (t.bid('Limit Co'), 'wood', 'Limit draft ' || i, 1, 'pieces');
  end loop;
end $$;
reset role;
do $$ begin perform t.eq((select count(*) from public.listings where title like 'Limit draft %'), 13::bigint, '14e verified business is exempt'); end $$;
-- An account older than 7 days is exempt.
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000d02';
select public.create_business('Old Hand Co', 'Miami', '33101');
reset role;
update public.profiles set created_at = now() - interval '8 days' where id = '00000000-0000-0000-0000-000000000d02';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000d02';
do $$ begin
  for i in 1..7 loop
    insert into public.listings (business_id, category, title, quantity, unit) values (t.bid('Old Hand Co'), 'wood', 'Old hand draft ' || i, 1, 'pieces');
  end loop;
end $$;
reset role;
do $$ begin perform t.eq((select count(*) from public.listings where title like 'Old hand draft %'), 7::bigint, '14f account older than 7 days is exempt'); end $$;

-- 14g-: delete_my_account().
set role anon; set request.jwt.claim.sub = ''; set request.jwt.claims = '{}';
select t.denied($q$ select public.delete_my_account() $q$, '14g anon cannot delete accounts');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ff'; set request.jwt.claims = '{"is_anonymous": true}';
select t.fails($q$ select public.delete_my_account() $q$, '28000', '14h anonymous sign-in cannot delete');
reset role; set request.jwt.claims = '{}';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
select t.fails($q$ select public.delete_my_account() $q$, '42501', '14i super admin cannot delete through the RPC');
reset role;

-- Gone Co: sole member, two listings, a photo row and file, a conversation with Beta Builders.
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000d03';
select public.create_business('Gone Co', 'Miami', '33101');
insert into public.listings (business_id, status, category, title, quantity, unit, not_hazardous_declared)
values (t.bid('Gone Co'), 'published', 'metal', 'Gone steel', 5, 'pieces', true),
       (t.bid('Gone Co'), 'draft', 'wood', 'Gone draft', 1, 'pieces', false);
insert into storage.objects (bucket_id, name) values ('listing-photos', t.bid('Gone Co') || '/' || t.lid('Gone steel') || '/1.jpg');
insert into public.listing_photos (listing_id, storage_path) values (t.lid('Gone steel'), t.bid('Gone Co') || '/' || t.lid('Gone steel') || '/1.jpg');
select public.start_conversation(t.lid('B steel beams'));
insert into public.messages (conversation_id, body)
select id, 'hello from Gone' from public.conversations where buyer_business_id = t.bid('Gone Co');
select t.fails($q$ select public.delete_my_account() $q$, '55000', '14j refuses while photo files remain in storage');
do $$ begin perform t.eq(t.affected($q$ delete from storage.objects where name like t.bid('Gone Co') || '/%' $q$), 1::bigint, '14k browser removes its files first'); end $$;
select public.delete_my_account();
reset role;
do $$ begin
  perform t.eq((select count(*) from auth.users where id = '00000000-0000-0000-0000-000000000d03'), 0::bigint, '14l auth user deleted');
  perform t.eq((select count(*) from public.profiles where id = '00000000-0000-0000-0000-000000000d03'), 0::bigint, '14m profile deleted');
  perform t.eq((select count(*) from public.businesses where name = 'Gone Co'), 0::bigint, '14n sole member: business deleted');
  perform t.eq((select count(*) from public.listings where title in ('Gone steel', 'Gone draft')), 0::bigint, '14o listings deleted');
  perform t.eq((select count(*) from public.listing_photos where storage_path like '%/1.jpg' and listing_id not in (select id from public.listings)), 0::bigint, '14p photo rows deleted');
  perform t.eq((select count(*) from public.messages where body = 'hello from Gone'), 0::bigint, '14q conversation with a deleted business goes with it');
  perform t.eq((select count(*) from public.audit_log where action = 'delete_account' and actor = '00000000-0000-0000-0000-000000000d03'), 1::bigint, '14r deletion is audited');
  perform t.eq((select detail ->> 'business_deleted' from public.audit_log where action = 'delete_account' order by id desc limit 1), 'true', '14s audit holds counts');
end $$;
-- The deleted user's old JWT can do nothing.
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000d03';
do $$ begin
  perform t.eq(t.n('select * from public.conversations'), 0::bigint, '14t old token sees nothing');
end $$;
select t.fails($q$ select public.delete_my_account() $q$, '28000', '14u old token cannot delete again');
reset role;

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.listings (business_id, status, category, title, quantity, unit, not_hazardous_declared)
values (t.bid('Beta Builders'), 'published', 'wood', 'Beta shared listing', 9, 'pieces', true);
reset role;
-- A member of a business that keeps other members: only their own listings go, messages are anonymized.
update public.profiles set business_id = t.bid('Beta Builders') where id = '00000000-0000-0000-0000-000000000d04';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000d02';
select public.start_conversation(t.lid('Beta shared listing'));
insert into public.messages (conversation_id, body)
select id, 'carl asks' from public.conversations where buyer_business_id = t.bid('Old Hand Co') and listing_id = t.lid('Beta shared listing');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000d04';
insert into public.listings (business_id, status, category, title, quantity, unit, not_hazardous_declared)
values (t.bid('Beta Builders'), 'published', 'wood', 'D04 own listing', 3, 'pieces', true);
insert into public.messages (conversation_id, body)
select id, 'd04 replies with phone 305 555 0111' from public.conversations where supplier_business_id = t.bid('Beta Builders') and listing_id = t.lid('Beta shared listing');
select public.delete_my_account();
reset role;
do $$ begin
  perform t.eq((select count(*) from public.listings where title = 'D04 own listing'), 0::bigint, '14v own listing deleted');
  perform t.eq((select count(*) from public.listings where title = 'Beta shared listing'), 1::bigint, '14w other members listings stay');
  perform t.eq((select count(*) from public.businesses where name = 'Beta Builders'), 1::bigint, '14x business with other members stays');
  perform t.eq((select count(*) from public.messages where body like 'd04 replies%'), 0::bigint, '14y message text removed');
  perform t.eq((select count(*) from public.messages where body = '[message removed]' and sender_id is null), 1::bigint, '14z message anonymized, not deleted');
  perform t.eq((select count(*) from public.messages where body = 'carl asks'), 1::bigint, '14za other side messages intact');
  perform t.eq((select count(*) from auth.users where id = '00000000-0000-0000-0000-000000000d04'), 0::bigint, '14zb auth user deleted');
end $$;

-- ===== 15. flag_listing_hazard() (migration 8) =====
set role anon; set request.jwt.claim.sub = ''; set request.jwt.claims = '{}';
select t.fails($q$ select public.flag_listing_hazard(gen_random_uuid(), 'x') $q$, '42501', '15a anon gets 42501');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.listings (business_id, status, category, title, quantity, unit, not_hazardous_declared)
values (t.bid('Beta Builders'), 'published', 'other', 'Beta ai flag target', 2, 'pieces', true),
       (t.bid('Beta Builders'), 'draft', 'other', 'Beta ai flag draft', 2, 'pieces', false);
do $$ begin
  perform t.eq((select status from public.listings where title = 'Beta ai flag target'), 'published', '15b starts published');
  perform public.flag_listing_hazard(t.lid('Beta ai flag target'), 'Photo shows unlabeled containers');
  perform t.eq((select status from public.listings where title = 'Beta ai flag target'), 'pending_review', '15c published goes back to review');
  perform t.eq((select hazard_flag from public.listings where title = 'Beta ai flag target'), true, '15d flag raised');
  perform public.flag_listing_hazard(t.lid('Beta ai flag draft'), repeat('x', 900));
  perform t.eq((select status from public.listings where title = 'Beta ai flag draft'), 'draft', '15e a draft stays a draft');
  perform t.eq((select hazard_flag from public.listings where title = 'Beta ai flag draft'), true, '15f draft flagged');
  -- Calling it again never clears anything.
  perform public.flag_listing_hazard(t.lid('Beta ai flag draft'), null);
  perform t.eq((select hazard_flag from public.listings where title = 'Beta ai flag draft'), true, '15g still flagged');
end $$;
select t.fails($q$ select public.flag_listing_hazard(gen_random_uuid(), 'x') $q$, '42501', '15h unknown listing gives the same 42501');
select t.denied($q$ update public.listings set hazard_flag = false where title = 'Beta ai flag draft' $q$, '15i member still cannot clear the flag');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select t.fails($q$ select public.flag_listing_hazard(t.lid('Beta ai flag target'), 'not mine') $q$, '42501', '15j another business is denied');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ff'; set request.jwt.claims = '{"is_anonymous": true}';
select t.fails($q$ select public.flag_listing_hazard(t.lid('Beta ai flag target'), 'x') $q$, '28000', '15k anonymous sign-in cannot flag');
reset role; set request.jwt.claims = '{}';
do $$ begin
  perform t.eq((select count(*) from public.audit_log where action = 'ai_hazard' and target = t.lid('Beta ai flag target')::text), 1::bigint, '15l audited');
  perform t.eq((select max(char_length(detail ->> 'reason')) from public.audit_log where action = 'ai_hazard'), 500, '15m reason capped at 500 chars');
end $$;
-- 15o-t: one audit row per listing, status rules for every status.
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ declare i int; begin
  for i in 1..5 loop perform public.flag_listing_hazard(t.lid('Beta ai flag draft'), 'again ' || i); end loop;
end $$;
reset role;
do $$ begin perform t.eq((select count(*) from public.audit_log where action = 'ai_hazard' and target = t.lid('Beta ai flag draft')::text), 1::bigint, '15o five calls write one audit row'); end $$;
insert into public.listings (business_id, status, category, title, quantity, unit, not_hazardous_declared) values
  (t.bid('Beta Builders'), 'pending_review', 'other', 'Beta st pending', 1, 'pieces', true),
  (t.bid('Beta Builders'), 'rejected', 'other', 'Beta st rejected', 1, 'pieces', true),
  (t.bid('Beta Builders'), 'sold', 'other', 'Beta st sold', 1, 'pieces', true),
  (t.bid('Beta Builders'), 'expired', 'other', 'Beta st expired', 1, 'pieces', true);
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ declare r record; begin
  for r in select title, status from public.listings where title like 'Beta st %' loop
    perform public.flag_listing_hazard(t.lid(r.title), 'status test');
    perform t.eq((select status from public.listings where title = r.title), r.status, '15p status kept: ' || r.status);
    perform t.eq((select hazard_flag from public.listings where title = r.title), true, '15q flag raised: ' || r.status);
  end loop;
end $$;
reset role;
-- A denied call by another business wrote no audit row and changed nothing.
do $$ begin
  perform t.eq((select count(*) from public.audit_log where action = 'ai_hazard' and detail ->> 'reason' = 'not mine'), 0::bigint, '15r denied call writes no audit row');
  perform t.eq((select status from public.listings where title = 'Beta ai flag target'), 'pending_review', '15s denied call changed nothing');
  perform t.eq(has_function_privilege('anon', 'public.flag_listing_hazard(uuid, text)', 'EXECUTE'), false, '15t anon has no execute');
  perform t.eq(has_function_privilege('public', 'public.delete_my_account()', 'EXECUTE'), false, '15u delete_my_account: public revoked');
  perform t.eq(has_function_privilege('anon', 'public.delete_my_account()', 'EXECUTE'), false, '15v delete_my_account: anon revoked');
  perform t.eq(has_function_privilege('anon', 'public.listings_limit_new_accounts()', 'EXECUTE') or has_function_privilege('authenticated', 'public.listings_limit_new_accounts()', 'EXECUTE'), false, '15w limit trigger fn not executable by clients');
end $$;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
-- The audit log is still super admin only; the reason is read there by the review page.
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin perform t.eq(t.n($q$ select * from public.audit_log where action = 'ai_hazard' $q$), 0::bigint, '15n member cannot read the audit log'); end $$;
reset role;

-- ===== 16. Review fixes (migration 9) =====
-- 16a-d: whitespace normalization in the hazard prescreen.
do $$ begin
  perform t.eq(public.listing_text_needs_review(E'spray\ncan of paint'), true, '16a newline inside a keyword');
  perform t.eq(public.listing_text_needs_review('used  oil'), true, '16b double space inside a keyword');
  perform t.eq(public.listing_text_needs_review(E'used\t \r\n oil'), true, '16c mixed whitespace');
  perform t.eq(public.listing_text_needs_review('used oil'), true, '16d single space still works');
  perform t.eq(public.listing_text_needs_review('clean wood pallets'), false, '16e clean text passes');
  perform t.eq(public.listing_text_needs_review(null), false, '16f null passes');
  perform t.eq(public.listing_text_needs_review('sprayed cannon'), false, '16g no false match inside words');
end $$;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.listings (business_id, status, category, title, quantity, unit, not_hazardous_declared)
values (t.bid('Beta Builders'), 'published', 'other', E'Cleaning spray\ncan lot', 1, 'pieces', true);
do $$ begin perform t.eq((select status from public.listings where title like 'Cleaning spray%'), 'pending_review', '16h trigger catches a multi-line keyword'); end $$;
reset role;

-- 16i-n: report abuse. Beta publishes 11 listings (inserted by the owner role); user d02 (Old Hand Co) reports.
insert into public.listings (business_id, status, category, title, quantity, unit, not_hazardous_declared)
select t.bid('Beta Builders'), 'published', 'wood', 'Rep target ' || g, 1, 'pieces', true from generate_series(1, 11) g;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.fails($q$ insert into public.listing_reports (listing_id, reason) values (t.lid('Rep target 1'), 'spam') $q$, '42501', '16i cannot report your own business listing');
do $$ begin perform t.eq(t.n('select * from public.listing_reports where listing_id = t.lid(''Rep target 1'')'), 0::bigint, '16j nothing was inserted'); end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000d02';
do $$ declare i int; begin
  for i in 1..10 loop
    insert into public.listing_reports (listing_id, reason) values (t.lid('Rep target ' || i), 'spam');
  end loop;
end $$;
select t.fails($q$ insert into public.listing_reports (listing_id, reason) values (t.lid('Rep target 11'), 'spam') $q$, '54000', '16k eleventh report in a day is refused');
do $$ begin
  begin
    insert into public.listing_reports (listing_id, reason) values (t.lid('Rep target 11'), 'spam');
  exception when sqlstate '54000' then
    perform t.eq(left(sqlerrm, 18), 'report_limit_daily', '16l error message prefix for the UI');
  end;
end $$;
reset role;
-- Reports older than a day stop counting.
update public.listing_reports set created_at = now() - interval '2 days' where reporter_id = '00000000-0000-0000-0000-000000000d02';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000d02';
insert into public.listing_reports (listing_id, reason) values (t.lid('Rep target 11'), 'spam');
reset role;
do $$ begin perform t.eq((select count(*) from public.listing_reports where listing_id = t.lid('Rep target 11')), 1::bigint, '16m rolling 24 hours'); end $$;

-- 16n-t: my_listing_review_notes().
set role anon; set request.jwt.claim.sub = ''; set request.jwt.claims = '{}';
select t.fails($q$ select * from public.my_listing_review_notes() $q$, '42501', '16n anon cannot call it');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ff'; set request.jwt.claims = '{"is_anonymous": true}';
select t.fails($q$ select * from public.my_listing_review_notes() $q$, '28000', '16o anonymous sign-in refused');
reset role; set request.jwt.claims = '{}';
-- Admin rejects, then (after the listing is queued again) publishes: the latest decision wins.
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
select public.review_listing(t.lid('Beta st pending'), 'reject', 'Needs a clearer photo');
select public.review_listing(t.lid('Beta ai flag target'), 'publish', 'Looks fine');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  perform t.eq((select decision from public.my_listing_review_notes() where listing_id = t.lid('Beta st pending')), 'reject', '16p supplier sees the rejection');
  perform t.eq((select note from public.my_listing_review_notes() where listing_id = t.lid('Beta st pending')), 'Needs a clearer photo', '16q supplier sees the note');
  perform t.eq((select decision from public.my_listing_review_notes() where listing_id = t.lid('Beta ai flag target')), 'publish', '16r publish decision listed');
  perform t.eq((select count(*) from public.my_listing_review_notes() where decision not in ('publish', 'reject')), 0::bigint, '16s only review decisions are returned');
end $$;
reset role;
update public.listings set status = 'pending_review' where title = 'Beta st pending';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
select public.review_listing(t.lid('Beta st pending'), 'publish', 'Photo replaced');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  perform t.eq((select count(*) from public.my_listing_review_notes() where listing_id = t.lid('Beta st pending')), 1::bigint, '16t one row per listing');
  perform t.eq((select note from public.my_listing_review_notes() where listing_id = t.lid('Beta st pending')), 'Photo replaced', '16u the latest decision wins');
  perform t.eq((select count(*) from public.my_listing_review_notes() where listing_id = t.lid('Beta ai flag draft')), 0::bigint, '16v ai_hazard audit rows are not exposed');
end $$;
reset role;
-- Another business sees none of Beta's decisions.
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin perform t.eq((select count(*) from public.my_listing_review_notes()), 0::bigint, '16w other business sees no decisions'); end $$;
reset role;
do $$ begin
  perform t.eq(has_function_privilege('anon', 'public.my_listing_review_notes()', 'EXECUTE'), false, '16x anon no execute');
  perform t.eq(has_function_privilege('public', 'public.my_listing_review_notes()', 'EXECUTE'), false, '16y public no execute');
  perform t.eq(has_function_privilege('authenticated', 'public.my_listing_review_notes()', 'EXECUTE'), true, '16z authenticated can execute');
end $$;

-- ===== 17. A member sets their own business location (lat, lon) after a ZIP lookup =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  perform t.eq(t.affected($q$ update public.businesses set lat = 25.8195, lon = -80.3553 where name = 'Coastal Reuse' $q$), 1::bigint, '17a member sets own lat and lon');
  perform t.eq(t.affected($q$ update public.businesses set lat = 1, lon = 1 where name = 'Beta Builders' $q$), 0::bigint, '17b cannot set another business location');
end $$;
select t.fails($q$ update public.businesses set lat = 95 where name = 'Coastal Reuse' $q$, '23514', '17c latitude out of range is rejected');
reset role;
do $$ begin perform t.eq((select lat from public.businesses where name = 'Coastal Reuse'), 25.8195::double precision, '17d location saved'); end $$;

-- ===== 18. Prescreen whitespace list (migration 10) =====
do $$ declare c int; begin
  foreach c in array array[9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8195, 8202, 8232, 8233, 8239, 8287, 12288, 65279] loop
    perform t.eq(public.listing_text_needs_review('spray' || chr(c) || 'can'), true, '18a spray can split by U+' || to_hex(c));
    perform t.eq(public.listing_text_needs_review('used' || chr(c) || chr(c) || 'oil'), true, '18b used oil, doubled U+' || to_hex(c));
  end loop;
  -- The letter v must not be treated as whitespace (E'\v' would be 'v').
  perform t.eq(public.listing_text_needs_review('solvent'), true, '18c solvent still matches (v is not whitespace)');
  perform t.eq(public.listing_text_needs_review('valve covers'), false, '18d valve covers pass');
  perform t.eq(public.listing_text_needs_review('spray' || chr(8203) || 'can'), false, '18e zero width space (U+200B) is not in the list');
end $$;

-- ===== 19. Every column the sell page writes is updatable by a member on their own listing =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into public.listings (business_id, category, title, quantity, unit) values (t.bid('Coastal Reuse'), 'other', 'Untitled draft', 1, 'each');
do $$ begin
  perform t.eq(t.affected($q$ update public.listings set category = 'wood', subtype = 'pallets', title = 'Coastal sell page draft',
      description = 'Clean pallets', condition = 'used', quantity = 20, unit = 'pallets', weight_lbs = 900, price = 4.5,
      price_unit = 'per pallet', warm_material = 'Dimensional Lumber', ai_confidence = 0.8, not_hazardous_declared = true,
      lat = 25.8, lon = -80.3, pickup_from = current_date, expires_at = now() + interval '30 days'
      where title = 'Untitled draft' and business_id = t.bid('Coastal Reuse') $q$), 1::bigint, '19a member updates every sell-page column');
  perform t.eq((select price_unit from public.listings where title = 'Coastal sell page draft'), 'per pallet', '19b price_unit saved');
  perform t.eq((select not_hazardous_declared from public.listings where title = 'Coastal sell page draft'), true, '19c declaration saved');
end $$;
select t.denied($q$ update public.listings set updated_at = now() - interval '1 year' where title = 'Coastal sell page draft' $q$, '19d updated_at is not writable');
select t.denied($q$ update public.listings set created_by = null where title = 'Coastal sell page draft' $q$, '19e created_by is not writable');
reset role;

-- ===== 20. Security review fixes (migration 11) =====
-- Setup as the owner: four published/draft listings for Beta Builders.
insert into public.listings (business_id, status, category, title, quantity, unit, not_hazardous_declared, hazard_flag) values
  (t.bid('Beta Builders'), 'published', 'wood', 'Photo approved flagged', 1, 'pieces', true, true),
  (t.bid('Beta Builders'), 'published', 'wood', 'Photo approved clean', 1, 'pieces', true, false),
  (t.bid('Beta Builders'), 'published', 'wood', 'Photo never reviewed', 1, 'pieces', true, false),
  (t.bid('Beta Builders'), 'draft', 'wood', 'Photo draft', 1, 'pieces', false, false),
  (t.bid('Beta Builders'), 'sold', 'wood', 'Photo sold', 1, 'pieces', true, false);
insert into public.audit_log (actor, action, target)
select '00000000-0000-0000-0000-0000000000ad', 'review_publish', id::text from public.listings
 where title in ('Photo approved flagged', 'Photo approved clean');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.listing_photos (listing_id, storage_path)
select id, t.bid('Beta Builders') || '/' || id || '/new.jpg' from public.listings where title like 'Photo %';
reset role;
do $$ begin
  perform t.eq((select status from public.listings where title = 'Photo approved flagged'), 'pending_review', '20a photo on an approved flagged listing re-queues it');
  perform t.eq((select status from public.listings where title = 'Photo approved clean'), 'pending_review', '20b photo on a reviewed listing re-queues it');
  perform t.eq((select status from public.listings where title = 'Photo never reviewed'), 'published', '20c clean never-reviewed listing stays published');
  perform t.eq((select status from public.listings where title = 'Photo draft'), 'draft', '20d draft unchanged');
  perform t.eq((select status from public.listings where title = 'Photo sold'), 'sold', '20e other statuses unchanged');
  perform t.eq(has_function_privilege('authenticated', 'public.listing_photos_after_insert()', 'EXECUTE'), false, '20f trigger function not executable by clients');
end $$;

-- geocode usage kind
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  perform t.eq(public.bump_ai_usage('geocode'), 1, '20g bump_ai_usage geocode counts');
  perform t.eq(public.bump_ai_usage('geocode'), 2, '20h and again');
end $$;
select t.fails($q$ select public.bump_ai_usage('nonsense') $q$, '23514', '20i unknown kind still rejected');

-- geocode bounds
do $$ begin
  perform t.eq((select lat from public.cache_geocode('test place miami', 25.77, -80.19, 'Miami')), 25.77::double precision, '20j in-bounds point is cached');
  perform t.eq((select lat from public.cache_geocode('test place anchorage', 61.2, -149.9, 'Anchorage')), 61.2::double precision, '20k Alaska is in bounds');
  perform t.eq((select lat from public.cache_geocode('test place honolulu', 21.3, -157.8, 'Honolulu')), 21.3::double precision, '20l Hawaii is in bounds');
end $$;
select t.fails($q$ select public.cache_geocode('test place london', 51.5, -0.12, 'London') $q$, '22023', '20m London is out of bounds');
select t.fails($q$ select public.cache_geocode('test place south', 17.9, -80, 'x') $q$, '22023', '20n latitude below 18');
select t.fails($q$ select public.cache_geocode('test place north', 72.1, -100, 'x') $q$, '22023', '20o latitude above 72');
select t.fails($q$ select public.cache_geocode('test place east', 30, -65.9, 'x') $q$, '22023', '20p longitude above -66');
do $$ begin
  begin
    perform public.cache_geocode('test place paris', 48.8, 2.3, 'Paris');
  exception when sqlstate '22023' then
    perform t.eq(left(sqlerrm, 21), 'geocode_out_of_bounds', '20q error message prefix for the UI');
  end;
end $$;
reset role;
do $$ begin perform t.eq((select count(*) from public.geocode_cache where query like 'test place %' and query in ('test place london', 'test place paris')), 0::bigint, '20r out-of-bounds rows are not stored'); end $$;
set role anon; set request.jwt.claim.sub = ''; set request.jwt.claims = '{}';
select t.denied($q$ select public.cache_geocode('anon place', 25, -80, 'x') $q$, '20s anon cannot cache');
reset role;

-- contact email
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select t.fails($q$ update public.business_contacts set email = 'a?b@x.com' where business_id = t.bid('Coastal Reuse') $q$, '23514', '20t email with ?');
select t.fails($q$ update public.business_contacts set email = 'a&b@x.com' where business_id = t.bid('Coastal Reuse') $q$, '23514', '20u email with &');
select t.fails($q$ update public.business_contacts set email = 'a<b>@x.com' where business_id = t.bid('Coastal Reuse') $q$, '23514', '20v email with <>');
select t.fails($q$ update public.business_contacts set email = 'a@b@c.com' where business_id = t.bid('Coastal Reuse') $q$, '23514', '20w two @');
select t.fails($q$ update public.business_contacts set email = 'a b@x.com' where business_id = t.bid('Coastal Reuse') $q$, '23514', '20x space');
do $$ begin perform t.eq(t.affected($q$ update public.business_contacts set email = 'sales+demo@coastal.test' where business_id = t.bid('Coastal Reuse') $q$), 1::bigint, '20y a normal email is accepted'); end $$;
reset role;
do $$ begin
  perform t.eq((select convalidated from pg_constraint where conname = 'business_contacts_email_safe'), false, '20z the check is NOT VALID (old rows not scanned)');
  perform t.eq((select count(*) from pg_indexes where indexname = 'audit_log_action_target_idx'), 1::bigint, '20za audit_log (action, target) index exists');
end $$;

select 'ALL DB TESTS PASSED' as result;
