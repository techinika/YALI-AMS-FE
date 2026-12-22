-- Matching is local unless a member opts in to topic embeddings. Never index directory search_text.
-- Some projects predate the optional AI search upgrades. Install the limiter
-- directly rather than renaming a function that might not exist.
create table if not exists public.ai_rate_limits (
  rate_key text primary key,
  timestamps timestamptz[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.ai_rate_limits enable row level security;
revoke all on public.ai_rate_limits from public,anon,authenticated;

create or replace function public.check_ai_rate_limit(p_scope text,p_client_key text,p_limit int,p_window_ms int)
returns table(allowed boolean,retry_after_sec int) language plpgsql security definer set search_path=public,pg_temp as $$
declare
  bucket text := left(coalesce(p_scope,'ai') || ':' || coalesce(p_client_key,'anonymous'),250);
  span interval := greatest(1000,p_window_ms) * interval '1 millisecond';
  current_time_at timestamptz;
  recent timestamptz[];
begin
  perform pg_advisory_xact_lock(hashtext(bucket));
  current_time_at := clock_timestamp();
  select array(select ts from ai_rate_limits r cross join lateral unnest(r.timestamps) ts
               where r.rate_key=bucket and ts>current_time_at-span order by ts) into recent;
  if cardinality(recent)>=greatest(1,p_limit) then
    return query select false,greatest(1,ceil(extract(epoch from recent[1]+span-current_time_at))::int);
    return;
  end if;
  insert into ai_rate_limits(rate_key,timestamps,updated_at)
  values(bucket,array_append(recent,current_time_at),current_time_at)
  on conflict(rate_key) do update set timestamps=excluded.timestamps,updated_at=excluded.updated_at;
  delete from ai_rate_limits where updated_at<current_time_at-greatest(span,interval '15 minutes');
  return query select true,0;
end $$;
revoke execute on function public.check_ai_rate_limit(text,text,int,int) from public,anon,authenticated;
grant execute on function public.check_ai_rate_limit(text,text,int,int) to service_role;

alter table public.profiles add column matching_enabled boolean not null default true,
  add column ai_topics_enabled boolean not null default false,
  add column content_updated_at timestamptz;
grant select (matching_enabled,ai_topics_enabled), update (matching_enabled,ai_topics_enabled) on public.profiles to authenticated;
revoke insert on public.matchmaking_requests, public.matchmaking_items from authenticated, anon;
-- Revoke the superseded RPCs only on installations that have them.
do $$
declare legacy regprocedure;
begin
  foreach legacy in array array[
    to_regprocedure('public.upsert_my_profile_embedding(vector)'),
    to_regprocedure('public.match_profiles_by_embedding(vector,uuid,int)'),
    to_regprocedure('public.match_groups_by_embedding(vector,int)')
  ] loop
    if legacy is not null then
      execute format('revoke execute on function %s from public,anon,authenticated',legacy);
    end if;
  end loop;
end $$;
grant delete on public.matchmaking_requests to authenticated;
create policy delete_personal_matches on public.matchmaking_requests for delete to authenticated using(user_id=auth.uid());

create table public.ai_usage (
  day date not null default current_date, provider text not null, model text not null, kind text not null,
  calls int not null default 1, input_tokens bigint not null default 0, output_tokens bigint not null default 0, primary key(day,provider,model,kind)
);
create table public.match_documents (
  entity uuid primary key, kind text not null, keywords text not null, topics text not null,
  revision uuid not null default gen_random_uuid(), lease_until timestamptz
);
create table public.match_vectors (
  entity uuid references public.match_documents on delete cascade, model text, embedding vector(768) not null,
  primary key(entity,model)
);
create index if not exists match_vectors_idx on public.match_vectors using hnsw (embedding extensions.vector_cosine_ops);
alter table public.ai_usage enable row level security;
alter table public.match_documents enable row level security;
alter table public.match_vectors enable row level security;
revoke all on public.ai_usage,public.match_documents,public.match_vectors from public,anon,authenticated;
grant select on public.ai_usage to authenticated;
create policy usage_admin on public.ai_usage for select to authenticated using(public.is_admin());
create function public.report_ai_tokens(p_provider text,p_model text,p_kind text,p_input int,p_output int) returns void
language sql security definer set search_path=public as $$
  update ai_usage set input_tokens=input_tokens+greatest(p_input,0),output_tokens=output_tokens+greatest(p_output,0)
  where provider=p_provider and model=p_model and kind=p_kind and day=current_date
$$;
revoke execute on function public.report_ai_tokens(text,text,text,int,int) from public,anon,authenticated;
grant execute on function public.report_ai_tokens(text,text,text,int,int) to service_role;

create function public.reserve_ai_call(p_provider text,p_model text,p_kind text,p_limit int) returns boolean
language plpgsql security definer set search_path=public as $$
begin
  perform pg_advisory_xact_lock(7812026);
  if p_limit is null or (select coalesce(sum(calls),0) from ai_usage where day=current_date)>=p_limit then return false; end if;
  insert into ai_usage(provider,model,kind) values(p_provider,p_model,p_kind)
  on conflict(day,provider,model,kind) do update set calls=ai_usage.calls+1;
  return true;
end $$;

-- Only controlled vocabulary terms leave the DB. Free text stays available for local search.
create function public.sync_match_document() returns trigger language plpgsql security definer set search_path=public as $$
declare content text; allow_topics boolean; tags text; k text; previous text;
begin
  if tg_op='DELETE' then delete from match_documents where entity=old.id; return old; end if;
  if tg_table_name='profiles' then
    if new.status<>'active' or not new.matching_enabled then delete from match_documents where entity=new.id; return new; end if;
    k:='user'; allow_topics:=new.ai_topics_enabled;
    select lower(concat_ws(' ',new.bio,(select name from tracks where id=new.track_id),
      (select string_agg(concat_ws(' ',uo.position,o.name),' ') from user_organizations uo join organizations o on o.id=uo.organization_id where uo.user_id=new.id),
      (select string_agg(w.name,' ') from working_sectors w where w.id in (
        select working_sector_id from user_organization_working_sectors where user_id=new.id union
        select ow.working_sector_id from organization_working_sectors ow join user_organizations u on u.organization_id=ow.organization_id where u.user_id=new.id)))) into content;
  else
    if new.type<>'group' then delete from match_documents where entity=new.id; return new; end if;
    k:='group'; allow_topics:=true;
    content:=lower(concat_ws(' ',new.name,new.description,array_to_string(new.interests,' ')));
  end if;
  if allow_topics then
    select string_agg(distinct word,' ' order by word) into tags from regexp_split_to_table(content,'[^[:alnum:]]+') word
    where word=any(string_to_array('agriculture agritech business education climate health finance entrepreneurship leadership technology innovation community development design marketing energy sustainability environment engineering ai ml ict data science law policy software media research management gender inclusion civic public administration mobile programming cloud computing cybersecurity artificial intelligence economics sports writing photography tourism youth advocacy governance human rights ngo investment agriculture transport food nutrition water arts digital communications healthcare training mentorship social enterprise',' '));
  end if;
  select topics into previous from match_documents where entity=new.id;
  if previous is distinct from coalesce(tags,'') then delete from match_documents where entity=new.id; end if;
  insert into match_documents(entity,kind,keywords,topics) values(new.id,k,content,coalesce(tags,''))
  on conflict(entity) do update set keywords=excluded.keywords;
  return new;
end $$;
create trigger sync_member_document after insert or update or delete on public.profiles for each row execute function public.sync_match_document();
create trigger sync_group_document after insert or update or delete on public.conversations for each row execute function public.sync_match_document();
-- A manual retry may follow a successful communications migration. Backfill
-- existing profiles without emitting profile-change emails or changing dates.
do $$
declare notices_enabled boolean;
begin
  select exists(select from pg_trigger where tgrelid='public.profiles'::regclass
    and tgname='member_communication' and tgenabled='O') into notices_enabled;
  if notices_enabled then alter table public.profiles disable trigger member_communication; end if;
  alter table public.profiles disable trigger set_updated_at_profiles;
  update public.profiles set content_updated_at=updated_at, embedding=null;
  alter table public.profiles enable trigger set_updated_at_profiles;
  if notices_enabled then alter table public.profiles enable trigger member_communication; end if;
end $$;
alter table public.profiles alter column content_updated_at set default now();
alter table public.conversations add column if not exists embedding vector(768);
alter table public.conversations disable trigger set_updated_at_conversations;
update public.conversations set embedding=null where type='group';
alter table public.conversations enable trigger set_updated_at_conversations;
create function public.mark_content_change() returns trigger language plpgsql as $$
begin
  if new.search_text is distinct from old.search_text or (new.avatar_path,new.phone,new.whatsapp,new.linkedin,new.facebook,new.instagram,new.twitter)
    is distinct from (old.avatar_path,old.phone,old.whatsapp,old.linkedin,old.facebook,old.instagram,old.twitter) then new.content_updated_at:=now(); end if;
  return new;
end $$;
create trigger zz_content_change before update on public.profiles for each row execute function public.mark_content_change();

create function public.claim_match_documents(p_model text) returns table(entity uuid, revision uuid,topics text)
language sql security definer set search_path=public as $$
  with batch as (select d.entity from match_documents d where d.topics<>'' and (d.lease_until is null or d.lease_until<now())
    and not exists(select 1 from match_vectors v where v.entity=d.entity and v.model=p_model)
    order by d.lease_until nulls first,d.entity limit 8 for update skip locked)
  update match_documents d set lease_until=now()+interval '1 hour' from batch b where d.entity=b.entity returning d.entity,d.revision,d.topics
$$;
create function public.save_match_vector(p_id uuid,p_revision uuid,p_model text,p_vector vector(768)) returns void
language sql security definer set search_path=public,extensions as $$
  insert into match_vectors(entity,model,embedding) select entity,p_model,p_vector from match_documents
  where entity=p_id and revision=p_revision for update on conflict do nothing
$$;
create function public.rank_matches(p_caller uuid,p_terms text[],p_model text,p_vector vector(768))
returns table(kind text,entity uuid,details jsonb,topics text,hits int,similarity float,score int)
language sql stable security definer set search_path=public,extensions as $$
  with nearest as materialized (
    select v.entity,1-(v.embedding <=> p_vector) as sim from match_vectors v where v.model=p_model and p_vector is not null
    order by v.embedding <=> p_vector limit 100
  ), candidates as (
    select d.kind,d.entity,d.topics,
      (select count(*)::int from unnest(p_terms) t where t=any(regexp_split_to_array(d.keywords,'[^[:alnum:]+]+'))) hits,
      coalesce(v.sim,0) sim
    from match_documents d left join nearest v on v.entity=d.entity
    where d.entity<>p_caller and exists(select 1 from profiles where id=p_caller and status='active')
  ), scored as (
    select *,round(100*greatest(hits::float/greatest(cardinality(p_terms),1),least(1,sim)))::int points
    from candidates where hits>0 or sim>=0.5
  ), ranked as (select *,row_number() over(partition by s.kind order by points desc,sim desc,s.entity) n from scored s)
  select r.kind,r.entity,case when r.kind='user' then jsonb_build_object('id',p.id,'first_name',p.first_name,'last_name',p.last_name,'avatar_path',p.avatar_path)
    else jsonb_build_object('id',g.id,'name',g.name,'description',g.description,'interests',coalesce(g.interests,'{}')) end,
    r.topics,r.hits,r.sim,r.points from ranked r left join profiles p on p.id=r.entity left join conversations g on g.id=r.entity
    where r.n<=case when r.kind='user' then 12 else 6 end order by r.points desc,r.entity
$$;
create function public.record_matches(p_user uuid,p_interests text,p_description text,p_summary text,p_model text,p_items jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare rid uuid;
begin
  if not exists(select from profiles where id=p_user and status='active') then raise exception 'Inactive member'; end if;
  insert into matchmaking_requests(user_id,interests,description,status,ai_summary,ai_notes) values(p_user,p_interests,p_description,'completed',p_summary,p_model) returning id into rid;
  insert into matchmaking_items(request_id,match_type,matched_user_id,matched_group_id,score,reason)
  select rid,x.kind::match_type,case when x.kind='user' then x.entity end,case when x.kind='group' then x.entity end,x.score,x.reason
  from jsonb_to_recordset(p_items) x(kind text,entity uuid,score int,reason text);
  return rid;
end $$;
revoke execute on function public.reserve_ai_call(text,text,text,int),public.claim_match_documents(text),public.save_match_vector(uuid,uuid,text,vector),public.rank_matches(uuid,text[],text,vector),public.record_matches(uuid,text,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.reserve_ai_call(text,text,text,int),public.claim_match_documents(text),public.save_match_vector(uuid,uuid,text,vector),public.rank_matches(uuid,text[],text,vector),public.record_matches(uuid,text,text,text,text,jsonb) to service_role;
