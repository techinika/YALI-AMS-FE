-- 1. Allow authenticated users to read member organization links (so visiting
--    another member's profile displays their founded & employed organizations),
--    while keeping inserts/updates/deletes strictly scoped to the owner or admin.
drop policy if exists user_organizations_all on public.user_organizations;
drop policy if exists user_organizations_read on public.user_organizations;
drop policy if exists user_organizations_insert on public.user_organizations;
drop policy if exists user_organizations_update on public.user_organizations;
drop policy if exists user_organizations_delete on public.user_organizations;

create policy user_organizations_read on public.user_organizations
for select to authenticated
using (true);

create policy user_organizations_insert on public.user_organizations
for insert to authenticated
with check (user_id = auth.uid() or public.is_admin());

create policy user_organizations_update on public.user_organizations
for update to authenticated
using (user_id = auth.uid() or public.is_admin())
with check (user_id = auth.uid() or public.is_admin());

create policy user_organizations_delete on public.user_organizations
for delete to authenticated
using (user_id = auth.uid() or public.is_admin());

-- 2. Normalize legacy relation strings (e.g. 'Founder', 'Employee', uppercase)
--    so profile & update tabs always group organizations consistently.
update public.user_organizations
set relation = case
  when lower(btrim(coalesce(relation, ''))) in (
    'founded', 'founder', 'co-founder', 'cofounder', 'owner', 'creator'
  ) then 'founded'
  when lower(btrim(coalesce(relation, ''))) in (
    'employed', 'employee', 'staff', 'member', 'volunteer', 'intern'
  ) then 'employed'
  when nullif(btrim(coalesce(relation, '')), '') is null then 'founded'
  else lower(btrim(relation))
end
where relation is distinct from case
  when lower(btrim(coalesce(relation, ''))) in (
    'founded', 'founder', 'co-founder', 'cofounder', 'owner', 'creator'
  ) then 'founded'
  when lower(btrim(coalesce(relation, ''))) in (
    'employed', 'employee', 'staff', 'member', 'volunteer', 'intern'
  ) then 'employed'
  when nullif(btrim(coalesce(relation, '')), '') is null then 'founded'
  else lower(btrim(relation))
end;

-- 3. Backfill user_organizations links for any existing organization whose
--    creator (`added_by`) does not yet have a membership row.
insert into public.user_organizations (user_id, organization_id, relation, created_at, updated_at)
select
  o.added_by,
  o.id,
  'founded',
  o.created_at,
  o.updated_at
from public.organizations o
join public.profiles p on p.id = o.added_by
where o.added_by is not null
  and not exists (
    select 1
    from public.user_organizations uo
    where uo.user_id = o.added_by
      and uo.organization_id = o.id
  )
on conflict (user_id, organization_id) do nothing;

-- 4. Keep 1:1 peer resolution resilient in list_my_conversations() by preferring
--    approved members while still resolving any non-rejected peer row.
create or replace function public.list_my_conversations()
returns table (
  id uuid,
  type public.conversation_type,
  name text,
  description text,
  interests text[],
  created_at timestamptz,
  member_count integer,
  my_role public.conversation_member_role,
  my_status public.membership_status,
  peer jsonb,
  last_message jsonb
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with visible as (
    select c.*
    from public.conversations c
    where c.type in ('community'::public.conversation_type, 'group'::public.conversation_type)
       or public.is_conversation_subscribed(c.id)
  )
  select
    c.id,
    c.type,
    c.name,
    c.description,
    c.interests,
    c.created_at,
    (
      select count(*)::int
      from public.conversation_members m
      where m.conversation_id = c.id
        and m.status = 'approved'::public.membership_status
    ) as member_count,
    mine.role as my_role,
    mine.status as my_status,
    case
      when c.type = 'private'::public.conversation_type then (
        select jsonb_build_object(
          'id', peer.id,
          'first_name', peer.first_name,
          'last_name', peer.last_name,
          'avatar_path', peer.avatar_path
        )
        from public.conversation_members pm
        join public.profiles peer on peer.id = pm.user_id
        where pm.conversation_id = c.id
          and pm.user_id <> auth.uid()
        order by
          (pm.status = 'approved'::public.membership_status) desc,
          peer.first_name
        limit 1
      )
      else null
    end as peer,
    case
      when c.type = 'group'::public.conversation_type and mine.user_id is null then null
      else (
        select jsonb_build_object(
          'content', lm.content,
          'created_at', lm.created_at,
          'sender_id', lm.sender_id
        )
        from public.messages lm
        where lm.conversation_id = c.id
        order by lm.created_at desc
        limit 1
      )
    end as last_message
  from visible c
  left join public.conversation_members mine
    on mine.conversation_id = c.id
   and mine.user_id = auth.uid()
  order by
    coalesce(
      (
        select lm.created_at
        from public.messages lm
        where lm.conversation_id = c.id
        order by lm.created_at desc
        limit 1
      ),
      c.created_at
    ) desc;
$$;

grant execute on function public.list_my_conversations() to authenticated;
revoke all on function public.list_my_conversations() from public, anon;
