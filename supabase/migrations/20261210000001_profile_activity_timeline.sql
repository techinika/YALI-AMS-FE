-- Automatic activity history triggers for profile updates and organization
-- changes, plus a security-definer RPC so members (and admins) can view a
-- member's timeline without opening raw `activity_logs` table access.

create index if not exists activity_logs_user_timestamp_idx
  on public.activity_logs (user_id, "timestamp" desc);

-- 1. Log profile creation and meaningful profile field updates (ignoring
--    background embedding/search_text refreshes and raw contact values).
create or replace function public.trg_log_profile_activity()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_fields text[] := '{}'::text[];
  v_actor uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    insert into public.activity_logs (model, action, record_id, user_id, "timestamp", details)
    values (
      'profile',
      'profile_created',
      new.id::text,
      new.id,
      coalesce(new.created_at, now()),
      case when v_actor is not null then jsonb_build_object('actor_id', v_actor) else '{}'::jsonb end
    );
    return null;
  end if;

  if new.first_name is distinct from old.first_name then
    v_fields := array_append(v_fields, 'First name');
  end if;
  if nullif(btrim(coalesce(new.middle_name, '')), '') is distinct from nullif(btrim(coalesce(old.middle_name, '')), '') then
    v_fields := array_append(v_fields, 'Middle name');
  end if;
  if new.last_name is distinct from old.last_name then
    v_fields := array_append(v_fields, 'Last name');
  end if;
  if nullif(btrim(coalesce(new.phone, '')), '') is distinct from nullif(btrim(coalesce(old.phone, '')), '') then
    v_fields := array_append(v_fields, 'Phone number');
  end if;
  if nullif(btrim(coalesce(new.whatsapp, '')), '') is distinct from nullif(btrim(coalesce(old.whatsapp, '')), '') then
    v_fields := array_append(v_fields, 'WhatsApp number');
  end if;
  if nullif(btrim(coalesce(new.bio, '')), '') is distinct from nullif(btrim(coalesce(old.bio, '')), '') then
    v_fields := array_append(v_fields, 'Biography');
  end if;
  if (
    nullif(btrim(coalesce(new.linkedin, '')), '') is distinct from nullif(btrim(coalesce(old.linkedin, '')), '')
    or nullif(btrim(coalesce(new.instagram, '')), '') is distinct from nullif(btrim(coalesce(old.instagram, '')), '')
    or nullif(btrim(coalesce(new.facebook, '')), '') is distinct from nullif(btrim(coalesce(old.facebook, '')), '')
    or nullif(btrim(coalesce(new.twitter, '')), '') is distinct from nullif(btrim(coalesce(old.twitter, '')), '')
  ) then
    v_fields := array_append(v_fields, 'Social links');
  end if;
  if new.gender_id is distinct from old.gender_id then
    v_fields := array_append(v_fields, 'Gender');
  end if;
  if (
    new.country_id is distinct from old.country_id
    or new.state_id is distinct from old.state_id
    or new.district_id is distinct from old.district_id
    or new.sector_id is distinct from old.sector_id
    or nullif(btrim(coalesce(new.nearest_landmark, '')), '') is distinct from nullif(btrim(coalesce(old.nearest_landmark, '')), '')
  ) then
    v_fields := array_append(v_fields, 'Location');
  end if;
  if new.cohort_id is distinct from old.cohort_id then
    v_fields := array_append(v_fields, 'Cohort');
  end if;
  if new.track_id is distinct from old.track_id then
    v_fields := array_append(v_fields, 'Track');
  end if;
  if new.avatar_path is distinct from old.avatar_path then
    v_fields := array_append(v_fields, 'Profile picture');
  end if;
  if new.role is distinct from old.role then
    v_fields := array_append(v_fields, 'Member role');
  end if;
  if new.status is distinct from old.status then
    v_fields := array_append(v_fields, 'Account status');
  end if;

  if coalesce(array_length(v_fields, 1), 0) > 0 then
    insert into public.activity_logs (model, action, record_id, user_id, details)
    values (
      'profile',
      'profile_updated',
      new.id::text,
      new.id,
      jsonb_strip_nulls(
        jsonb_build_object(
          'changed_fields', to_jsonb(v_fields),
          'actor_id', v_actor
        )
      )
    );
  end if;

  return null;
