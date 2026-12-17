-- NEXO browser sync tables. All tables are protected with RLS.

create table if not exists public.browser_bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  url text not null check (url ~ '^https?://'),
  title text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint browser_bookmarks_user_url_unique unique (user_id, url)
);

create table if not exists public.browser_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  url text not null check (url ~ '^https?://'),
  title text not null default '',
  visited_at timestamptz not null default now()
);

create index if not exists browser_history_user_visited_idx
  on public.browser_history (user_id, visited_at desc);

create table if not exists public.browser_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  search_engine text not null default 'duckduckgo'
    check (search_engine in ('duckduckgo', 'google', 'bing', 'brave')),
  history_sync_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.browser_bookmarks enable row level security;
alter table public.browser_history enable row level security;
alter table public.browser_preferences enable row level security;

drop policy if exists "Users manage their NEXO bookmarks" on public.browser_bookmarks;
create policy "Users manage their NEXO bookmarks"
  on public.browser_bookmarks for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users read their synced NEXO history" on public.browser_history;
create policy "Users read their synced NEXO history"
  on public.browser_history for select to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.browser_preferences p
      where p.user_id = (select auth.uid())
        and p.history_sync_enabled = true
    )
  );

drop policy if exists "Users add their synced NEXO history" on public.browser_history;
create policy "Users add their synced NEXO history"
  on public.browser_history for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.browser_preferences p
      where p.user_id = (select auth.uid())
        and p.history_sync_enabled = true
    )
  );

drop policy if exists "Users delete their synced NEXO history" on public.browser_history;
create policy "Users delete their synced NEXO history"
  on public.browser_history for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users read their NEXO preferences" on public.browser_preferences;
create policy "Users read their NEXO preferences"
  on public.browser_preferences for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users create their NEXO preferences" on public.browser_preferences;
create policy "Users create their NEXO preferences"
  on public.browser_preferences for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users update their NEXO preferences" on public.browser_preferences;
create policy "Users update their NEXO preferences"
  on public.browser_preferences for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.browser_bookmarks to authenticated;
grant select, insert, delete on public.browser_history to authenticated;
grant select, insert, update on public.browser_preferences to authenticated;