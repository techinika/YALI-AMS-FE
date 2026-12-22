alter table public.profiles add column email_account_enabled boolean not null default true,
  add column welcome_requested boolean not null default false,
  alter column email_announcements_enabled set default false;
grant select(email_account_enabled), update(email_account_enabled) on public.profiles to authenticated;
alter table public.broadcast_campaigns add column published_at timestamptz, add column cancelled_at timestamptz;
-- Existing campaigns already published their inbox messages.
update public.broadcast_campaigns set published_at=created_at;
alter table public.email_queue drop constraint email_queue_category_check,
  add constraint email_queue_category_check check(category in ('invitation','signup_welcome','profile_updated','profile_nudge','profile_reminder','announcement')),
  add column provider_id text unique, add column delivery_state text, add column delivery_at timestamptz,
  add column lease uuid, add column first_attempt_at timestamptz;
update public.email_queue set status='skipped',last_error='Superseded by password completion workflow' where category='signup_welcome' and status='pending';
create unique index queue_campaign_recipient on public.email_queue(campaign_id,recipient_id) where campaign_id is not null;
create unique index queue_pending_invite on public.email_queue(recipient_id) where category='invitation' and status in ('pending','processing');
create table public.invitation_tokens(queue_id uuid primary key references public.email_queue on delete cascade, token_hash text not null, created_at timestamptz not null default now());
create table public.campaign_targets(campaign_id uuid references public.broadcast_campaigns on delete cascade, recipient_id uuid references public.profiles on delete cascade, primary key(campaign_id,recipient_id));
alter table public.invitation_tokens enable row level security;
alter table public.campaign_targets enable row level security;
revoke all on public.invitation_tokens,public.campaign_targets from public,anon,authenticated;
grant all on public.invitation_tokens to service_role;

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=public as $$
  select exists(select from profiles where id=auth.uid() and role='admin' and status='active')
$$;
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into profiles(id,first_name,middle_name,last_name,email,role,status)
  values(new.id,coalesce(new.raw_user_meta_data->>'first_name',''),nullif(new.raw_user_meta_data->>'middle_name',''),coalesce(new.raw_user_meta_data->>'last_name',''),new.email,'user',
    case when new.email_confirmed_at is null or new.raw_app_meta_data->>'ams_invited'='true' then 'invited'::profile_status else 'active'::profile_status end)
  on conflict(id) do nothing;
  return new;
end $$;