end;
$$;

drop trigger if exists profiles_log_activity on public.profiles;
create trigger profiles_log_activity
after insert or update on public.profiles
for each row execute function public.trg_log_profile_activity();

-- 2. Log user organization links, position/relation updates, and removals.
create or replace function public.trg_log_user_organization_activity()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_org_id uuid := coalesce(new.organization_id, old.organization_id);
  v_user_id uuid := coalesce(new.user_id, old.user_id);
  v_org_name text;
  v_actor uuid := auth.uid();
  v_fields text[] := '{}'::text[];
begin
  select o.name into v_org_name
  from public.organizations o
  where o.id = v_org_id;

  if tg_op = 'INSERT' then
    insert into public.activity_logs (model, action, record_id, user_id, details)
    values (
      'organization',
      'organization_linked',
      new.organization_id::text,
      new.user_id,
      jsonb_strip_nulls(
        jsonb_build_object(
          'organization_name', coalesce(v_org_name, 'Organization'),
          'relation', new.relation,
          'position', nullif(btrim(coalesce(new.position, '')), ''),
          'actor_id', v_actor
        )
      )
    );
    return null;
  end if;

  if tg_op = 'UPDATE' then
    if new.relation is distinct from old.relation then
      v_fields := array_append(v_fields, 'Relation');
    end if;
    if nullif(btrim(coalesce(new.position, '')), '') is distinct from nullif(btrim(coalesce(old.position, '')), '') then
      v_fields := array_append(v_fields, 'Position');
    end if;

    if coalesce(array_length(v_fields, 1), 0) > 0 then
      insert into public.activity_logs (model, action, record_id, user_id, details)
      values (
        'organization',
        'organization_updated',
        new.organization_id::text,
        new.user_id,
        jsonb_strip_nulls(
          jsonb_build_object(
            'organization_name', coalesce(v_org_name, 'Organization'),
            'relation', new.relation,
            'position', nullif(btrim(coalesce(new.position, '')), ''),
            'changed_fields', to_jsonb(v_fields),
            'actor_id', v_actor
          )
        )
      );
    end if;
    return null;
  end if;

  if tg_op = 'DELETE' then
    -- Skip during cascade account deletion when the parent profile no longer exists.
    if exists (select 1 from public.profiles p where p.id = v_user_id) then
      insert into public.activity_logs (model, action, record_id, user_id, details)
      values (
        'organization',
        'organization_removed',
        old.organization_id::text,
        old.user_id,
        jsonb_strip_nulls(
          jsonb_build_object(
            'organization_name', coalesce(v_org_name, 'Organization'),
            'relation', old.relation,
            'position', nullif(btrim(coalesce(old.position, '')), ''),
            'actor_id', v_actor
          )
        )
      );
    end if;
    return null;
  end if;

  return null;
end;
$$;

drop trigger if exists user_organizations_log_activity on public.user_organizations;
create trigger user_organizations_log_activity
after insert or update or delete on public.user_organizations
for each row execute function public.trg_log_user_organization_activity();

-- 3. Log edits to shared organization details for all linked members.
create or replace function public.trg_log_organization_activity()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_fields text[] := '{}'::text[];
  v_actor uuid := auth.uid();
  r record;
begin
  if new.name is distinct from old.name then
    v_fields := array_append(v_fields, 'Name');
  end if;
  if nullif(btrim(coalesce(new.website, '')), '') is distinct from nullif(btrim(coalesce(old.website, '')), '') then
    v_fields := array_append(v_fields, 'Website');
  end if;
  if (
    new.country_id is distinct from old.country_id
    or new.state_id is distinct from old.state_id
    or new.district_id is distinct from old.district_id
    or new.sector_id is distinct from old.sector_id
  ) then
    v_fields := array_append(v_fields, 'Location');
  end if;

  if coalesce(array_length(v_fields, 1), 0) > 0 then
    for r in
      select uo.user_id, uo.relation
      from public.user_organizations uo
      where uo.organization_id = new.id
    loop
      insert into public.activity_logs (model, action, record_id, user_id, details)
      values (
        'organization',
        'organization_edited',
        new.id::text,
        r.user_id,
        jsonb_strip_nulls(
          jsonb_build_object(
            'organization_name', new.name,
            'relation', r.relation,
            'changed_fields', to_jsonb(v_fields),
            'actor_id', v_actor
          )
        )
      );
    end loop;
  end if;

  return null;
