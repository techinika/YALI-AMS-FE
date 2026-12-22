-- Upgrade search_text indexing (include organizations & working sectors),
-- add RLS insert grants + vector matchmaking RPCs for Gemini embeddings.

-- 1. Rebuild search_text builder to include organizations and working sectors.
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

create or replace function public.profiles_build_search_text()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  new.search_text := public.profiles_compute_search_text(new);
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
  set search_text = public.profiles_compute_search_text(p)
  where p.id = p_user_id;
end;
$$;

create or replace function public.trg_refresh_profile_from_user_org()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user_id uuid;
begin
  v_user_id := coalesce(new.user_id, old.user_id);
  if v_user_id is not null then
    perform public.refresh_profile_search_text(v_user_id);
  end if;
  return null;
end;
$$;

create or replace function public.trg_refresh_profiles_from_org()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_org_id uuid;
  r record;
begin
  v_org_id := coalesce(new.id, old.id);
  if v_org_id is not null then
    for r in select distinct user_id from public.user_organizations where organization_id = v_org_id loop
      perform public.refresh_profile_search_text(r.user_id);
    end loop;
  end if;
  return null;
end;
$$;

create or replace function public.trg_refresh_profiles_from_org_ws()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_org_id uuid;
  r record;
begin
  v_org_id := coalesce(new.organization_id, old.organization_id);
  if v_org_id is not null then
    for r in select distinct user_id from public.user_organizations where organization_id = v_org_id loop
      perform public.refresh_profile_search_text(r.user_id);
    end loop;
  end if;
  return null;
end;
$$;

drop trigger if exists user_organizations_refresh_search_text on public.user_organizations;
create trigger user_organizations_refresh_search_text
after insert or update or delete on public.user_organizations
for each row execute function public.trg_refresh_profile_from_user_org();

drop trigger if exists user_org_ws_refresh_search_text on public.user_organization_working_sectors;
create trigger user_org_ws_refresh_search_text
after insert or update or delete on public.user_organization_working_sectors
for each row execute function public.trg_refresh_profile_from_user_org();

drop trigger if exists organizations_refresh_search_text on public.organizations;
create trigger organizations_refresh_search_text
after update of name on public.organizations
for each row execute function public.trg_refresh_profiles_from_org();

drop trigger if exists org_ws_refresh_search_text on public.organization_working_sectors;
create trigger org_ws_refresh_search_text
after insert or delete on public.organization_working_sectors
for each row execute function public.trg_refresh_profiles_from_org_ws();

-- Backfill existing profiles to index organizations and working sectors.
-- On a SQL Editor installation with communications already installed, defer
-- this to the notification-safe backfill in 20261222000001_matching.sql.
update public.profiles p
set search_text = public.profiles_compute_search_text(p)
where not exists (select 1 from pg_trigger
  where tgrelid='public.profiles'::regclass and tgname='member_communication');

-- 2. Allow authenticated users to persist their own matchmaking requests & items.
drop policy if exists matchmaking_requests_insert on public.matchmaking_requests;
create policy matchmaking_requests_insert on public.matchmaking_requests
for insert to authenticated
with check (user_id = auth.uid());

drop policy if exists matchmaking_items_insert on public.matchmaking_items;
create policy matchmaking_items_insert on public.matchmaking_items
for insert to authenticated
with check (
  exists (
    select 1
    from public.matchmaking_requests r
    where r.id = matchmaking_items.request_id
      and r.user_id = auth.uid()
  )
);

grant insert on public.matchmaking_requests to authenticated;
grant insert on public.matchmaking_items to authenticated;

-- 3. Vector similarity search RPC using HNSW cosine index.
create or replace function public.match_profiles_by_embedding(
  query_embedding vector(768),
  exclude_user_id uuid default null,
  match_count int default 40
)
returns table (
  id uuid,
  first_name text,
  last_name text,
  avatar_path text,
  bio text,
  search_text text,
  track_id text,
  cohort_id bigint,
  district_id text,
  sector_id text,
  similarity double precision
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select
    p.id,
    p.first_name,
    p.last_name,
    p.avatar_path,
    p.bio,
    p.search_text,
    p.track_id,
    p.cohort_id,
    p.district_id,
    p.sector_id,
    1 - (p.embedding <=> query_embedding) as similarity
  from public.profiles p
  where p.status in ('active', 'inactive')
    and (exclude_user_id is null or p.id <> exclude_user_id)
    and p.embedding is not null
  order by p.embedding <=> query_embedding
  limit greatest(1, least(match_count, 100));
$$;

grant execute on function public.match_profiles_by_embedding(vector, uuid, int) to authenticated, service_role;

create or replace function public.upsert_my_profile_embedding(p_embedding vector(768))
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  update public.profiles
  set embedding = p_embedding
  where id = auth.uid();
end;
$$;

grant execute on function public.upsert_my_profile_embedding(vector) to authenticated;
