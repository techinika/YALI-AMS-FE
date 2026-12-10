-- Automated email dispatch queue, per-member email preferences,
-- broadcast announcement campaigns, and profile completeness / data-health RPCs.

-- ---------------------------------------------------------------------------
-- 1. Per-member email opt-in preferences on profiles
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists email_reminders_enabled boolean not null default true,
  add column if not exists email_announcements_enabled boolean not null default true;

grant select (email_reminders_enabled, email_announcements_enabled)
  on public.profiles to authenticated;
grant update (email_reminders_enabled, email_announcements_enabled)
  on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Broadcast campaigns & scheduled email queue
-- ---------------------------------------------------------------------------
create table if not exists public.broadcast_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  template_usage text,
  message text not null,
  link text,
  audience_filter jsonb not null default '{}'::jsonb,
  send_in_app boolean not null default true,
  send_email boolean not null default true,
  recipient_count int not null default 0,
  queued_email_count int not null default 0,
  scheduled_for timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists broadcast_campaigns_created_idx
  on public.broadcast_campaigns (created_at desc);

alter table public.broadcast_campaigns enable row level security;

drop policy if exists broadcast_campaigns_admin_read on public.broadcast_campaigns;
create policy broadcast_campaigns_admin_read on public.broadcast_campaigns
for select to authenticated
using (public.is_admin());

revoke all on public.broadcast_campaigns from anon, authenticated;
grant select on public.broadcast_campaigns to authenticated;

