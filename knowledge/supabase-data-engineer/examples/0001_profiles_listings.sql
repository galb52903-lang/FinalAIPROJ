-- Worked example: Circlo's core tables with row level security (Supabase Postgres).
-- Rules applied (supabase.com docs, 2026-12-14):
--   * enable RLS on every table; with no policy, the publishable key sees nothing
--   * write policies with (select auth.uid()) so it is evaluated once per statement
--   * grants and RLS live in the same migration
--   * using (true) for anon = public rows: only for published listings
--   * Storage denies every file operation until a policy on storage.objects allows it

-- ---------- businesses ----------
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text, zip text,
  lat double precision, lon double precision,
  verification text not null default 'none' check (verification in ('none', 'email', 'verified')),
  created_at timestamptz not null default now()
);

-- ---------- profiles ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  role text not null default 'user' check (role in ('user', 'super_admin')),
  business_id uuid references public.businesses (id)
);

-- ---------- listings ----------
create table public.listings (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  status text not null default 'draft'
    check (status in ('draft', 'pending_review', 'published', 'sold', 'expired')),
  category text not null,
  title text not null,
  hazard_flag boolean not null default false,
  quantity numeric not null check (quantity > 0),
  unit text not null,
  created_at timestamptz not null default now()
);

-- Helper: the caller's business (security definer so policies can use it without recursion).
create function public.my_business_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select business_id from public.profiles where id = (select auth.uid())
$$;

create function public.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'super_admin')
$$;

-- ---------- grants ----------
-- Existing Supabase projects grant every privilege on new public tables to anon and
-- authenticated by default, and policies do not take those grants back. Revoke first.
revoke all on public.businesses, public.profiles, public.listings from anon, authenticated;
revoke execute on function public.is_super_admin(), public.my_business_id() from public, anon;
grant execute on function public.is_super_admin(), public.my_business_id() to authenticated;
grant select on public.businesses, public.listings to anon, authenticated;
grant select, update (display_name) on public.profiles to authenticated;   -- column grant: role is NOT updatable
grant insert, update, delete on public.listings to authenticated;
grant update (name, city, zip, lat, lon) on public.businesses to authenticated;

-- ---------- RLS ----------
alter table public.businesses enable row level security;
alter table public.profiles enable row level security;
alter table public.listings enable row level security;

create policy "public business fields" on public.businesses
  for select to anon, authenticated using (true);
create policy "members update their business" on public.businesses
  for update to authenticated using (id = (select public.my_business_id())) with check (id = (select public.my_business_id()));

create policy "read own profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "update own profile" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "anyone reads published listings" on public.listings
  for select to anon, authenticated using (status = 'published');
create policy "members read own listings" on public.listings
  for select to authenticated using (business_id = (select public.my_business_id()));
-- Members may create drafts or pending_review listings, never publish a hazard-flagged one (decision 0004).
create policy "members insert own listings" on public.listings
  for insert to authenticated with check (
    business_id = (select public.my_business_id())
    and (status in ('draft', 'pending_review') or (status = 'published' and not hazard_flag)));
create policy "members update own listings" on public.listings
  for update to authenticated using (business_id = (select public.my_business_id()))
  with check (business_id = (select public.my_business_id())
    and (status <> 'published' or not hazard_flag or (select public.is_super_admin())));
-- An UPDATE only reaches rows the caller can also SELECT, so the review queue needs this read policy.
create policy "admins read all listings" on public.listings
  for select to authenticated using ((select public.is_super_admin()));
create policy "admins update any listing" on public.listings
  for update to authenticated using ((select public.is_super_admin())) with check (true);
create policy "members delete own listings" on public.listings
  for delete to authenticated using (business_id = (select public.my_business_id()));

-- ---------- storage: private bucket, folder per business ----------
insert into storage.buckets (id, name, public) values ('listing-photos', 'listing-photos', false);

create policy "upload to own business folder" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] = (select public.my_business_id())::text);
create policy "read own business photos" on storage.objects
  for select to authenticated using (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] = (select public.my_business_id())::text);
-- Published photos are shown with signed URLs created server-side, so no public select policy.
