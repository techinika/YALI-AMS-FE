-- Upgrade profile search_text with country/state, invalidate stale embeddings on
-- profile/organization edits, add persisted embeddings + HNSW search for groups,
-- and add a shared DB-backed AI rate limiter RPC.

-- 1. Include country & state names in profile search_text so location searches
--    like "Kenya" or "Kigali" match cleanly.
create or replace function public.profiles_compute_search_text(p public.profiles)
returns text
language sql
stable
security definer
set search_path = public, extensions
as $$
  select concat_ws(
    ' ',
    nullif(btrim(coalesce(p.first_name, '')), ''),
    nullif(btrim(coalesce(p.middle_name, '')), ''),
    nullif(btrim(coalesce(p.last_name, '')), ''),
    nullif(btrim(coalesce(p.bio, '')), ''),
    nullif(btrim(coalesce(p.nearest_landmark, '')), ''),
    (select t.name from public.tracks t where t.id = p.track_id),
    (select c.name from public.cohorts c where c.id = p.cohort_id),
    (select co.name from public.countries co where co.id = p.country_id),
    (select st.name from public.states st where st.id = p.state_id),
    (select d.name from public.districts d where d.id = p.district_id),
    (select s.name from public.sectors s where s.id = p.sector_id),
    (
      select string_agg(
        concat_ws(' ', o.name, uo.relation, nullif(btrim(coalesce(uo.position, '')), '')),
        ' '
      )
      from public.user_organizations uo
      join public.organizations o on o.id = uo.organization_id
      where uo.user_id = p.id
    ),
    (
      select string_agg(distinct ws.name, ' ')
      from (
        select uows.working_sector_id as ws_id
        from public.user_organization_working_sectors uows
        where uows.user_id = p.id
        union
        select ows.working_sector_id as ws_id
        from public.user_organizations uo
        join public.organization_working_sectors ows on ows.organization_id = uo.organization_id
        where uo.user_id = p.id
      ) linked
      join public.working_sectors ws on ws.id = linked.ws_id
    )
  );
$$;

-- 2. Auto-invalidate stale profile embeddings when indexed fields change
--    (while preserving embedding writes that only update the vector itself).
create or replace function public.profiles_build_search_text()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_next_text text;
begin
  v_next_text := public.profiles_compute_search_text(new);
  if tg_op = 'UPDATE'
     and v_next_text is distinct from old.search_text
     and new.embedding is not distinct from old.embedding then
    new.embedding := null;
  end if;
  new.search_text := v_next_text;
  return new;
end;
$$;

create or replace function public.refresh_profile_search_text(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  update public.profiles p
  set
    embedding = case
      when public.profiles_compute_search_text(p) is distinct from p.search_text then null
      else p.embedding
    end,
    search_text = public.profiles_compute_search_text(p)
  where p.id = p_user_id;
end;
$$;

-- Backfill profiles whose search_text gains country/state context.
update public.profiles p
set
  embedding = case
    when public.profiles_compute_search_text(p) is distinct from p.search_text then null
    else p.embedding
  end,
  search_text = public.profiles_compute_search_text(p)
-- The matching migration backfills these rows with email notifications paused
-- when an existing SQL Editor installation already has communications.
where not exists (select 1 from pg_trigger
  where tgrelid='public.profiles'::regclass and tgname='member_communication')
  and p.search_text is distinct from public.profiles_compute_search_text(p);

-- 3. Persisted group embeddings + HNSW cosine index + match RPC.
alter table public.conversations
  add column if not exists embedding vector(768);

create index if not exists conversations_embedding_idx
  on public.conversations using hnsw (embedding extensions.vector_cosine_ops);

create or replace function public.conversations_invalidate_embedding()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if (
    new.name is distinct from old.name
    or new.description is distinct from old.description
    or new.interests is distinct from old.interests
  ) and new.embedding is not distinct from old.embedding then
    new.embedding := null;
  end if;
  return new;
end;
$$;

drop trigger if exists conversations_invalidate_embedding on public.conversations;
create trigger conversations_invalidate_embedding
before update on public.conversations
for each row execute function public.conversations_invalidate_embedding();

create or replace function public.match_groups_by_embedding(
  query_embedding vector(768),
  match_count int default 12
)
returns table (
  id uuid,
  name text,
  description text,
  interests text[],
  similarity double precision
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select
    c.id,
    c.name,
    c.description,
    c.interests,
    1 - (c.embedding <=> query_embedding) as similarity
  from public.conversations c
  where c.type = 'group'
    and c.embedding is not null
  order by c.embedding <=> query_embedding
  limit greatest(1, least(match_count, 50));
$$;

grant execute on function public.match_groups_by_embedding(vector, int) to authenticated, service_role;

-- 4. Shared DB-backed sliding-window rate limiter for AI endpoints.
create table if not exists public.ai_rate_limits (
  rate_key text primary key,
  timestamps timestamptz[] not null default '{}',
  updated_at timestamptz not null default now()
);

alter table public.ai_rate_limits enable row level security;
revoke all on public.ai_rate_limits from public, anon, authenticated;

create or replace function public.check_ai_rate_limit(
  p_scope text,
  p_client_key text,
  p_limit int,
  p_window_ms int
)
returns table (
  allowed boolean,
  retry_after_sec int
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_key text := left(coalesce(p_scope, 'ai') || ':' || coalesce(p_client_key, 'anonymous'), 250);
  v_now timestamptz := clock_timestamp();
  v_cutoff timestamptz := v_now - ((greatest(1000, p_window_ms)::text || ' milliseconds')::interval);
  v_recent timestamptz[];
  v_oldest timestamptz;
  v_retry int;
begin
  insert into public.ai_rate_limits (rate_key, timestamps, updated_at)
  values (v_key, '{}', v_now)
  on conflict (rate_key) do nothing;

  select coalesce(array_agg(ts order by ts asc), '{}')
  into v_recent
  from public.ai_rate_limits rl,
       unnest(rl.timestamps) as ts
  where rl.rate_key = v_key
    and ts > v_cutoff;

  if coalesce(array_length(v_recent, 1), 0) >= greatest(1, p_limit) then
    v_oldest := v_recent[1];
    v_retry := greatest(
      1,
      ceil(extract(epoch from ((v_oldest + ((greatest(1000, p_window_ms)::text || ' milliseconds')::interval)) - v_now)))::int
    );
    update public.ai_rate_limits
    set timestamps = v_recent, updated_at = v_now
    where rate_key = v_key;
    return query select false, v_retry;
    return;
  end if;

  update public.ai_rate_limits
  set timestamps = array_append(v_recent, v_now), updated_at = v_now
  where rate_key = v_key;

  -- Prune stale rows opportunistically.
  delete from public.ai_rate_limits
  where updated_at < (v_now - interval '15 minutes')
    and rate_key <> v_key;

  return query select true, 0;
end;
$$;

revoke all on function public.check_ai_rate_limit(text, text, int, int) from public, anon, authenticated;
grant execute on function public.check_ai_rate_limit(text, text, int, int) to service_role;
