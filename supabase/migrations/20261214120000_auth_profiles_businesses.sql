-- Circlo migration 1 of 5: accounts. Run in the Supabase SQL Editor, in file-name order.
-- profiles (linked to auth.users, created by a trigger on sign-up), businesses,
-- business_contacts (signed-in users only), audit_log, and the helper functions every policy uses.
--
-- Rules applied (supabase.com docs, retrieved 2026-12-14; notes in knowledge/supabase-auth-engineer/docs/):
--   * revoke the default grants first, then grant only what the app needs; grants and RLS in one migration
--   * RLS on every table; policies use (select auth.uid())
--   * profiles.role: default 'user'; no column grant on role or business_id, plus a guard trigger
--   * the sign-up trigger is security definer with search_path = '' and fully qualified names
--     ("If the trigger fails, it could block signups")
--   * role is never read from user_metadata ("editable by the user without any checks")
--   * no Supabase secret key: writes the client may not do directly go through narrow RPCs (decision 0010)

-- ---------- tables ----------
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  city text check (char_length(city) <= 80),
  zip text check (zip ~ '^[0-9]{5}$'),
  lat double precision check (lat between -90 and 90),
  lon double precision check (lon between -180 and 180),
  verification text not null default 'none' check (verification in ('none', 'email', 'verified')),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

-- Contact details live apart from the public business row (decision 0003): signed-in users only.
create table public.business_contacts (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  email text check (email is null or (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone text check (phone is null or phone ~ '^[0-9 +().-]{7,25}$'),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  role text not null default 'user' check (role in ('user', 'super_admin')),
  business_id uuid references public.businesses (id) on delete set null,
  created_at timestamptz not null default now()
);
create index profiles_business_id_idx on public.profiles (business_id);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor uuid,
  action text not null,
  target text,
  detail jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);
create index audit_log_action_at_idx on public.audit_log (action, at);

-- ---------- helpers (used by policies; security definer so they can read profiles without recursion) ----------
create function public.my_business_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select business_id from public.profiles where id = (select auth.uid())
$$;

create function public.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'super_admin')
$$;

-- Anonymous sign-ins use the authenticated role with is_anonymous = true in the JWT (Supabase docs).
-- Circlo keeps anonymous sign-ins off; this check is defence in depth.
create function public.is_permanent_user() returns boolean
language sql stable set search_path = '' as $$
  select (select auth.uid()) is not null
     and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
$$;

-- Internal: only other security definer functions (running as the owner) call this.
create function public.write_audit(p_action text, p_target text, p_detail jsonb default '{}'::jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor, action, target, detail) values ((select auth.uid()), p_action, p_target, coalesce(p_detail, '{}'::jsonb))
$$;

-- ---------- sign-up: one profile row per auth user ----------
-- display_name may come from metadata (sign-up form, or Google's full_name/name). Role never does.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(nullif(btrim(coalesce(
      new.raw_user_meta_data ->> 'display_name',
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(coalesce(new.email, ''), '@', 1))), ''), 80)
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Defence in depth next to the column grants: a signed-in user can never change role, business or id.
-- Security definer RPCs run as the owner, so current_user is not anon/authenticated inside them.
create function public.protect_profile_columns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.role is distinct from old.role
          or new.business_id is distinct from old.business_id
          or new.id is distinct from old.id) then
    raise exception 'role and business cannot be changed here' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger profiles_protect_columns
  before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- ---------- RPCs ----------
-- One business per user in the MVP (decision 0014, proposed). Creates the business and its contact row,
-- and links the caller. The client cannot set profiles.business_id itself.
create function public.create_business(p_name text, p_city text default null, p_zip text default null,
                                       p_contact_email text default null, p_contact_phone text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_business uuid;
begin
  if not public.is_permanent_user() then
    raise exception 'sign in required' using errcode = '28000';
  end if;
  if (select business_id from public.profiles where id = v_uid) is not null then
    raise exception 'you already belong to a business' using errcode = '23505';
  end if;
  insert into public.businesses (name, city, zip) values (btrim(p_name), p_city, p_zip) returning id into v_business;
  insert into public.business_contacts (business_id, email, phone) values (v_business, p_contact_email, p_contact_phone);
  update public.profiles set business_id = v_business where id = v_uid;
  if not found then
    raise exception 'no profile for this user' using errcode = '28000';
  end if;
  perform public.write_audit('create_business', v_business::text);
  return v_business;
end $$;

-- Super admin only: set a business's verification level (docs/06), logged.
create function public.set_business_verification(p_business_id uuid, p_level text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.businesses
     set verification = p_level, verified_at = case when p_level = 'verified' then now() else null end
   where id = p_business_id;
  if not found then raise exception 'no such business' using errcode = 'P0002'; end if;
  perform public.write_audit('set_verification', p_business_id::text, jsonb_build_object('level', p_level));
end $$;

-- ---------- grants ----------
-- Existing Supabase projects grant every privilege on new public tables and functions to anon and
-- authenticated by default; policies do not take those grants back. Revoke first.
revoke all on public.businesses, public.business_contacts, public.profiles, public.audit_log from anon, authenticated;
revoke execute on function public.my_business_id(), public.is_super_admin(), public.is_permanent_user(),
  public.write_audit(text, text, jsonb), public.handle_new_user(), public.protect_profile_columns(),
  public.create_business(text, text, text, text, text), public.set_business_verification(uuid, text)
  from public, anon, authenticated;

grant execute on function public.my_business_id(), public.is_super_admin(), public.is_permanent_user(),
  public.create_business(text, text, text, text, text), public.set_business_verification(uuid, text)
  to authenticated;
-- write_audit, handle_new_user and protect_profile_columns: no grant to anon or authenticated.

grant select on public.businesses to anon, authenticated;
grant update (name, city, zip, lat, lon) on public.businesses to authenticated;
grant select on public.business_contacts to authenticated;
grant update (email, phone) on public.business_contacts to authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;   -- not role, not business_id
grant select on public.audit_log to authenticated;                 -- RLS: super_admin only

-- ---------- RLS ----------
alter table public.businesses enable row level security;
alter table public.business_contacts enable row level security;
alter table public.profiles enable row level security;
alter table public.audit_log enable row level security;

create policy "public business fields" on public.businesses
  for select to anon, authenticated using (true);
create policy "members update their business" on public.businesses
  for update to authenticated
  using (id = (select public.my_business_id()))
  with check (id = (select public.my_business_id()));

create policy "signed-in users read contacts" on public.business_contacts
  for select to authenticated using ((select public.is_permanent_user()));
create policy "members update their contacts" on public.business_contacts
  for update to authenticated
  using (business_id = (select public.my_business_id()))
  with check (business_id = (select public.my_business_id()));

create policy "read own profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "admins read all profiles" on public.profiles
  for select to authenticated using ((select public.is_super_admin()));
create policy "update own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "admins read audit log" on public.audit_log
  for select to authenticated using ((select public.is_super_admin()));