end;
$$;

drop trigger if exists organizations_log_activity on public.organizations;
create trigger organizations_log_activity
after update on public.organizations
for each row execute function public.trg_log_organization_activity();

-- 4. Idempotent backfill of baseline history for existing accounts.
insert into public.activity_logs (model, action, record_id, user_id, "timestamp", details)
select
  'profile',
  'profile_created',
  p.id::text,
  p.id,
  p.created_at,
  '{}'::jsonb
from public.profiles p
where not exists (
  select 1
  from public.activity_logs a
  where a.model = 'profile'
    and a.action = 'profile_created'
    and a.user_id = p.id
);

insert into public.activity_logs (model, action, record_id, user_id, "timestamp", details)
select
  'profile',
  'profile_updated',
  p.id::text,
  p.id,
  p.updated_at,
  '{}'::jsonb
from public.profiles p
where p.updated_at > p.created_at + interval '1 minute'
  and not exists (
    select 1
    from public.activity_logs a
    where a.model = 'profile'
      and a.action = 'profile_updated'
      and a.user_id = p.id
  );

insert into public.activity_logs (model, action, record_id, user_id, "timestamp", details)
select
  'organization',
  'organization_linked',
  uo.organization_id::text,
  uo.user_id,
  uo.created_at,
  jsonb_strip_nulls(
    jsonb_build_object(
      'organization_name', coalesce(o.name, 'Organization'),
      'relation', uo.relation,
      'position', nullif(btrim(coalesce(uo.position, '')), '')
    )
  )
from public.user_organizations uo
left join public.organizations o on o.id = uo.organization_id
where not exists (
  select 1
  from public.activity_logs a
  where a.model = 'organization'
    and a.action = 'organization_linked'
    and a.user_id = uo.user_id
    and a.record_id = uo.organization_id::text
);

-- 5. Security-definer RPC returning a member's own profile & organization timeline
--    (or any member's timeline when requested by an admin).
create or replace function public.list_profile_activity(
  p_user_id uuid default auth.uid(),
  p_limit int default 30,
  p_offset int default 0
)
returns table (
  id uuid,
  model text,
  action text,
  record_id text,
  occurred_at timestamptz,
  details jsonb,
  actor_name text
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_caller uuid := auth.uid();
  v_target uuid := coalesce(p_user_id, auth.uid());
  v_limit int := greatest(1, least(coalesce(p_limit, 30), 100));
  v_offset int := greatest(0, coalesce(p_offset, 0));
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  if v_target <> v_caller and not public.is_admin() then
    raise exception 'Access denied';
  end if;

  return query
  select
    a.id,
    a.model,
    a.action,
    a.record_id,
    a."timestamp" as occurred_at,
    coalesce(a.details, '{}'::jsonb) as details,
    case
      when (a.details->>'actor_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           and (a.details->>'actor_id')::uuid <> v_target
      then (
        select nullif(btrim(concat_ws(' ', ap.first_name, ap.last_name)), '')
        from public.profiles ap
        where ap.id = (a.details->>'actor_id')::uuid
      )
      else null
    end as actor_name
  from public.activity_logs a
  where a.model in ('profile', 'organization')
    and (
      a.user_id = v_target
      or (a.model = 'profile' and a.record_id = v_target::text)
    )
  order by a."timestamp" desc, a.id desc
  limit v_limit
  offset v_offset;
end;
$$;

revoke all on function public.list_profile_activity(uuid, int, int) from public, anon;
grant execute on function public.list_profile_activity(uuid, int, int) to authenticated, service_role;
