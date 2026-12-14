-- Circlo migration 5 of 5: function-only tables, written through narrow security definer RPCs called
-- with the USER's JWT (decision 0010). No Supabase secret key anywhere. For each RPC:
--   set search_path = '', execute revoked from public and anon, granted to authenticated,
--   one small job, role checked inside when the table is super_admin only.
-- Limits: decision 0006 (AI identification 10/day, 30 verified) and decision 0012
-- (12 approvals a calendar month, 50 chat turns and 10 proposals a day).

-- ---------- ai_usage ----------
create table public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('identify', 'agent_chat', 'agent_propose')),
  count integer not null default 0,
  primary key (user_id, day, kind)
);

-- Increments the CALLER's own row for today (UTC) and returns the new count. The Netlify Function
-- compares it with the limit. A bad kind fails the check constraint. Agent kinds are super_admin only.
create function public.bump_ai_usage(p_kind text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer;
begin
  if not public.is_permanent_user() then
    raise exception 'sign in required' using errcode = '28000';
  end if;
  if p_kind in ('agent_chat', 'agent_propose') and not public.is_super_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.ai_usage as u (user_id, day, kind, count)
  values (v_uid, (now() at time zone 'utc')::date, p_kind, 1)
  on conflict (user_id, day, kind) do update set count = u.count + 1
  returning u.count into v_count;
  return v_count;
end $$;

-- ---------- geocode_cache ----------
create table public.geocode_cache (
  query text primary key check (query = lower(btrim(query)) and char_length(query) between 2 and 100),
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  label text check (char_length(label) <= 200),
  fetched_at timestamptz not null default now()
);

-- Insert-only: an existing entry is never overwritten, so a caller cannot repoint a cached place.
-- Returns the cached row (new or existing).
create function public.cache_geocode(p_query text, p_lat double precision, p_lon double precision, p_label text)
returns public.geocode_cache
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.geocode_cache;
begin
  if not public.is_permanent_user() then
    raise exception 'sign in required' using errcode = '28000';
  end if;
  insert into public.geocode_cache (query, lat, lon, label)
  values (lower(btrim(p_query)), p_lat, p_lon, left(p_label, 200))
  on conflict (query) do nothing;
  select * into v_row from public.geocode_cache where query = lower(btrim(p_query));
  return v_row;
end $$;

-- ---------- price_index ----------
create table public.price_index (
  series_id text not null check (series_id ~ '^[A-Z0-9]{5,25}$'),
  period text not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  value numeric not null check (value > 0),
  fetched_at timestamptz not null default now(),
  primary key (series_id, period)
);

-- Super admin only (decision 0010 open point: until launch, the super admin triggers the daily
-- refresh from the Agents page, so there is a user JWT). p_rows: [{"series_id","period","value"}, ...]
create function public.upsert_price_index(p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  if not public.is_super_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'p_rows must be an array of at most 500 rows' using errcode = '22023';
  end if;
  insert into public.price_index as p (series_id, period, value)
  select r ->> 'series_id', r ->> 'period', (r ->> 'value')::numeric
    from jsonb_array_elements(p_rows) as r
  on conflict (series_id, period) do update set value = excluded.value, fetched_at = now();
  get diagnostics v_n = row_count;
  perform public.write_audit('refresh_prices', null, jsonb_build_object('rows', v_n));
  return v_n;
end $$;

-- ---------- agent_proposals ----------
create table public.agent_proposals (
  id uuid primary key default gen_random_uuid(),
  agent text not null check (agent ~ '^[a-z0-9-]{2,64}$'),
  request text not null check (char_length(request) between 1 and 8000),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'ready', 'failed', 'approved', 'committed', 'rejected')),
  diff text check (char_length(diff) <= 400000),
  files jsonb check (files is null or (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 10
                                         and octet_length(files::text) <= 300000)),   -- docs/05: at most 10 files
  error text check (char_length(error) <= 2000),
  commit_sha text check (commit_sha ~ '^[0-9a-f]{40}$'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function public.create_agent_proposal(p_agent text, p_request text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.is_super_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if (select count(*) from public.agent_proposals
       where created_by = (select auth.uid()) and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc') >= 10 then
    raise exception 'daily limit of 10 proposals reached' using errcode = '54000';
  end if;
  insert into public.agent_proposals (agent, request, created_by) values (p_agent, p_request, (select auth.uid()))
  returning id into v_id;
  return v_id;
end $$;

-- The background function stores its result. Only queued/running proposals can change here.
create function public.save_agent_proposal_result(p_id uuid, p_status text, p_diff text default null,
                                                  p_files jsonb default null, p_error text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_status not in ('running', 'ready', 'failed') then
    raise exception 'bad status' using errcode = '22023';
  end if;
  update public.agent_proposals
     set status = p_status, diff = coalesce(p_diff, diff), files = coalesce(p_files, files),
         error = p_error, updated_at = now()
   where id = p_id and status in ('queued', 'running');
  if not found then raise exception 'proposal is not open' using errcode = 'P0002'; end if;
end $$;

create function public.approvals_used_this_month() returns integer
language sql stable security definer set search_path = '' as $$
  select case when public.is_super_admin() then (
    select count(*)::integer from public.audit_log
     where action = 'approve' and at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc')
  end
$$;

-- Approve exactly once, within 12 approvals per calendar month (decision 0012). Locks the row so two
-- clicks cannot both pass. Returns the files to commit; the function then commits and calls
-- record_agent_commit().
create function public.approve_agent_proposal(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_files jsonb;
begin
  if not public.is_super_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('circlo.approve'));
  if public.approvals_used_this_month() >= 12 then
    raise exception 'monthly limit of 12 approvals reached' using errcode = '54000';
  end if;
  update public.agent_proposals set status = 'approved', updated_at = now()
   where id = p_id and status = 'ready'
  returning files into v_files;
  if not found then raise exception 'proposal is not ready' using errcode = 'P0002'; end if;
  perform public.write_audit('approve', p_id::text);
  return v_files;
end $$;

create function public.record_agent_commit(p_id uuid, p_sha text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.agent_proposals set status = 'committed', commit_sha = p_sha, updated_at = now()
   where id = p_id and status = 'approved';
  if not found then raise exception 'proposal is not approved' using errcode = 'P0002'; end if;
  perform public.write_audit('commit', p_id::text, jsonb_build_object('sha', p_sha));
end $$;

create function public.reject_agent_proposal(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.agent_proposals set status = 'rejected', updated_at = now()
   where id = p_id and status in ('queued', 'running', 'ready', 'failed', 'approved');
  if not found then raise exception 'proposal cannot be rejected' using errcode = 'P0002'; end if;
  perform public.write_audit('reject_proposal', p_id::text);
end $$;

-- ---------- grants ----------
revoke all on public.ai_usage, public.geocode_cache, public.price_index, public.agent_proposals from anon, authenticated;
revoke execute on function public.bump_ai_usage(text),
  public.cache_geocode(text, double precision, double precision, text),
  public.upsert_price_index(jsonb), public.create_agent_proposal(text, text),
  public.save_agent_proposal_result(uuid, text, text, jsonb, text), public.approvals_used_this_month(),
  public.approve_agent_proposal(uuid), public.record_agent_commit(uuid, text), public.reject_agent_proposal(uuid)
  from public, anon, authenticated;
grant execute on function public.bump_ai_usage(text),
  public.cache_geocode(text, double precision, double precision, text),
  public.upsert_price_index(jsonb), public.create_agent_proposal(text, text),
  public.save_agent_proposal_result(uuid, text, text, jsonb, text), public.approvals_used_this_month(),
  public.approve_agent_proposal(uuid), public.record_agent_commit(uuid, text), public.reject_agent_proposal(uuid)
  to authenticated;

-- Read-only grants; no insert, update or delete for anon or authenticated on any of these tables.
grant select on public.ai_usage to authenticated;
grant select on public.geocode_cache, public.price_index to anon, authenticated;
grant select on public.agent_proposals to authenticated;

-- ---------- RLS ----------
alter table public.ai_usage enable row level security;
alter table public.geocode_cache enable row level security;
alter table public.price_index enable row level security;
alter table public.agent_proposals enable row level security;

create policy "read own usage" on public.ai_usage
  for select to authenticated using (user_id = (select auth.uid()));
create policy "anyone reads geocode cache" on public.geocode_cache
  for select to anon, authenticated using (true);
create policy "anyone reads price index" on public.price_index
  for select to anon, authenticated using (true);
create policy "admins read proposals" on public.agent_proposals
  for select to authenticated using ((select public.is_super_admin()));
