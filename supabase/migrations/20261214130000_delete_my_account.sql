-- Circlo migration 6: delete_my_account() (docs/06 "Users can delete their account; their listings are
-- then removed and their messages anonymized").
--
-- Called by the browser with the USER's JWT (decision 0010); no Supabase secret key.
--
-- Order the browser must follow (storage objects cannot be removed from SQL, see below):
--   1. select storage_path from listing_photos for the caller's listings (members can read them),
--      then supabase.storage.from('listing-photos').remove(paths)   (policy "delete own business files")
--   2. supabase.rpc('delete_my_account')
--   3. supabase.auth.signOut()   (the old JWT stays valid until it expires, but the profile is gone,
--      so my_business_id() is null and every policy denies it)
--
-- What it does, in one transaction:
--   * refuses anonymous sign-ins (28000) and super admins (42501: the only admin must not lock Circlo out)
--   * refuses (55000, message 'storage_files_remain') while photo files of the listings it would delete
--     are still in the bucket. Reason: the Storage API owns object deletion (Supabase blocks direct
--     DELETE on storage.objects), so the browser must remove them first. This is a check, not a delete.
--   * anonymizes the caller's messages: sender_id -> null, body -> '[message removed]'
--   * removes the caller's business when the caller is its only member. That cascades to the business's
--     listings, photo rows, needs and contacts, and to its conversations (and so their messages: with the
--     business gone, a conversation has no second party). Otherwise only the listings the caller created go.
--   * writes audit_log (action 'delete_account', counts only, no content), then deletes the auth.users row;
--     profiles, ai_usage, listing_reports and conversation_reads cascade; created_by columns become null.
--
-- UNVERIFIED: deleting from auth.users inside a security definer function owned by postgres is the
-- widely used pattern, and the postgres role can delete from auth.users in the SQL Editor, but the official
-- docs do not state it for functions. Test it once on the real project (see tests/db and the handoff).
-- The fallback is the Auth Admin API deleteUser(), which needs the secret key (not allowed, decision 0010).
create function public.delete_my_account() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_business uuid;
  v_sole boolean := false;
  v_listings integer;
  v_messages integer;
  v_orphans integer;
begin
  if not public.is_permanent_user() then
    raise exception 'sign in required' using errcode = '28000';
  end if;
  if public.is_super_admin() then
    raise exception 'super admin accounts cannot be deleted here' using errcode = '42501';
  end if;
  select business_id into v_business from public.profiles where id = v_uid;
  if not found then
    raise exception 'no profile for this user' using errcode = '28000';
  end if;
  if v_business is not null then
    v_sole := not exists (select 1 from public.profiles where business_id = v_business and id <> v_uid);
  end if;

  -- Photo files of the listings that are about to go must already be removed by the browser.
  select count(*) into v_orphans from storage.objects o
   where o.bucket_id = 'listing-photos'
     and (storage.foldername(o.name))[2] in (
       select l.id::text from public.listings l
        where v_business is not null and l.business_id = v_business
          and (v_sole or l.created_by = v_uid));
  if v_orphans > 0 then
    raise exception 'storage_files_remain: remove your listing photos first (% files)', v_orphans
      using errcode = '55000';
  end if;

  update public.messages set sender_id = null, body = '[message removed]' where sender_id = v_uid;
  get diagnostics v_messages = row_count;

  if v_sole then
    select count(*) into v_listings from public.listings where business_id = v_business;
    delete from public.businesses where id = v_business;   -- cascades, see above
  elsif v_business is not null then
    delete from public.listings where business_id = v_business and created_by = v_uid;
    get diagnostics v_listings = row_count;
  else
    v_listings := 0;
  end if;

  perform public.write_audit('delete_account', 'account',
    jsonb_build_object('listings_deleted', v_listings, 'messages_anonymized', v_messages,
                       'business_deleted', v_sole));
  delete from auth.users where id = v_uid;
  return jsonb_build_object('listings_deleted', v_listings, 'messages_anonymized', v_messages,
                            'business_deleted', v_sole);
end $$;

revoke execute on function public.delete_my_account() from public, anon, authenticated;
grant execute on function public.delete_my_account() to authenticated;
