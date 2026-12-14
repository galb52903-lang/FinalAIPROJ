-- Checks supabase/seed.sql after it has been applied (twice, to prove idempotence). Run by run-db-tests.sh.
\set ON_ERROR_STOP on
do $$ begin
  if (select count(*) from public.listings where id::text like 'de000000-%') <> 12 then raise exception 'FAIL S1: expected 12 demo listings'; end if;
  if (select count(*) from public.businesses where id::text like 'de000000-%') <> 6 then raise exception 'FAIL S2: expected 6 demo businesses'; end if;
  if (select count(*) from public.needs where id::text like 'de000000-%') <> 2 then raise exception 'FAIL S3: expected 2 demo needs'; end if;
  if exists (select 1 from public.listings where id::text like 'de000000-%'
              and (status <> 'published' or hazard_flag or title not like '[DEMO] %' or lat is null or lon is null
                   or price is null or not not_hazardous_declared or created_by is not null)) then
    raise exception 'FAIL S4: a demo listing is flagged, unpublished, unmarked or missing data';
  end if;
  if exists (select 1 from public.businesses where id::text like 'de000000-%' and (name not like 'Demo %' or lat is null or lon is null)) then
    raise exception 'FAIL S5: a demo business is unmarked or has no coordinates';
  end if;
  if (select count(distinct warm_material) from public.listings where id::text like 'de000000-%') < 8 then
    raise exception 'FAIL S6: demo listings should cover the main materials';
  end if;
  if exists (select 1 from public.profiles p join public.businesses b on b.id = p.business_id where b.id::text like 'de000000-%') then
    raise exception 'FAIL S7: the seed must not link profiles';
  end if;
  if (select count(*) from public.geocode_cache where label like '%(demo)') < 10 then raise exception 'FAIL S10: demo ZIPs missing in geocode_cache'; end if;
  if exists (select 1 from public.business_contacts where business_id::text like 'de000000-%'
              and email !~ '^[^@[:space:]?&<>]+@[^@[:space:]?&<>]+$') then
    raise exception 'FAIL S12: a seeded contact email fails business_contacts_email_safe';
  end if;
end $$;
set role anon; set request.jwt.claim.sub = ''; set request.jwt.claims = '{}';
do $$ begin
  if (select count(*) from public.listings where id::text like 'de000000-%') <> 12 then raise exception 'FAIL S8: anon cannot read demo listings'; end if;
  if (select count(*) from public.businesses where id::text like 'de000000-%') <> 6 then raise exception 'FAIL S9: anon cannot read demo businesses'; end if;
  if (select count(*) from public.geocode_cache where query = '33127') <> 1 then raise exception 'FAIL S11: anon cannot read cached ZIPs'; end if;
end $$;
reset role;
select 'SEED TESTS PASSED' as result;
