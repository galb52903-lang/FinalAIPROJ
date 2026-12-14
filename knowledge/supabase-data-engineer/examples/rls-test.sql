-- RLS tests for 0001_profiles_listings.sql. Each check raises an exception if it fails.
-- Run: see run-rls-test.sh
\set ON_ERROR_STOP on

-- Seed as the table owner (bypasses RLS).
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-0000000000ad');
insert into public.businesses (id, name, city) values
  ('10000000-0000-0000-0000-00000000000a', 'Acme Pallets', 'Miami'),
  ('10000000-0000-0000-0000-00000000000b', 'Beta Builders', 'Hialeah');
insert into public.profiles (id, role, business_id) values
  ('00000000-0000-0000-0000-00000000000a', 'user', '10000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-00000000000b', 'user', '10000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-0000000000ad', 'super_admin', null);
insert into public.listings (business_id, status, category, title, quantity, unit) values
  ('10000000-0000-0000-0000-00000000000a', 'published', 'wood', 'Pallets', 40, 'pieces'),
  ('10000000-0000-0000-0000-00000000000a', 'draft', 'wood', 'Secret draft', 1, 'pieces'),
  ('10000000-0000-0000-0000-00000000000b', 'pending_review', 'other', 'Drums', 4, 'pieces');

-- 1. Anonymous visitors see only published listings.
set role anon;
do $$ begin
  if (select count(*) from public.listings) <> 1 then raise exception 'FAIL 1: anon sees % listings', (select count(*) from public.listings); end if;
end $$;
reset role;

-- 2. User A sees published + own draft, not B's pending listing.
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  if (select count(*) from public.listings) <> 2 then raise exception 'FAIL 2: user A sees %', (select count(*) from public.listings); end if;
end $$;

-- 3. User A cannot make themselves super_admin (no column grant on role).
do $$ begin
  begin
    update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000000a';
    raise exception 'FAIL 3: role update allowed';
  exception when insufficient_privilege then null; end;
end $$;

-- 4. User A cannot publish a hazard-flagged listing.
do $$ begin
  begin
    insert into public.listings (business_id, status, category, title, hazard_flag, quantity, unit)
    values ('10000000-0000-0000-0000-00000000000a', 'published', 'other', 'Solvent', true, 1, 'pieces');
    raise exception 'FAIL 4: hazard published';
  exception when insufficient_privilege then null; end;
end $$;

-- 5. User A cannot create a listing for business B.
do $$ begin
  begin
    insert into public.listings (business_id, category, title, quantity, unit)
    values ('10000000-0000-0000-0000-00000000000b', 'wood', 'Fake', 1, 'pieces');
    raise exception 'FAIL 5: cross-business insert';
  exception when insufficient_privilege then null; end;
end $$;

-- 6. Storage: own folder allowed, other business's folder denied.
insert into storage.objects (bucket_id, name) values ('listing-photos', '10000000-0000-0000-0000-00000000000a/l1/photo.jpg');
do $$ begin
  begin
    insert into storage.objects (bucket_id, name) values ('listing-photos', '10000000-0000-0000-0000-00000000000b/l9/photo.jpg');
    raise exception 'FAIL 6: upload into another business folder';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 7. The super admin can publish B's pending listing after review.
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ad';
do $$ begin
  update public.listings set status = 'published' where title = 'Drums';
  if not found then raise exception 'FAIL 7: admin could not publish'; end if;
end $$;
reset role;

-- 8. ai_usage (decision 0010): written only through bump_ai_usage, own row only, no direct writes.
set role anon;
do $$ begin
  begin
    perform public.bump_ai_usage('identify');
    raise exception 'FAIL 8a: anon called bump_ai_usage';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  if public.bump_ai_usage('identify') <> 1 then raise exception 'FAIL 8b: first bump is not 1'; end if;
  if public.bump_ai_usage('identify') <> 2 then raise exception 'FAIL 8c: second bump is not 2'; end if;
  begin
    insert into public.ai_usage (user_id, day, kind, count) values ('00000000-0000-0000-0000-00000000000a', current_date, 'identify', 0);
    raise exception 'FAIL 8d: direct insert into ai_usage allowed';
  exception when insufficient_privilege then null; end;
  begin
    update public.ai_usage set count = 0;
    raise exception 'FAIL 8e: direct update of ai_usage allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform public.bump_ai_usage('free_spend');
    raise exception 'FAIL 8f: unknown kind accepted';
  exception when check_violation then null; end;
end $$;
reset role;

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  if public.bump_ai_usage('identify') <> 1 then raise exception 'FAIL 8g: user B shares user A count'; end if;
  if (select count(*) from public.ai_usage) <> 1 then raise exception 'FAIL 8h: user B sees % usage rows', (select count(*) from public.ai_usage); end if;
end $$;
reset role;

select 'ALL RLS TESTS PASSED' as result;
