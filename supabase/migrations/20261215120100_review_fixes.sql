-- Circlo migration 9: fixes from the trust-and-safety review.
--   1. The hazard prescreen treats any run of whitespace as one space, so "spray\ncan" and "used  oil"
--      no longer get past the multi-word keywords.
--   2. Report abuse: no reports on your own business's listings; at most 10 reports a day per user.
--   3. my_listing_review_notes(): the supplier can read the reviewer's latest decision and note for
--      their own listings (audit_log itself stays super admin only).

-- ---------- 1. prescreen: normalize whitespace ----------
-- Same word list as migration 2 (tests/db/prescreen-sync.test.mjs keeps it equal to prescreen.mjs).
-- create or replace keeps the existing grants and search_path.
create or replace function public.listing_text_needs_review(p_text text) returns boolean
language sql immutable set search_path = '' as $$
  select regexp_replace(coalesce(lower(p_text), ''), '\s+', ' ', 'g') ~ (
    '(^|[^a-z0-9])('
    || 'solvent|thinner|acetone|chemical|acid|caustic|bleach'
    || '|drum|drums|tote of|unknown liquid|barrel'
    || '|battery|batteries|lithium|lead-acid'
    || '|fluorescent|mercury|cfl|thermostat'
    || '|aerosol|spray can'
    || '|pesticide|herbicide|insecticide'
    || '|asbestos|vermiculite|9x9 tile|popcorn ceiling'
    || '|lead paint|creosote|railroad tie|cca treated'
    || '|oily|used oil|contaminated|sludge'
    || '|medical waste|sharps|syringe'
    || '|monitor|crt|circuit board|e-waste'
    || ')s?([^a-z0-9]|$)')
$$;

-- ---------- 2. report abuse ----------
-- Error contract for the UI (SQLSTATE; message prefix):
--   42501  report_own_listing   you cannot report your own business's listing
--   54000  report_limit_daily   10 reports in the last 24 hours
-- Security invoker on purpose: the caller can read the published listing, its own reports and its own
-- profile, which is all this needs. The after-insert trigger from migration 2 still hides a listing at 3 reports.
create index listing_reports_reporter_created_idx on public.listing_reports (reporter_id, created_at);

create function public.listing_reports_before_insert() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.listings l
              where l.id = new.listing_id and l.business_id = (select public.my_business_id())) then
    raise exception 'report_own_listing: you cannot report your own listing' using errcode = '42501';
  end if;
  if (select count(*) from public.listing_reports
       where reporter_id = new.reporter_id and created_at > now() - interval '1 day') >= 10 then
    raise exception 'report_limit_daily: at most 10 reports a day' using errcode = '54000';
  end if;
  return new;
end $$;

create trigger listing_reports_before_insert
  before insert on public.listing_reports
  for each row execute function public.listing_reports_before_insert();

revoke execute on function public.listing_reports_before_insert() from public, anon, authenticated;

-- ---------- 3. review notes for the supplier ----------
-- The latest review decision (publish or reject, with the reviewer's note) for each listing of the
-- caller's business. Only review_publish / review_reject rows are read; ai_hazard reasons and every
-- other audit row stay hidden.
create function public.my_listing_review_notes()
returns table (listing_id uuid, decision text, note text, decided_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_permanent_user() then
    raise exception 'sign in required' using errcode = '28000';
  end if;
  return query
    select distinct on (l.id)
           l.id,
           substr(a.action, 8),            -- 'review_publish' -> 'publish'
           a.detail ->> 'note',
           a."at"
      from public.audit_log a
      join public.listings l on l.id::text = a.target
     where a.action in ('review_publish', 'review_reject')
       and l.business_id = (select public.my_business_id())
     order by l.id, a."at" desc, a.id desc;
end $$;

revoke execute on function public.my_listing_review_notes() from public, anon, authenticated;
grant execute on function public.my_listing_review_notes() to authenticated;
