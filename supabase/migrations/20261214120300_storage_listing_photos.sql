-- Circlo migration 4 of 5: the private listing-photos bucket and its policies.
-- Buckets are private by default; a public bucket would serve every file, drafts included, to anyone
-- with the path. Path layout: <business_id>/<listing_id>/<file>. (supabase.com Storage docs, 2026-12-14)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-photos', 'listing-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Upload only into your own business folder AND a listing your business owns.
create policy "listing-photos: upload to own listing folder" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] = (select public.my_business_id())::text
    and exists (select 1 from public.listings l
                 where l.id::text = (storage.foldername(name))[2]
                   and l.business_id = (select public.my_business_id())));

-- Members see their own business's files (drafts, pending).
create policy "listing-photos: read own business files" on storage.objects
  for select to authenticated using (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] = (select public.my_business_id())::text);

-- Photos of PUBLISHED listings: anyone may create a signed URL for them. The sub-select runs under
-- the caller's listings policies, so a draft or pending listing's folder never matches for others.
-- (Changes docs/04 "signed URLs created server-side": there is no secret key, so the browser creates them.)
create policy "listing-photos: read published listing files" on storage.objects
  for select to anon, authenticated using (
    bucket_id = 'listing-photos'
    and exists (select 1 from public.listings l
                 where l.id::text = (storage.foldername(name))[2]
                   and l.business_id::text = (storage.foldername(name))[1]
                   and l.status = 'published'));

-- The review queue shows photos of pending listings to super admins.
create policy "listing-photos: admins read all" on storage.objects
  for select to authenticated using (bucket_id = 'listing-photos' and (select public.is_super_admin()));

create policy "listing-photos: delete own business files" on storage.objects
  for delete to authenticated using (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] = (select public.my_business_id())::text);
-- No update policy: files are never overwritten (upload with upsert: false, new name per photo).
