-- Circlo migration 3 of 5: conversations, messages and read markers.
-- A conversation is visible only to its two businesses (docs/06); messages are read and inserted only
-- by participants. Polling, not Realtime (decision 0005). Plain text, at most 2,000 characters.

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid references public.listings (id) on delete set null,
  buyer_business_id uuid not null references public.businesses (id) on delete cascade,
  supplier_business_id uuid not null references public.businesses (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (buyer_business_id <> supplier_business_id),
  unique (listing_id, buyer_business_id)
);
create index conversations_buyer_idx on public.conversations (buyer_business_id);
create index conversations_supplier_idx on public.conversations (supplier_business_id);

create table public.messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid default auth.uid() references auth.users (id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index messages_conversation_created_idx on public.messages (conversation_id, created_at);

create table public.conversation_reads (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

-- Is the caller's business one of the two sides? security definer so message policies can use it
-- without depending on the order in which policies are evaluated.
create function public.is_conversation_member(p_conversation_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations c
     where c.id = p_conversation_id
       and (select public.my_business_id()) in (c.buyer_business_id, c.supplier_business_id))
$$;

-- Start (or reopen) a conversation about a published listing. The buyer is the caller's business,
-- the supplier is the listing's business; the caller cannot choose either. At most 20 new
-- conversations a day per business (docs/06).
create function public.start_conversation(p_listing_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_buyer uuid := public.my_business_id();
  v_supplier uuid;
  v_id uuid;
begin
  if not public.is_permanent_user() then
    raise exception 'sign in required' using errcode = '28000';
  end if;
  if v_buyer is null then
    raise exception 'add your business first' using errcode = '42501';
  end if;
  select business_id into v_supplier from public.listings where id = p_listing_id and status = 'published';
  if v_supplier is null then
    raise exception 'listing not available' using errcode = 'P0002';
  end if;
  if v_supplier = v_buyer then
    raise exception 'this is your own listing' using errcode = '22023';
  end if;
  select id into v_id from public.conversations where listing_id = p_listing_id and buyer_business_id = v_buyer;
  if v_id is not null then
    return v_id;
  end if;
  if (select count(*) from public.conversations
       where buyer_business_id = v_buyer and created_at > now() - interval '1 day') >= 20 then
    raise exception 'daily limit of new conversations reached' using errcode = '54000';
  end if;
  insert into public.conversations (listing_id, buyer_business_id, supplier_business_id, created_by)
  values (p_listing_id, v_buyer, v_supplier, (select auth.uid()))
  returning id into v_id;
  return v_id;
end $$;

create function public.mark_conversation_read(p_conversation_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_conversation_member(p_conversation_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.conversation_reads (conversation_id, user_id, last_read_at)
  values (p_conversation_id, (select auth.uid()), now())
  on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;
end $$;

-- ---------- grants ----------
revoke all on public.conversations, public.messages, public.conversation_reads from anon, authenticated;
revoke execute on function public.is_conversation_member(uuid), public.start_conversation(uuid),
  public.mark_conversation_read(uuid) from public, anon, authenticated;
grant execute on function public.is_conversation_member(uuid), public.start_conversation(uuid),
  public.mark_conversation_read(uuid) to authenticated;

grant select on public.conversations to authenticated;            -- created only by start_conversation()
grant select on public.messages to authenticated;
grant insert (conversation_id, body) on public.messages to authenticated;   -- sender_id comes from the default
grant select on public.conversation_reads to authenticated;       -- written only by mark_conversation_read()

-- ---------- RLS ----------
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.conversation_reads enable row level security;

create policy "participants read conversations" on public.conversations
  for select to authenticated
  using ((select public.my_business_id()) in (buyer_business_id, supplier_business_id));

create policy "participants read messages" on public.messages
  for select to authenticated using ((select public.is_conversation_member(conversation_id)));
create policy "participants send messages" on public.messages
  for insert to authenticated with check (
    sender_id = (select auth.uid())
    and (select public.is_permanent_user())
    and (select public.is_conversation_member(conversation_id)));

create policy "read own read markers" on public.conversation_reads
  for select to authenticated using (user_id = (select auth.uid()));
