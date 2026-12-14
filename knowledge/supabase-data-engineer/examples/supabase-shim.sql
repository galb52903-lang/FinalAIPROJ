-- Test-only stand-in for the parts of Supabase the migration uses, so it runs on plain Postgres.
-- NOT for production: real Supabase already has these roles, schemas and functions.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key);
-- Supabase's auth.uid() reads the JWT `sub`; here we read a session setting instead.
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (id bigserial primary key, bucket_id text, name text, owner uuid);
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
alter table storage.objects enable row level security;
grant usage on schema auth, storage, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant select, insert on storage.objects to authenticated;
grant usage on sequence storage.objects_id_seq to authenticated;
