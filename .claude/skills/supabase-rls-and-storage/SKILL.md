---
name: supabase-rls-and-storage
description: "Write Supabase migrations, row level security policies, storage buckets and storage policies for Circlo. Use for any change in supabase/."
---

# Supabase rls and storage

## Rules (supabase.com docs, read 2026-12-14)

- **Enable RLS on every table.** With RLS on and no policy, the publishable key sees nothing.
- **Write policies with `(select auth.uid())`,** for example `using ((select auth.uid()) = user_id)`.
- **Grants and RLS go in the same migration.** A missing grant returns a permission error; a policy that matches nothing returns empty rows.
- **Revoke before you grant.** Existing projects grant every privilege on new `public` tables to `anon` and `authenticated`, and policies do not remove those grants. Start with `revoke all on … from anon, authenticated`.
- **An UPDATE policy only reaches rows the caller can SELECT.** The admin approve flow needs an admin select policy as well (found by the RLS test in `knowledge/supabase-data-engineer/examples/`).
- **Views bypass RLS by default** (security definer). Avoid views over protected tables.
- **Security-definer helper functions** set `search_path = ''`, and execute is revoked from `public` and `anon`.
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
  - Published photos are served with signed URLs that the **browser** creates, allowed by a select policy scoped to folders of `published` listings (no secret key exists; decision 0014, proposed).
- **The real migrations are in `supabase/migrations/`** and their tests in `tests/db/` (`bash tests/db/run-db-tests.sh`).
- **Testing.** After every migration, run the Supabase security advisors and the RLS tests.

## Required RLS tests

- A user cannot change their own role.
- Business A cannot read business B's conversations or drafts.
- Anonymous users see only `published` listings and never contact details.
- An upload outside your own folder fails.