create table if not exists public.email_queue (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid references public.profiles (id) on delete cascade,
  recipient_email text not null,
  recipient_name text,
  category text not null check (
    category in (
      'profile_reminder',
      'profile_updated',
      'signup_welcome',
      'profile_nudge',
      'announcement'
    )
  ),
  template_usage text,
  subject text not null,
  body text not null,
  link text,
  campaign_id uuid references public.broadcast_campaigns (id) on delete set null,
  notification_id uuid references public.notifications (id) on delete set null,
  status text not null default 'pending' check (
    status in ('pending', 'processing', 'sent', 'failed', 'skipped')
  ),
  attempts int not null default 0,
  last_error text,
  scheduled_for timestamptz not null default now(),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists email_queue_status_scheduled_idx
  on public.email_queue (status, scheduled_for);
create index if not exists email_queue_campaign_idx
  on public.email_queue (campaign_id);
create index if not exists email_queue_created_idx
  on public.email_queue (created_at desc);

drop trigger if exists set_updated_at_email_queue on public.email_queue;
create trigger set_updated_at_email_queue
before update on public.email_queue
for each row execute function public.set_updated_at();

alter table public.email_queue enable row level security;

drop policy if exists email_queue_admin_read on public.email_queue;
create policy email_queue_admin_read on public.email_queue
for select to authenticated
using (public.is_admin());

revoke all on public.email_queue from anon, authenticated;
grant select on public.email_queue to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Wire cron profile-update reminder into scheduled email_queue
-- ---------------------------------------------------------------------------
create or replace function public.generate_profile_update_notifications()
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_template public.notification_templates%rowtype;
  v_count integer := 0;
begin
  select * into v_template
  from public.notification_templates
  where usage = 'update';

  if not found then
    return 0;
  end if;

  with candidates as (
    select
      p.id,
      coalesce(nullif(btrim(p.first_name), ''), 'there') as first_name,
      p.email::text as email,
      p.email_reminders_enabled
    from public.profiles p
    where p.status in ('active'::public.profile_status, 'inactive'::public.profile_status)
      and p.updated_at < now() - interval '6 months'
      and not exists (
        select 1
        from public.notifications n
        where n.receiver_id = p.id
          and n.title = 'UPDATE: You need to update your profile'
          and n.created_at > now() - interval '1 day'
      )
  ), inserted_notifications as (
    insert into public.notifications (receiver_id, title, message, link)
    select
      c.id,
      'UPDATE: You need to update your profile',
      replace(v_template.message, '[name]', c.first_name),
      v_template.link
    from candidates c
    returning id, receiver_id, message, link
  ), queued_emails as (
    insert into public.email_queue (
      recipient_id,
      recipient_email,
      recipient_name,
      category,
      template_usage,
      subject,
      body,
      link,
      notification_id,
      status,
      last_error,
      scheduled_for
    )
    select
      c.id,
      c.email,
      c.first_name,
      'profile_reminder',
      'update',
      'Reminder: Keep your YALI AMS profile up to date',
      n.message,
      n.link,
      n.id,
      case
        when c.email_reminders_enabled and nullif(btrim(c.email), '') is not null then 'pending'
        else 'skipped'
      end,
      case
        when not c.email_reminders_enabled then 'Recipient opted out of reminder emails.'
        when nullif(btrim(c.email), '') is null then 'No email address on profile.'
        else null
      end,
      now()
    from inserted_notifications n
    join candidates c on c.id = n.receiver_id
    returning id
  )
  select count(*) into v_count from inserted_notifications;

  return v_count;
end;
$$;

revoke all on function public.generate_profile_update_notifications() from public, anon, authenticated;
grant execute on function public.generate_profile_update_notifications() to service_role;

-- ---------------------------------------------------------------------------
-- 4. Concurrency-safe queue batch claiming & summary helpers
-- ---------------------------------------------------------------------------
create or replace function public.claim_email_queue_batch(p_limit int default 50)
returns table (
  id uuid,
  recipient_id uuid,
  recipient_email text,
  recipient_name text,
  category text,
  template_usage text,
  subject text,
  body text,
  link text,
  attempts int
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_limit int := greatest(1, least(coalesce(p_limit, 50), 100));
begin
  return query
  with picked as (
    select eq.id
    from public.email_queue eq
    where eq.status = 'pending'
      and eq.scheduled_for <= now()
    order by eq.scheduled_for asc, eq.created_at asc
    limit v_limit
    for update skip locked
  ), updated as (
    update public.email_queue eq
    set status = 'processing',
        attempts = eq.attempts + 1
    from picked
    where eq.id = picked.id
    returning
      eq.id,
      eq.recipient_id,
      eq.recipient_email,
      eq.recipient_name,
      eq.category,
      eq.template_usage,
      eq.subject,
      eq.body,
      eq.link,
      eq.attempts
  )
  select * from updated;
end;
$$;

revoke all on function public.claim_email_queue_batch(int) from public, anon, authenticated;
grant execute on function public.claim_email_queue_batch(int) to service_role;

create or replace function public.admin_email_queue_summary()
returns table (
  pending_count bigint,
  processing_count bigint,
  sent_count bigint,
  failed_count bigint,
  skipped_count bigint,
  due_now_count bigint
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  return query
  select
    count(*) filter (where eq.status = 'pending')::bigint as pending_count,
    count(*) filter (where eq.status = 'processing')::bigint as processing_count,
    count(*) filter (where eq.status = 'sent')::bigint as sent_count,
    count(*) filter (where eq.status = 'failed')::bigint as failed_count,
    count(*) filter (where eq.status = 'skipped')::bigint as skipped_count,
    count(*) filter (where eq.status = 'pending' and eq.scheduled_for <= now())::bigint as due_now_count
  from public.email_queue eq;
end;
$$;

revoke all on function public.admin_email_queue_summary() from public, anon;
grant execute on function public.admin_email_queue_summary() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Profile Completeness & Data-Health Analytics RPCs (Admin only)
-- ---------------------------------------------------------------------------
create or replace function public.admin_profile_data_health()
returns table (
  total_members bigint,
  active_members bigint,
  invited_members bigint,
  fully_complete_count bigint,
  avg_completeness_pct numeric,
  with_bio_count bigint,
  with_organization_count bigint,
  with_location_count bigint,
  with_track_count bigint,
  email_reminders_opted_in bigint,
  email_announcements_opted_in bigint
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  return query
  with evaluated as (
    select
      p.id,
      p.status,
      p.email_reminders_enabled,
      p.email_announcements_enabled,
      (nullif(btrim(coalesce(p.bio, '')), '') is not null) as has_bio,
      exists (
        select 1 from public.user_organizations uo where uo.user_id = p.id
      ) as has_org,
      (
        p.country_id is not null
        and (
          (p.country_id = 'RW' and p.district_id is not null and p.sector_id is not null)
          or (p.country_id <> 'RW' and p.state_id is not null)
        )
      ) as has_location,
      (
        p.track_id is not null
        and not exists (
          select 1
          from public.tracks t
          where t.id = p.track_id
            and lower(btrim(t.name)) = 'not specified'
        )
      ) as has_track
    from public.profiles p
    where p.status <> 'deleted'::public.profile_status
  )
  select
    count(*)::bigint as total_members,
    count(*) filter (where e.status = 'active'::public.profile_status)::bigint as active_members,
    count(*) filter (where e.status = 'invited'::public.profile_status)::bigint as invited_members,
    count(*) filter (where e.has_bio and e.has_org and e.has_location and e.has_track)::bigint as fully_complete_count,
    coalesce(
      round(
        avg(
          (
            (case when e.has_bio then 25.0 else 0.0 end) +
            (case when e.has_org then 25.0 else 0.0 end) +
            (case when e.has_location then 25.0 else 0.0 end) +
            (case when e.has_track then 25.0 else 0.0 end)
          )
        ),
        1
      ),
      0.0
    ) as avg_completeness_pct,
    count(*) filter (where e.has_bio)::bigint as with_bio_count,
    count(*) filter (where e.has_org)::bigint as with_organization_count,
    count(*) filter (where e.has_location)::bigint as with_location_count,
    count(*) filter (where e.has_track)::bigint as with_track_count,
    count(*) filter (where e.email_reminders_enabled)::bigint as email_reminders_opted_in,
    count(*) filter (where e.email_announcements_enabled)::bigint as email_announcements_opted_in
  from evaluated e;
end;
$$;

revoke all on function public.admin_profile_data_health() from public, anon;
grant execute on function public.admin_profile_data_health() to authenticated, service_role;

create or replace function public.admin_cohort_distribution()
returns table (
  cohort_id int,
  cohort_name text,
  member_count bigint,
  complete_count bigint
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  return query
  with member_flags as (
    select
      case
        when p.cohort_id is null or lower(btrim(coalesce(c.name, ''))) = 'not specified' then null
        else p.cohort_id
      end as resolved_cohort_id,
      case
        when p.cohort_id is null or lower(btrim(coalesce(c.name, ''))) = 'not specified' then 'Unassigned'
        else c.name
      end as resolved_cohort_name,
      (
        nullif(btrim(coalesce(p.bio, '')), '') is not null
        and exists (select 1 from public.user_organizations uo where uo.user_id = p.id)
        and (
          p.country_id is not null
          and (
            (p.country_id = 'RW' and p.district_id is not null and p.sector_id is not null)
            or (p.country_id <> 'RW' and p.state_id is not null)
          )
        )
        and p.track_id is not null
        and not exists (
          select 1 from public.tracks t
          where t.id = p.track_id and lower(btrim(t.name)) = 'not specified'
        )
      ) as is_complete
    from public.profiles p
    left join public.cohorts c on c.id = p.cohort_id
    where p.status <> 'deleted'::public.profile_status
  )
  select
    mf.resolved_cohort_id as cohort_id,
    mf.resolved_cohort_name as cohort_name,
    count(*)::bigint as member_count,
    count(*) filter (where mf.is_complete)::bigint as complete_count
  from member_flags mf
  group by mf.resolved_cohort_id, mf.resolved_cohort_name
  order by (mf.resolved_cohort_id is null) asc, member_count desc, mf.resolved_cohort_name asc;
end;
$$;

revoke all on function public.admin_cohort_distribution() from public, anon;
grant execute on function public.admin_cohort_distribution() to authenticated, service_role;

create or replace function public.admin_track_distribution()
returns table (
  track_id text,
  track_name text,
  member_count bigint,
  complete_count bigint
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  return query
  with member_flags as (
    select
      case
        when p.track_id is null or lower(btrim(coalesce(t.name, ''))) = 'not specified' then null
        else p.track_id
      end as resolved_track_id,
      case
        when p.track_id is null or lower(btrim(coalesce(t.name, ''))) = 'not specified' then 'Unassigned'
        else t.name
      end as resolved_track_name,
      (
        nullif(btrim(coalesce(p.bio, '')), '') is not null
        and exists (select 1 from public.user_organizations uo where uo.user_id = p.id)
        and (
          p.country_id is not null
          and (
            (p.country_id = 'RW' and p.district_id is not null and p.sector_id is not null)
            or (p.country_id <> 'RW' and p.state_id is not null)
          )
        )
        and p.track_id is not null
        and lower(btrim(coalesce(t.name, ''))) <> 'not specified'
      ) as is_complete
    from public.profiles p
    left join public.tracks t on t.id = p.track_id
    where p.status <> 'deleted'::public.profile_status
  )
  select
    mf.resolved_track_id as track_id,
    mf.resolved_track_name as track_name,
    count(*)::bigint as member_count,
    count(*) filter (where mf.is_complete)::bigint as complete_count
  from member_flags mf
  group by mf.resolved_track_id, mf.resolved_track_name
  order by (mf.resolved_track_id is null) asc, member_count desc, mf.resolved_track_name asc;
end;
$$;

revoke all on function public.admin_track_distribution() from public, anon;
grant execute on function public.admin_track_distribution() to authenticated, service_role;

create or replace function public.admin_sector_distribution()
returns table (
  sector_id text,
  sector_name text,
  member_count bigint
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  return query
  with member_sectors as (
    select distinct
      uows.user_id,
      uows.working_sector_id as ws_id
    from public.user_organization_working_sectors uows
    join public.profiles p on p.id = uows.user_id
    where p.status <> 'deleted'::public.profile_status
    union
    select distinct
      uo.user_id,
      ows.working_sector_id as ws_id
    from public.user_organizations uo
    join public.organization_working_sectors ows on ows.organization_id = uo.organization_id
    join public.profiles p on p.id = uo.user_id
    where p.status <> 'deleted'::public.profile_status
  )
  select
    ws.id as sector_id,
    ws.name as sector_name,
    count(distinct ms.user_id)::bigint as member_count
  from public.working_sectors ws
  left join member_sectors ms on ms.ws_id = ws.id
  where lower(btrim(ws.name)) <> 'not specified'
  group by ws.id, ws.name
  order by member_count desc, ws.name asc;
end;
$$;

revoke all on function public.admin_sector_distribution() from public, anon;
grant execute on function public.admin_sector_distribution() to authenticated, service_role;

create or replace function public.admin_incomplete_members(
  p_missing_field text default null,
  p_cohort_id int default null,
  p_search text default null,
  p_limit int default 100
)
returns table (
  id uuid,
  first_name text,
  last_name text,
  email text,
  status public.profile_status,
  cohort_id int,
  cohort_name text,
  track_name text,
  has_bio boolean,
  has_organization boolean,
  has_location boolean,
  has_track boolean,
  completeness_pct int,
  email_reminders_enabled boolean,
  last_nudged_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_missing text := nullif(lower(btrim(coalesce(p_missing_field, ''))), '');
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_limit int := greatest(1, least(coalesce(p_limit, 100), 250));
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  return query
  with evaluated as (
    select
      p.id,
      p.first_name,
      p.last_name,
      p.email::text as email,
      p.status,
      p.cohort_id,
      c.name as cohort_name,
      t.name as track_name,
      (nullif(btrim(coalesce(p.bio, '')), '') is not null) as has_bio,
      exists (
        select 1 from public.user_organizations uo where uo.user_id = p.id
      ) as has_organization,
      (
        p.country_id is not null
        and (
          (p.country_id = 'RW' and p.district_id is not null and p.sector_id is not null)
          or (p.country_id <> 'RW' and p.state_id is not null)
        )
      ) as has_location,
      (
        p.track_id is not null
        and lower(btrim(coalesce(t.name, ''))) <> 'not specified'
      ) as has_track,
      p.email_reminders_enabled,
      (
        select max(n.created_at)
        from public.notifications n
        where n.receiver_id = p.id
          and (
            n.title like 'NUDGE:%'
            or n.title = 'UPDATE: You need to update your profile'
          )
      ) as last_nudged_at
    from public.profiles p
    left join public.cohorts c on c.id = p.cohort_id
    left join public.tracks t on t.id = p.track_id
    where p.status <> 'deleted'::public.profile_status
      and (p_cohort_id is null or p.cohort_id = p_cohort_id)
      and (
        v_search is null
        or p.first_name ilike '%' || v_search || '%'
        or p.last_name ilike '%' || v_search || '%'
        or p.email::text ilike '%' || v_search || '%'
      )
  )
  select
    e.id,
    e.first_name,
    e.last_name,
    e.email,
    e.status,
    e.cohort_id,
    e.cohort_name,
    e.track_name,
    e.has_bio,
    e.has_organization,
    e.has_location,
    e.has_track,
    (
      (case when e.has_bio then 25 else 0 end) +
      (case when e.has_organization then 25 else 0 end) +
      (case when e.has_location then 25 else 0 end) +
      (case when e.has_track then 25 else 0 end)
    )::int as completeness_pct,
    e.email_reminders_enabled,
    e.last_nudged_at
  from evaluated e
  where not (e.has_bio and e.has_organization and e.has_location and e.has_track)
    and (
      v_missing is null
      or (v_missing = 'bio' and not e.has_bio)
      or (v_missing = 'organization' and not e.has_organization)
      or (v_missing = 'location' and not e.has_location)
      or (v_missing = 'track' and not e.has_track)
    )
  order by completeness_pct asc, e.last_nudged_at asc nulls first, e.last_name asc, e.first_name asc
  limit v_limit;
end;
$$;

revoke all on function public.admin_incomplete_members(text, int, text, int) from public, anon;
grant execute on function public.admin_incomplete_members(text, int, text, int) to authenticated, service_role;
