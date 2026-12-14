-- Circlo migration 2 of 5: listings, listing_photos, needs, listing_reports and the review queue.
-- Rules: anyone reads published listings (decision 0003); members of a business manage only their own
-- business's listings; hazard-flagged listings wait for super_admin review (decision 0004).

-- ---------- tables ----------
create table public.listings (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  status text not null default 'draft'
    check (status in ('draft', 'pending_review', 'published', 'rejected', 'sold', 'expired')),
  category text not null check (char_length(category) <= 40),
  subtype text check (char_length(subtype) <= 60),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  description text check (char_length(description) <= 4000),
  condition text check (char_length(condition) <= 40),
  quantity numeric not null check (quantity > 0),
  unit text not null check (char_length(unit) <= 20),
  weight_lbs numeric check (weight_lbs >= 0),
  price numeric check (price >= 0),
  price_unit text check (char_length(price_unit) <= 20),
  warm_material text check (char_length(warm_material) <= 80),
  ai_confidence numeric check (ai_confidence between 0 and 1),
  hazard_flag boolean not null default false,
  not_hazardous_declared boolean not null default false,   -- the required checkbox (docs/06)
  lat double precision check (lat between -90 and 90),
  lon double precision check (lon between -180 and 180),
  pickup_from date,
  expires_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Only drafts may skip the declaration.
  check (status = 'draft' or not_hazardous_declared)
);
create index listings_status_category_idx on public.listings (status, category);
create index listings_business_id_idx on public.listings (business_id);

create table public.listing_photos (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete cascade,
  storage_path text not null unique check (char_length(storage_path) <= 300),
  position smallint not null default 0 check (position between 0 and 9),
  created_at timestamptz not null default now()
);
create index listing_photos_listing_id_idx on public.listing_photos (listing_id);

create table public.needs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  category text not null check (char_length(category) <= 40),
  subtype text check (char_length(subtype) <= 60),
  qty_min numeric check (qty_min >= 0),
  qty_max numeric check (qty_max >= 0),
  unit text check (char_length(unit) <= 20),
  max_distance_mi numeric check (max_distance_mi between 0 and 500),
  budget numeric check (budget >= 0),
  wanted_by date,
  created_at timestamptz not null default now()
);
create index needs_business_id_idx on public.needs (business_id);

create table public.listing_reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete cascade,
  reporter_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  reason text not null check (reason in ('hazardous', 'prohibited', 'fake', 'spam', 'other')),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (listing_id, reporter_id)
);

-- ---------- hazard prescreen and status rules (trigger) ----------
-- The keyword list mirrors knowledge/trust-safety-expert/examples/prescreen.mjs. It can only RAISE the
-- hazard flag, never clear it. A test compares the two lists (tests/db/prescreen-sync.test.mjs).
create function public.listing_text_needs_review(p_text text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(lower(p_text), '') ~ (
    '(^|[^a-z0-9])('
    || 'solvent|thinner|acetone|chemical|acid|caustic|bleach'
    || '|drum|drums|tote of|unknown liquid|barrel'
    || '|battery|batteries|lithium|lead-acid'
    || '|fluorescent|mercury|cfl|thermostat'
    || '|aerosol|spray can'
    || '|pesticide|herbicide|insecticide'
    || '|asbestos|vermiculite|9x9 tile|popcorn ceiling'
    || '|lead paint|creosote|railroad tie|cca treated'
    || '|oily|used oil|contaminated|sludge'
    || '|medical waste|sharps|syringe'
    || '|monitor|crt|circuit board|e-waste'
    || ')s?([^a-z0-9]|$)')
$$;

-- Runs for every insert and update. Inside security definer RPCs (review_listing, the report trigger)
-- current_user is the owner, so only direct client writes (anon/authenticated) are constrained here.
create function public.listings_before_write() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_user_write boolean := current_user in ('anon', 'authenticated');
begin
  new.updated_at := now();
  if public.listing_text_needs_review(concat_ws(' ', new.category, new.subtype, new.title, new.description)) then
    new.hazard_flag := true;
  end if;
  if v_user_write then
    if tg_op = 'UPDATE' then
      new.created_by := old.created_by;
      new.created_at := old.created_at;
      if old.hazard_flag then new.hazard_flag := true; end if;   -- members can never clear the flag
    else
      new.created_by := (select auth.uid());
    end if;
    -- Only a super admin rejects.
    if new.status = 'rejected' and (tg_op = 'INSERT' or old.status <> 'rejected') then
      raise exception 'only a reviewer can reject a listing' using errcode = '42501';
    end if;
    -- A member's "publish" becomes "waiting for review" when the listing is flagged, or when it is
    -- (or was) in the review queue (decision 0004). Editing an approved flagged listing re-queues it.
    if new.status = 'published'
       and (new.hazard_flag or (tg_op = 'UPDATE' and old.status in ('pending_review', 'rejected'))) then
      new.status := 'pending_review';
    end if;
  end if;
  return new;
end $$;

create trigger listings_before_write
  before insert or update on public.listings
  for each row execute function public.listings_before_write();

-- Three reports from different users hide a published listing until it is reviewed (docs/06).
create function public.listing_reports_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.listing_reports where listing_id = new.listing_id) >= 3 then
    update public.listings set status = 'pending_review' where id = new.listing_id and status = 'published';
  end if;
  return new;
end $$;

create trigger listing_reports_after_insert
  after insert on public.listing_reports
  for each row execute function public.listing_reports_after_insert();

