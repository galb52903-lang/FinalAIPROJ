# Storage: buckets and access control

> Sources: https://supabase.com/docs/guides/storage/buckets/fundamentals · https://supabase.com/docs/guides/storage/security/access-control · Retrieved 2026-12-14

## Buckets

- **Buckets are private by default.** Every operation on a private bucket goes through RLS on `storage.objects`, including downloads.
- **A private file can be downloaded in only two ways:**
  - with the user's JWT, checked by the select policy;
  - with a **signed URL** (`createSignedUrl` or `createSignedUrls`), valid until it expires. Policies were checked when the URL was created.
- **A public bucket serves every file to anyone who has the path,** whatever the policies say. Circlo's `listing-photos` bucket must therefore stay **private**, because drafts and pending listings must not leak.

## Access control

- **Storage denies every file operation until a policy on `storage.objects` allows it.** File operations need no policy on `storage.buckets`.
- **Per-user upload** goes into the user's own folder:
  ```sql
  create policy "upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] = (select public.my_business_id())::text);
  ```
- **An upload policy does not let anyone read the file back.** Add a select policy, which covers listing, downloading and creating signed URLs.
- **A select policy that matches a whole bucket** (`using (bucket_id = 'x')`) lets every client *list* every file. Scope it to the owner or folder, or use `storage.allow_only_operation()` / `storage.allow_any_operation()`.
- **Never pair a "signed-in users can upload anywhere" policy with per-user reads.** Anyone could then write into another user's folder.
- **Secret-key requests skip every policy.** Use them only on servers you control. Circlo does not use the secret key for user requests.
