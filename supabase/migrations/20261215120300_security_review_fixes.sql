-- Circlo migration 11: fixes from the security review.
--   1. A photo added to a published listing that was flagged or ever reviewed re-queues it for review.
--   2. ai_usage accepts the kind 'geocode' (bump_ai_usage('geocode') counts geocode calls).
--   3. cache_geocode() rejects coordinates outside the US.
--   4. business_contacts.email may not contain ? & < > (new and changed rows; old rows are not scanned).
--   5. Index for audit_log lookups by (action, target).

-- ---------- 1. photo re-review ----------
-- Without this a supplier could get a listing approved with a harmless photo and then add another one.
-- Security definer so it can read audit_log; it only ever moves 'published' to 'pending_review'.
-- Drafts, listings never flagged or reviewed, and every other status are left alone.
create function public.listing_photos_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.listings l
     set status = 'pending_review'
   where l.id = new.listing_id
     and l.status = 'published'
     and (l.hazard_flag
          or exists (select 1 from public.audit_log a
                      where a.action = 'review_publish' and a.target = l.id::text));
  return new;
end $$;

create trigger listing_photos_after_insert
  after insert on public.listing_photos
  for each row execute function public.listing_photos_after_insert();

revoke execute on function public.listing_photos_after_insert() from public, anon, authenticated;

-- ---------- 2. geocode usage counter ----------
alter table public.ai_usage drop constraint ai_usage_kind_check;
alter table public.ai_usage add constraint ai_usage_kind_check
  check (kind in ('identify', 'agent_chat', 'agent_propose', 'geocode'));

-- ---------- 3. geocode bounds (Circlo serves the United States) ----------
-- Same signature, so the grants from migration 5 stay (create or replace keeps them).
-- Error contract for the UI: SQLSTATE 22023, message starts with 'geocode_out_of_bounds'.
create or replace function public.cache_geocode(p_query text, p_lat double precision, p_lon double precision, p_label text)
returns public.geocode_cache
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.geocode_cache;
begin
  if not public.is_permanent_user() then
    raise exception 'sign in required' using errcode = '28000';
  end if;
  if p_lat is null or p_lon is null or p_lat not between 18 and 72 or p_lon not between -180 and -66 then
    raise exception 'geocode_out_of_bounds: coordinates are outside the United States' using errcode = '22023';
  end if;
  insert into public.geocode_cache (query, lat, lon, label)
  values (lower(btrim(p_query)), p_lat, p_lon, left(p_label, 200))
  on conflict (query) do nothing;
  select * into v_row from public.geocode_cache where query = lower(btrim(p_query));
  return v_row;
end $$;

-- ---------- 4. contact email format ----------
-- One '@', no whitespace, no ? & < >. NOT VALID: existing rows are not checked, new and changed rows are.
-- The demo seed passes it (tests/db/seed.test.sql checks every seeded row against the same pattern).
alter table public.business_contacts add constraint business_contacts_email_safe
  check (email is null or email ~ '^[^@[:space:]?&<>]+@[^@[:space:]?&<>]+$') not valid;

-- ---------- 5. audit_log lookups ----------
create index audit_log_action_target_idx on public.audit_log (action, target);
