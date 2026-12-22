drop function public.claim_email_queue_batch(int);
create function public.claim_email_queue_batch(p_limit int default 20,p_id uuid default null,p_campaign uuid default null)
returns setof public.email_queue language plpgsql security definer set search_path=public as $$
begin
  update email_queue set status=case when attempts>=5 then 'failed' else 'pending' end,lease=null,last_error='Worker lease expired'
    where status='processing' and updated_at<now()-interval '5 minutes';
  return query with picked as (
    select q.id from email_queue q where q.status='pending' and q.scheduled_for<=now()
      and (p_id is null or q.id=p_id) and (p_campaign is null or q.campaign_id=p_campaign)
      and (q.campaign_id is null or exists(select from broadcast_campaigns c where c.id=q.campaign_id and c.published_at is not null and c.cancelled_at is null))
    order by (q.category='invitation') desc,q.scheduled_for,q.created_at limit least(greatest(1,p_limit),50) for update skip locked
  ) update email_queue q set status='processing',attempts=attempts+1,lease=gen_random_uuid(),first_attempt_at=coalesce(first_attempt_at,now())
    from picked where q.id=picked.id returning q.*;
end $$;

-- Resolve the destination and consent just before the provider call, not when composing the campaign.
create function public.delivery_recipient(p_id uuid,p_lease uuid) returns jsonb language plpgsql security definer set search_path=public as $$
declare q email_queue; p profiles; reason text;
begin
  select * into strict q from email_queue where id=p_id and status='processing' and lease=p_lease;
  select * into strict p from profiles where id=q.recipient_id;
  reason:=case
    when p.status='deleted' then 'Deleted account'
    when p.email is null or lower(p.email)<>lower(q.recipient_email) then 'Recipient address changed'
    when not exists(select from auth.users u where u.id=p.id and lower(u.email)=lower(p.email) and (u.email_confirmed_at is not null or q.category='invitation')) then 'Unverified address'
    when q.category='invitation' and p.status<>'invited' then 'Invitation no longer needed'
    when q.category='announcement' and not p.email_announcements_enabled then 'Opted out of announcements'
    when q.category in ('signup_welcome','profile_updated') and not p.email_account_enabled then 'Opted out of account notices'
    when q.category in ('profile_nudge','profile_reminder') and not p.email_reminders_enabled then 'Opted out of reminders'
    when q.category not in ('invitation','announcement') and p.status<>'active' then 'Inactive recipient'
    when q.category='profile_reminder' and p.content_updated_at>now()-interval '6 months' then 'Profile updated'
    when q.category='profile_nudge' and (cardinality(missing_details(p))=0 or p.content_updated_at>q.created_at) then 'Profile changed'
    when exists(select from email_queue x where lower(x.recipient_email)=lower(p.email) and x.delivery_state in ('bounced','complained','suppressed')) then 'Address suppressed'
  end;
  return jsonb_build_object('reason',reason,'email',p.email);
end $$;

create table public.delivery_events(provider_id text primary key, state text not null, occurred_at timestamptz not null);
create function public.communication_maintenance() returns void language plpgsql security definer set search_path=public as $$
begin
  perform publish_campaigns();
  delete from invitation_tokens where created_at<now()-interval '1 hour';
  delete from email_queue where status in ('sent','failed','skipped') and updated_at<now()-interval '90 days' and coalesce(delivery_state,'') not in ('complained','bounced','suppressed');
  delete from broadcast_campaigns where coalesce(published_at,cancelled_at)<now()-interval '90 days';
  delete from matchmaking_requests where created_at<now()-interval '90 days';
  delete from ai_usage where day<current_date-365;
  delete from delivery_events where occurred_at<now()-interval '90 days';
end $$;
revoke execute on function public.claim_email_queue_batch(int,uuid,uuid),public.delivery_recipient(uuid,uuid),public.communication_maintenance() from public,anon,authenticated;
grant execute on function public.claim_email_queue_batch(int,uuid,uuid),public.delivery_recipient(uuid,uuid),public.communication_maintenance() to service_role;

-- Webhooks can precede the worker's acknowledgement, repeat, or arrive out of order.
alter table public.delivery_events enable row level security;
revoke all on public.delivery_events from public,anon,authenticated;
create function public.record_delivery(p_provider_id text,p_state text,p_at timestamptz) returns void language plpgsql security definer set search_path=public as $$
begin
  perform pg_advisory_xact_lock(hashtext(p_provider_id));
  insert into delivery_events values(p_provider_id,p_state,p_at) on conflict(provider_id) do update set state=p_state,occurred_at=p_at
    where delivery_events.occurred_at<=p_at and delivery_events.state not in ('complained','bounced','suppressed');
  update email_queue q set delivery_state=e.state,delivery_at=e.occurred_at from delivery_events e where q.provider_id=e.provider_id and e.provider_id=p_provider_id;
end $$;
revoke execute on function public.record_delivery(text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.record_delivery(text,text,timestamptz) to service_role;
create function public.merge_delivery() returns trigger language plpgsql security definer set search_path=public as $$
declare evt delivery_events;
begin
  perform pg_advisory_xact_lock(hashtext(new.provider_id));
  select * into evt from delivery_events where provider_id=new.provider_id;
  if found then new.delivery_state:=evt.state; new.delivery_at:=evt.occurred_at; end if;
  return new;
end $$;
create trigger merge_delivery before update of provider_id on public.email_queue for each row when(new.provider_id is not null) execute function public.merge_delivery();
