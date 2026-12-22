-- The application tables retain history and consent. Supabase Queues carries
-- only opaque IDs, never addresses, invitation tokens or member profile text.
-- Check prerequisites before creating queues, including in SQL Editor sessions
-- that have applied the email migrations independently of matching.
do $$
begin
  if to_regclass('public.match_documents') is null or to_regclass('public.match_vectors') is null then
    raise exception 'Matching schema missing. Run 20261222000001_matching.sql before Supabase Queues.';
  end if;
  if to_regclass('public.email_queue') is null then
    raise exception 'Email queue missing. Run 20261210000005_email_queue_campaigns_health.sql first.';
  end if;
  if to_regprocedure('public.publish_campaigns(uuid)') is null then
    raise exception 'Run 20261222000002_communications.sql before Supabase Queues.';
  end if;
  if to_regprocedure('public.delivery_recipient(uuid,uuid)') is null then
    raise exception 'Run 20261222000003_delivery.sql before Supabase Queues.';
  end if;
end $$;

create extension if not exists pgmq;
select pgmq.create('ams_email') where to_regclass('pgmq.q_ams_email') is null;
select pgmq.create('ams_embeddings') where to_regclass('pgmq.q_ams_embeddings') is null;

alter table public.email_queue add column if not exists queue_msg_id bigint unique;
alter table public.match_documents add column if not exists queue_msg_id bigint unique;

-- Enqueue, reschedule or acknowledge in the same transaction as the outbox
-- change. A worker crash leaves the message and the five-minute lease intact.
create function public.sync_mail_queue() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare delay_seconds int;
begin
  if tg_op='DELETE' then
    if old.queue_msg_id is not null then perform pgmq.delete('ams_email',old.queue_msg_id); end if;
    return old;
  end if;
  if new.status='processing' then return new; end if;
  if new.queue_msg_id is not null then
    if new.status='pending' and old.status='pending' and new.scheduled_for=old.scheduled_for then return new; end if;
    perform pgmq.delete('ams_email',new.queue_msg_id);
    new.queue_msg_id:=null;
  end if;
  if new.status='pending' then
    delay_seconds:=least(2147483647,greatest(0,ceil(extract(epoch from new.scheduled_for-clock_timestamp()))))::int;
    select pgmq.send('ams_email',jsonb_build_object('id',new.id),delay_seconds) into new.queue_msg_id;
  end if;
  return new;
end $$;
create trigger sync_mail_queue before insert or update of status,scheduled_for or delete on public.email_queue
for each row execute function public.sync_mail_queue();
update public.email_queue set status='pending',lease=null where status in ('pending','processing');

create or replace function public.claim_email_queue_batch(p_limit int default 20,p_id uuid default null,p_campaign uuid default null)
returns setof public.email_queue language plpgsql security definer set search_path=public,pg_temp as $$
declare ids bigint[]; qty int:=least(greatest(1,p_limit),50);
begin
  -- Cron also publishes independently so inbox-only campaigns do not need email delivery.
  perform public.publish_campaigns(p_campaign);
  update email_queue set status=case when attempts>=5 then 'failed' else 'pending' end,
    lease=null,last_error='Worker lease expired'
  where status='processing' and updated_at<now()-interval '5 minutes';

  if p_id is null and p_campaign is null then
    select array_agg(m.msg_id) into ids from pgmq.read('ams_email',300,qty) m;
  else
    -- A manual retry or immediate invite must not hide unrelated messages.
    select array_agg(t.queue_msg_id) into ids from (
      select q.queue_msg_id from email_queue q where q.status='pending' and q.scheduled_for<=now()
        and (p_id is null or q.id=p_id) and (p_campaign is null or q.campaign_id=p_campaign)
      order by q.scheduled_for limit qty for update skip locked
    ) t;
    perform pgmq.set_vt('ams_email',m,300) from unnest(ids) m;
  end if;
  return query with picked as (
    select q.id from email_queue q where q.queue_msg_id=any(ids) and q.status='pending' and q.scheduled_for<=now()
      and (q.campaign_id is null or exists(select from broadcast_campaigns c where c.id=q.campaign_id and c.published_at is not null and c.cancelled_at is null))
    for update skip locked
  ) update email_queue q set status='processing',attempts=attempts+1,lease=gen_random_uuid(),first_attempt_at=coalesce(first_attempt_at,now())
    from picked where q.id=picked.id returning q.*;
end $$;

-- AFTER INSERT avoids queueing speculative INSERTs from the document upsert.
-- Deleting an old revision (including consent withdrawal) also deletes its job.
create function public.sync_embedding_queue() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if tg_op='DELETE' then
    if old.queue_msg_id is not null then perform pgmq.delete('ams_embeddings',old.queue_msg_id); end if;
    return old;
  end if;
  if new.topics<>'' then
    update match_documents set queue_msg_id=(select pgmq.send('ams_embeddings',jsonb_build_object('revision',new.revision)))
    where entity=new.entity;
  end if;
  return new;
end $$;
create trigger sync_embedding_queue after insert or delete on public.match_documents
for each row execute function public.sync_embedding_queue();

create or replace function public.claim_match_documents(p_model text) returns table(entity uuid, revision uuid,topics text)
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  -- Also pick up existing documents after a migration or model change. A
  -- fallback vector remains usable while the primary index catches up.
  with missing as (
    select d.entity from match_documents d where d.topics<>'' and d.queue_msg_id is null
      and (d.lease_until is null or d.lease_until<=now())
      and not exists(select from match_vectors v where v.entity=d.entity and v.model=p_model)
    order by d.lease_until nulls first,d.entity limit 32 for update skip locked
  ) update match_documents d set queue_msg_id=(select pgmq.send('ams_embeddings',jsonb_build_object('revision',d.revision)))
    from missing where d.entity=missing.entity;

  return query select d.entity,d.revision,d.topics from pgmq.read('ams_embeddings',3600,8) m
    join match_documents d on d.queue_msg_id=m.msg_id and d.revision=(m.message->>'revision')::uuid;
end $$;

create or replace function public.save_match_vector(p_id uuid,p_revision uuid,p_model text,p_vector vector(768)) returns void
language plpgsql security definer set search_path=public,extensions,pg_temp as $$
declare job bigint;
begin
  select queue_msg_id into job from match_documents where entity=p_id and revision=p_revision for update;
  if job is null then return; end if;
  insert into match_vectors(entity,model,embedding) values(p_id,p_model,p_vector) on conflict do nothing;
  perform pgmq.delete('ams_embeddings',job);
  update match_documents set queue_msg_id=null,lease_until=now()+interval '1 hour' where entity=p_id;
end $$;
