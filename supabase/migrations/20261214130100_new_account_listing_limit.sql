-- Circlo migration 7: at most 5 new listings a day (rolling 24 hours) for new accounts (docs/06).
-- "New" = the profile is younger than 7 days AND the business is not 'verified'. Drafts count, so the
-- limit also bounds AI-identification drafts. Enforced here, not in the UI.
--
-- Error contract for the UI: SQLSTATE 54000, message starts with 'listing_limit_new_account'.
-- PostgREST returns it as { code: '54000', message: 'listing_limit_new_account: ...' }.
--
-- The function is security INVOKER on purpose: it only restricts direct client writes
-- (current_user anon/authenticated). Security definer RPCs and the seed run as the owner and skip it.
-- The caller can read its own profile row, the public business row and its own listings, so the
-- counts below are correct under RLS.
create function public.listings_limit_new_accounts() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_created timestamptz;
  v_verification text;
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  select created_at into v_created from public.profiles where id = (select auth.uid());
  select verification into v_verification from public.businesses where id = new.business_id;
  if v_created is not null and v_created > now() - interval '7 days'
     and coalesce(v_verification, 'none') <> 'verified'
     and (select count(*) from public.listings
           where business_id = new.business_id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'listing_limit_new_account: new accounts can create at most 5 listings a day'
      using errcode = '54000', hint = 'Try again tomorrow, or ask for business verification.';
  end if;
  return new;
end $$;

create trigger listings_limit_new_accounts
  before insert on public.listings
  for each row execute function public.listings_limit_new_accounts();

revoke execute on function public.listings_limit_new_accounts() from public, anon, authenticated;
