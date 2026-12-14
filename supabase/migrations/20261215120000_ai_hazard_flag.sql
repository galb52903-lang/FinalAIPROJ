-- Circlo migration 8: flag_listing_hazard(), the only way the AI hazard result reaches a listing.
-- Why an RPC: members have no column grant on listings.hazard_flag, and the draft must exist before
-- photos are uploaded and identified. docs/architecture-plan.md section 6.
--
-- Rules: security definer, search_path = '', execute for authenticated only; the caller's business must
-- own the listing; it only RAISES the flag (never clears it); a published listing goes back to
-- 'pending_review' (decision 0004); the reason is logged in audit_log (action 'ai_hazard') where the
-- review page reads it.
create function public.flag_listing_hazard(p_listing_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_permanent_user() then
    raise exception 'sign in required' using errcode = '28000';
  end if;
  update public.listings
     set hazard_flag = true,
         status = case when status = 'published' then 'pending_review' else status end
   where id = p_listing_id and business_id = (select public.my_business_id());
  if not found then
    raise exception 'no such listing' using errcode = 'P0002';
  end if;
  perform public.write_audit('ai_hazard', p_listing_id::text,
                             jsonb_build_object('reason', left(btrim(coalesce(p_reason, '')), 500)));
end $$;

revoke execute on function public.flag_listing_hazard(uuid, text) from public, anon, authenticated;
grant execute on function public.flag_listing_hazard(uuid, text) to authenticated;
