-- Sync between one person's devices. Rows are opaque to the server: it keeps the newest
-- value of each field, hands out a running number for every change, and nothing more.
-- That way new kinds of notes need no change here.

create sequence public.sync_seq;

-- One row of the app's own tables, such as a notebook, a page's title, or a flashcard.
create table public.item (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z_]{1,32}$'),
  id text not null check (length(id) between 1 and 200),
  fields jsonb not null check (jsonb_typeof(fields) = 'object'),
  -- When each field was last written, by the writer's hybrid logical clock.
  clocks jsonb not null check (jsonb_typeof(clocks) = 'object'),
  seq bigint not null,
  primary key (user_id, kind, id)
);
create index item_by_seq on public.item (user_id, seq);

-- Changes to what is on a page, as base64 Yjs updates. They merge in any order.
create table public.page_update (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  page_id text not null check (length(page_id) between 1 and 200),
  data text not null,
  device text not null,
  seq bigint not null,
  primary key (user_id, id)
);
create index page_update_by_seq on public.page_update (user_id, seq);
create index page_update_by_page on public.page_update (user_id, page_id, seq);

alter table public.item enable row level security;
alter table public.page_update enable row level security;
create policy "People reach only their own items" on public.item
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "People reach only their own page changes" on public.page_update
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.item, public.page_update from anon, authenticated;
revoke all on sequence public.sync_seq from anon, authenticated;
grant select, insert, update on public.item to authenticated;
grant select, insert, delete on public.page_update to authenticated;
grant usage on sequence public.sync_seq to authenticated;

-- Signs the caller in to their own queue. Changes of one person are saved one push at a
-- time, so a change can never appear behind a number that a device has already read past.
create function public.sync_begin() returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Sign in to sync.' using errcode = '28000';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));
  return me;
end $$;

-- The fields of a change that are newer than what is stored.
create function public.sync_newer(clocks jsonb, than jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(c.key), '{}')
  from jsonb_each_text(clocks) c
  where than ->> c.key is null or c.value collate "C" > (than ->> c.key) collate "C"
$$;

create function public.sync_pick(source jsonb, keys text[]) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, source -> k), '{}') from unnest(keys) k
$$;

-- items: [{kind, id, fields, clocks}], updates: [{id, page_id, data, device}]
create function public.sync_push(items jsonb, updates jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := public.sync_begin();
  entry jsonb;
  stored public.item;
  newer text[];
begin
  for entry in select value from jsonb_array_elements(items) loop
    select * into stored from public.item i
      where i.user_id = me and i.kind = entry ->> 'kind' and i.id = entry ->> 'id';
    if not found then
      insert into public.item (user_id, kind, id, fields, clocks, seq)
      values (me, entry ->> 'kind', entry ->> 'id', entry -> 'fields', entry -> 'clocks',
              nextval('public.sync_seq'));
      continue;
    end if;
    newer := public.sync_newer(entry -> 'clocks', stored.clocks);
    if cardinality(newer) > 0 then
      update public.item i set
        fields = i.fields || public.sync_pick(entry -> 'fields', newer),
        clocks = i.clocks || public.sync_pick(entry -> 'clocks', newer),
        seq = nextval('public.sync_seq')
      where i.user_id = me and i.kind = stored.kind and i.id = stored.id;
    end if;
  end loop;

  insert into public.page_update (user_id, id, page_id, data, device, seq)
  select me, (u ->> 'id')::uuid, u ->> 'page_id', u ->> 'data', u ->> 'device',
         nextval('public.sync_seq')
  from jsonb_array_elements(updates) u
  on conflict (user_id, id) do nothing;
end $$;

-- Changes after a number, oldest first, up to about 4 MB. `more` says to ask again.
create function public.sync_pull(after bigint) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with waiting as (
    (select i.seq, length(i.fields::text) as size
       from public.item i
       where i.user_id = (select auth.uid()) and i.seq > after order by i.seq limit 1000)
    union all
    (select u.seq, length(u.data)
       from public.page_update u
       where u.user_id = (select auth.uid()) and u.seq > after order by u.seq limit 1000)
  ), counted as (
    select w.seq,
           row_number() over (order by w.seq) as place,
           sum(w.size) over (order by w.seq) - w.size as before
    from waiting w
  ), page as (
    select coalesce(max(c.seq), after) as last, count(*) as n
    from counted c where c.place <= 1000 and c.before < 4000000
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', i.kind, 'id', i.id, 'fields', i.fields, 'clocks', i.clocks) order by i.seq)
      from public.item i, page
      where i.user_id = (select auth.uid()) and i.seq > after and i.seq <= page.last), '[]'),
    'updates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id, 'page_id', u.page_id, 'data', u.data, 'device', u.device) order by u.seq)
      from public.page_update u, page
      where u.user_id = (select auth.uid()) and u.seq > after and u.seq <= page.last), '[]'),
    'cursor', (select last from page),
    'more', (select count(*) from waiting) > (select n from page)
  )
$$;

-- Pages whose changes have piled up and should be folded into one.
create function public.sync_crowded() returns setof text
language sql stable security invoker set search_path = '' as $$
  select u.page_id from public.page_update u
  where u.user_id = (select auth.uid())
  group by u.page_id having count(*) > 50 limit 20
$$;

-- Replaces the changes of a page up to a number with one that contains them all. The
-- device calls this only when it has read everything up to that number.
create function public.sync_compact(page text, through bigint, replacement jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := public.sync_begin();
begin
  insert into public.page_update (user_id, id, page_id, data, device, seq)
  values (me, (replacement ->> 'id')::uuid, page, replacement ->> 'data',
          replacement ->> 'device', nextval('public.sync_seq'));
  delete from public.page_update u
  where u.user_id = me and u.page_id = page and u.seq <= through;
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.sync_begin(), public.sync_newer(jsonb, jsonb), public.sync_pick(jsonb, text[]),
  public.sync_push(jsonb, jsonb), public.sync_pull(bigint), public.sync_crowded(),
  public.sync_compact(text, bigint, jsonb)
  to authenticated;

-- Imported files, named `<person>/<SHA-256 of the content>`. A file never changes, so
-- there is no permission to replace one.
insert into storage.buckets (id, name, public) values ('assets', 'assets', false);
create policy "People read their own files" on storage.objects
  for select to authenticated
  using (bucket_id = 'assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "People add their own files" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
