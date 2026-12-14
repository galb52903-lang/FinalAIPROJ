-- Worked example (decision 0010): a function-only table written through a narrow
-- security-definer RPC, called with the user's JWT. No Supabase secret key is involved.
-- Pattern, per table: revoke write grants, expose one function that does one job,
-- set search_path = '', revoke execute from public/anon, grant it to authenticated.

create table public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('identify', 'agent_chat', 'agent_propose')),
  count integer not null default 0,
  primary key (user_id, day, kind)
);

alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
grant select on public.ai_usage to authenticated;               -- read only; no insert/update/delete
create policy "read own usage" on public.ai_usage
  for select to authenticated using (user_id = (select auth.uid()));

-- Increments the CALLER's own row and returns the new count. The function compares it with
-- the limit (10, or 30 for verified businesses, decision 0006). The day is the UTC date.
create function public.bump_ai_usage(p_kind text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  insert into public.ai_usage as u (user_id, day, kind, count)
  values (v_uid, (now() at time zone 'utc')::date, p_kind, 1)
  on conflict (user_id, day, kind) do update set count = u.count + 1
  returning u.count into v_count;
  return v_count;                                                -- a bad p_kind fails the check constraint
end $$;

revoke execute on function public.bump_ai_usage(text) from public, anon;
grant execute on function public.bump_ai_usage(text) to authenticated;
