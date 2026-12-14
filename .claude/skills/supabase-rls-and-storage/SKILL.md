---
name: supabase-rls-and-storage
description: "Write Supabase migrations, row level security policies, storage buckets and storage policies for Circlo. Use for any change in supabase/."
---

# Supabase rls and storage

## Rules (supabase.com docs, read 2026-12-14)

- **Enable RLS on every table.** With RLS on and no policy, the publishable key sees nothing.
- **Write policies with `(select auth.uid())`,** for example `using ((select auth.uid()) = user_id)`.
- **Grants and RLS go in the same migration.** A missing grant returns a permission error; a policy that matches nothing returns empty rows.
- **`using (true)` for `anon` makes rows public.** Use it only for published listings and public business fields.
- **Use the right keys.**
  - The browser uses the publishable key (`sb_publishable_…`).
  - The secret key (`sb_secret_…`) bypasses RLS and is not used by Circlo.
  - The legacy anon and service_role keys are being deprecated in early 2027.
- **`profiles.role`:**
  - default `user`,
  - users can read their own row,
  - **no policy lets a user update `role`** (use a column-limited update policy or a trigger that rejects role changes).
- **Storage:**
  - Bucket `listing-photos` is **private**. A public bucket exposes every file to anyone with its path.
  - The upload policy allows only the folder `<business_id>/<listing_id>/`, checked with `storage.foldername(name)`.
  - Published photos are served with signed URLs.
- **Testing.** After every migration, run the Supabase security advisors and the RLS tests.

## Required RLS tests

- A user cannot change their own role.
- Business A cannot read business B's conversations or drafts.
- Anonymous users see only `published` listings and never contact details.
- An upload outside your own folder fails.