-- Queue creation and member updates commit together. Invitations never appear in admin-readable message bodies.
create function public.queue_invitation(p_user uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare p profiles; q uuid;
begin
  select * into strict p from profiles where id=p_user and status='invited' for update;
  update profiles set welcome_requested=true where id=p_user and not welcome_requested;
  select id into q from email_queue where recipient_id=p_user and category='invitation' and status in ('pending','processing');
  if q is null then
    insert into email_queue(recipient_id,recipient_email,recipient_name,category,subject,body)
    values(p.id,p.email,p.first_name,'invitation','Set your YALI AMS password','One-time invitation') returning id into q;
  end if;
  return q;
end $$;

create function public.member_communication() returns trigger language plpgsql security definer set search_path=public as $$
declare usage_key text; msg text; action text; nid uuid; welcome boolean;
begin
  if new.status='invited' and new.welcome_requested and not old.welcome_requested then
    perform queue_invitation(new.id);
    return new;
  end if;
  if new.status<>'active' then return new; end if;
  welcome:=old.status='invited' and old.welcome_requested;
  if not welcome and (old.status<>'active' or new.content_updated_at is not distinct from old.content_updated_at) then return new; end if;
  usage_key:=case when welcome then 'signup' else 'updated' end;
  select message,link into msg,action from notification_templates where usage=usage_key;
  msg:=coalesce(msg,case when welcome then 'Welcome [name]! Your account is ready.' else 'Hi [name], your profile was updated.' end);
  insert into notifications(receiver_id,title,message,link) values(new.id,case when welcome then 'Welcome to YALI AMS' else 'PROFILE: Your profile was updated' end,
    replace(msg,'[name]',new.first_name),action) returning id into nid;
  if new.email_account_enabled and (welcome or not exists(select from email_queue where recipient_id=new.id and category='profile_updated' and status='pending')) then
    insert into email_queue(recipient_id,recipient_email,recipient_name,category,template_usage,subject,body,link,notification_id)
    values(new.id,new.email,new.first_name,case when welcome then 'signup_welcome' else 'profile_updated' end,usage_key,
      case when welcome then 'Welcome to YALI AMS' else 'Your YALI AMS profile was updated' end,msg,action,nid);
  end if;
  return new;
end $$;
create trigger member_communication after update on public.profiles for each row execute function public.member_communication();

create or replace function public.handle_user_updated() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.email is distinct from old.email then update profiles set email=new.email where id=new.id; end if;
  if new.encrypted_password is distinct from old.encrypted_password and nullif(new.encrypted_password,'') is not null and new.email_confirmed_at is not null then
    update profiles set status='active',welcome_requested=false where id=new.id and status='invited';
  end if;
  return new;
end $$;

create function public.missing_details(p public.profiles) returns text[] language sql stable set search_path=public as $$
  select array_remove(array[
    case when nullif(trim(p.bio),'') is null then 'bio' end,
    case when not exists(select from user_organizations where user_id=p.id) then 'organization' end,
    case when p.country_id is null or (p.country_id='RW' and (p.district_id is null or p.sector_id is null)) or (p.country_id<>'RW' and p.state_id is null) then 'location' end,
    case when not exists(select from tracks where id=p.track_id and lower(trim(name))<>'not specified') then 'track' end], null)
$$;

create function public.publish_campaigns(p_id uuid default null) returns int language plpgsql security definer set search_path=public as $$
declare c broadcast_campaigns; n int; total int:=0;
begin
  for c in select * from broadcast_campaigns where published_at is null and cancelled_at is null and scheduled_for<=now()
    and (p_id is null or id=p_id) order by scheduled_for for update skip locked loop
    if c.send_in_app then
      insert into notifications(receiver_id,title,message,link)
      select p.id,c.title,replace(c.message,'[name]',p.first_name),c.link from campaign_targets t join profiles p on p.id=t.recipient_id
      where t.campaign_id=c.id and p.status<>'deleted';
      get diagnostics n=row_count; total:=total+n;
    end if;
    update broadcast_campaigns set published_at=now() where id=c.id;
  end loop;
  return total;
end $$;

create function public.schedule_campaign(p_admin uuid,p_id uuid,p_body jsonb) returns jsonb language plpgsql security definer set search_path=public as $$
declare c broadcast_campaigns; a jsonb:=p_body->'audience'; due timestamptz:=(p_body->>'scheduledFor')::timestamptz; sent int:=0; recipients int; queued int:=0;
begin
  if not exists(select from profiles where id=p_admin and status='active' and role='admin') then raise exception 'Admin required'; end if;
  perform pg_advisory_xact_lock(hashtext(p_id::text));
  select * into c from broadcast_campaigns where id=p_id and created_by=p_admin;
  if not found then
    if due<=now() then raise exception 'Choose a future schedule'; end if;
    insert into broadcast_campaigns(id,title,message,link,template_usage,audience_filter,send_in_app,send_email,scheduled_for,created_by)
      values(p_id,p_body->>'title',p_body->>'message',p_body->>'link',p_body->>'templateUsage',a,(p_body->>'sendInApp')::boolean,(p_body->>'sendEmail')::boolean,coalesce(due,now()),p_admin) returning * into c;
    insert into campaign_targets select p_id,p.id from profiles p where p.status<>'deleted'
      and (a->>'status' is null or p.status::text=a->>'status') and (a->>'cohortId' is null or p.cohort_id=(a->>'cohortId')::int)
      and (a->>'trackId' is null or p.track_id=a->>'trackId') and (not coalesce((a->>'onlyIncomplete')::boolean,false) or cardinality(missing_details(p))>0);
    get diagnostics recipients=row_count;
    if recipients=0 then raise exception 'No matching alumni'; end if;
    if c.send_email then
      insert into email_queue(recipient_id,recipient_email,recipient_name,category,template_usage,subject,body,link,campaign_id,scheduled_for)
      select p.id,p.email,p.first_name,'announcement',c.template_usage,c.title,c.message,c.link,p_id,c.scheduled_for
      from campaign_targets t join profiles p on p.id=t.recipient_id where t.campaign_id=p_id and p.email_announcements_enabled;
      get diagnostics queued=row_count;
    end if;
    update broadcast_campaigns set recipient_count=recipients,queued_email_count=queued where id=p_id returning * into c;
    sent:=publish_campaigns(p_id);
  end if;
  return jsonb_build_object('campaign',to_jsonb(c),'recipients',c.recipient_count,'inAppSent',sent,'emailsQueued',c.queued_email_count,
    'emailsSkipped',case when c.send_email then c.recipient_count-c.queued_email_count else 0 end);
end $$;

create function public.change_campaign(p_id uuid,p_due timestamptz,p_title text default null,p_message text default null) returns void language plpgsql security definer set search_path=public as $$
begin
  if not is_admin() or p_due<=now() then raise exception 'Active admin and future date required'; end if;
  if length(trim(p_title)) not between 1 and 160 or length(trim(p_message)) not between 1 and 20000 then raise exception 'Invalid campaign content'; end if;
  update broadcast_campaigns set title=coalesce(p_title,title),message=coalesce(p_message,message),scheduled_for=coalesce(p_due,scheduled_for),cancelled_at=case when p_due is null then now() end
  where id=p_id and published_at is null and cancelled_at is null and scheduled_for>now();
  if not found then raise exception 'Campaign is no longer scheduled'; end if;
  update email_queue set subject=coalesce(p_title,subject),body=coalesce(p_message,body),scheduled_for=coalesce(p_due,scheduled_for),status=case when p_due is null then 'skipped' else status end,
    last_error=case when p_due is null then 'Campaign cancelled' else last_error end where campaign_id=p_id and status='pending';
end $$;
revoke execute on function public.change_campaign(uuid,timestamptz,text,text) from public,anon;
grant execute on function public.change_campaign(uuid,timestamptz,text,text) to authenticated;

create function public.queue_reminders(p_filter jsonb) returns jsonb language plpgsql security definer set search_path=public as $$
declare automatic boolean:=p_filter is null; p profiles; nid uuid; msg text; act text; n int:=0; skipped int:=0; queued int:=0; title_text text;
begin
  perform pg_advisory_xact_lock(22122026);
  title_text:=case when automatic then 'UPDATE: You need to update your profile' else 'NUDGE: Complete your YALI AMS profile' end;
  if automatic then select message,link into msg,act from notification_templates where usage='update'; end if;
  for p in select * from profiles m where m.status='active' and (case when automatic then m.content_updated_at<now()-interval '6 months'
    else cardinality(missing_details(m))>0 and (p_filter->>'missingField' is null or p_filter->>'missingField'=any(missing_details(m)))
    and (p_filter->>'cohortId' is null or m.cohort_id=(p_filter->>'cohortId')::int)
    and (p_filter->>'search' is null or strpos(lower(concat_ws(' ',m.first_name,m.last_name,m.email)),lower(p_filter->>'search'))>0)
    and (p_filter->>'userIds' is null or m.id in (select value::uuid from jsonb_array_elements_text(p_filter->'userIds'))) end) loop
    if not coalesce((p_filter->>'force')::boolean,false) and exists(select from notifications where receiver_id=p.id and title=title_text
       and created_at>now()-case when automatic then interval '30 days' else interval '24 hours' end) then skipped:=skipped+1; continue; end if;
    if automatic and (select count(*) from notifications where receiver_id=p.id and title=title_text and created_at>p.content_updated_at)>=3 then continue; end if;
    if not automatic then msg:='Hi [name], please complete your profile: '||array_to_string(missing_details(p),', ')||'.';act:='confirm+organizations'; end if;
    msg:=coalesce(msg,'Hi [name], please review your alumni profile.');
    insert into notifications(receiver_id,title,message,link) values(p.id,title_text,replace(msg,'[name]',p.first_name),act) returning id into nid;
    insert into email_queue(recipient_id,recipient_email,recipient_name,category,subject,body,link,notification_id,status,last_error)
      values(p.id,p.email,p.first_name,case when automatic then 'profile_reminder' else 'profile_nudge' end,title_text,msg,act,nid,
      case when p.email_reminders_enabled then 'pending' else 'skipped' end,case when not p.email_reminders_enabled then 'Opted out' end);
    n:=n+1; if p.email_reminders_enabled then queued:=queued+1; end if;
  end loop;
  return jsonb_build_object('nudged',n,'skippedRecentlyNudged',skipped,'emailsQueued',queued,'emailsSkippedOptOut',n-queued);
end $$;
create or replace function public.generate_profile_update_notifications() returns int language sql security definer set search_path=public as $$
  select (queue_reminders(null)->>'nudged')::int
$$;
revoke execute on function public.queue_invitation(uuid),public.schedule_campaign(uuid,uuid,jsonb),public.publish_campaigns(uuid),public.queue_reminders(jsonb),public.missing_details(public.profiles) from public,anon,authenticated;
grant execute on function public.queue_invitation(uuid),public.schedule_campaign(uuid,uuid,jsonb),public.publish_campaigns(uuid),public.queue_reminders(jsonb) to service_role;
