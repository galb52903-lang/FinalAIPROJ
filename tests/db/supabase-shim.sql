-- TEST-ONLY stand-in for the parts of Supabase that supabase/migrations/ uses, so the migrations and
-- RLS tests run on a throwaway plain Postgres. NOT Supabase, never run it in a real project.
-- It mimics: the anon/authenticated roles, the auth admin role that inserts into auth.users,
-- auth.uid() / auth.jwt() reading request.jwt.claim(s), storage.buckets/objects/foldername, and
-- Supabase's default privileges (every new public table and function is granted to anon and
-- authenticated), so the tests prove that the migrations' revokes work.
create role anon nologin;
create role authenticated nologin;
create role supabase_auth_admin nologin;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

create schema storage;
create table storage.buckets (id text primary key, name text, public boolean default false,
                              file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id bigserial primary key, bucket_id text references storage.buckets (id),
                              name text, owner uuid);
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
alter table storage.objects enable row level security;

grant usage on schema auth, storage, public to anon, authenticated;
grant usage on schema auth to supabase_auth_admin;
grant insert, select on auth.users to supabase_auth_admin;
grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
grant select, insert, delete on storage.objects to anon, authenticated;
grant usage on sequence storage.objects_id_seq to anon, authenticated;

-- Supabase-like defaults: new public objects are granted to anon and authenticated.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