-- ---------- review queue RPC (super_admin only, logged) ----------
create function public.review_listing(p_listing_id uuid, p_decision text, p_note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  if not public.is_super_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_decision not in ('publish', 'reject') then
    raise exception 'decision must be publish or reject' using errcode = '22023';
  end if;
  update public.listings
     set status = case p_decision when 'publish' then 'published' else 'rejected' end
   where id = p_listing_id and status = 'pending_review'
  returning status into v_status;
  if v_status is null then
    raise exception 'listing is not waiting for review' using errcode = 'P0002';
  end if;
  perform public.write_audit('review_' || p_decision, p_listing_id::text,
                             jsonb_build_object('note', left(p_note, 500)));
  return v_status;
end $$;

-- ---------- grants ----------
revoke all on public.listings, public.listing_photos, public.needs, public.listing_reports from anon, authenticated;
revoke execute on function public.listing_text_needs_review(text), public.listings_before_write(),
  public.listing_reports_after_insert(), public.review_listing(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.review_listing(uuid, text, text) to authenticated;
grant execute on function public.listing_text_needs_review(text) to authenticated;

grant select on public.listings to anon, authenticated;
grant insert (business_id, status, category, subtype, title, description, condition, quantity, unit,
              weight_lbs, price, price_unit, warm_material, ai_confidence, hazard_flag,
              not_hazardous_declared, lat, lon, pickup_from, expires_at)
  on public.listings to authenticated;
-- No update grant on business_id, hazard_flag, created_by or created_at.
grant update (status, category, subtype, title, description, condition, quantity, unit, weight_lbs,
              price, price_unit, warm_material, ai_confidence, not_hazardous_declared, lat, lon,
              pickup_from, expires_at)
  on public.listings to authenticated;
grant delete on public.listings to authenticated;

grant select on public.listing_photos to anon, authenticated;
grant insert (listing_id, storage_path, position), delete on public.listing_photos to authenticated;
grant update (position) on public.listing_photos to authenticated;

grant select, delete on public.needs to authenticated;
grant insert (business_id, category, subtype, qty_min, qty_max, unit, max_distance_mi, budget, wanted_by),
      update (category, subtype, qty_min, qty_max, unit, max_distance_mi, budget, wanted_by)
  on public.needs to authenticated;

grant select on public.listing_reports to authenticated;
grant insert (listing_id, reason, note) on public.listing_reports to authenticated;

-- ---------- RLS ----------
alter table public.listings enable row level security;
alter table public.listing_photos enable row level security;
alter table public.needs enable row level security;
alter table public.listing_reports enable row level security;

create policy "anyone reads published listings" on public.listings
  for select to anon, authenticated using (status = 'published');
create policy "members read own listings" on public.listings
  for select to authenticated using (business_id = (select public.my_business_id()));
-- The review queue needs this: an UPDATE or a review only reaches rows the caller can SELECT.
create policy "admins read all listings" on public.listings
  for select to authenticated using ((select public.is_super_admin()));
create policy "members insert own listings" on public.listings
  for insert to authenticated with check (
    business_id = (select public.my_business_id())
    and (select public.is_permanent_user())
    and (status <> 'published' or not hazard_flag));
create policy "members update own listings" on public.listings
  for update to authenticated
  using (business_id = (select public.my_business_id()))
  with check (business_id = (select public.my_business_id()) and (status <> 'published' or not hazard_flag));
create policy "members delete own listings" on public.listings
  for delete to authenticated using (business_id = (select public.my_business_id()));
-- No admin update policy: super admins change status only through review_listing(), which is logged.

-- Photos follow the parent listing: the sub-select runs under the caller's own listings policies.
create policy "photos of visible listings" on public.listing_photos
  for select to anon, authenticated using (exists (select 1 from public.listings l where l.id = listing_id));
create policy "members add photos to own listings" on public.listing_photos
  for insert to authenticated with check (
    exists (select 1 from public.listings l
             where l.id = listing_id and l.business_id = (select public.my_business_id()))
    and storage_path like (select public.my_business_id())::text || '/' || listing_id::text || '/%');
create policy "members reorder own photos" on public.listing_photos
  for update to authenticated
  using (exists (select 1 from public.listings l where l.id = listing_id and l.business_id = (select public.my_business_id())))
  with check (exists (select 1 from public.listings l where l.id = listing_id and l.business_id = (select public.my_business_id())));
create policy "members delete own photos" on public.listing_photos
  for delete to authenticated
  using (exists (select 1 from public.listings l where l.id = listing_id and l.business_id = (select public.my_business_id())));

create policy "members manage own needs (select)" on public.needs
  for select to authenticated using (business_id = (select public.my_business_id()));
create policy "members manage own needs (insert)" on public.needs
  for insert to authenticated with check (business_id = (select public.my_business_id()));
create policy "members manage own needs (update)" on public.needs
  for update to authenticated
  using (business_id = (select public.my_business_id()))
  with check (business_id = (select public.my_business_id()));
create policy "members manage own needs (delete)" on public.needs
  for delete to authenticated using (business_id = (select public.my_business_id()));

create policy "report a published listing" on public.listing_reports
  for insert to authenticated with check (
    reporter_id = (select auth.uid())
    and (select public.is_permanent_user())
    and exists (select 1 from public.listings l where l.id = listing_id and l.status = 'published'));
create policy "read own reports" on public.listing_reports
  for select to authenticated using (reporter_id = (select auth.uid()));
create policy "admins read all reports" on public.listing_reports
  for select to authenticated using ((select public.is_super_admin()));
