-- Populate suggested action chains on notification_templates that only have
-- null or legacy single-word placeholder links, without overwriting custom edits.

update public.notification_templates
set link = 'confirm+organizations+members'
where usage = 'signup'
  and (link is null or btrim(link) = '' or lower(btrim(link)) = 'signup');

update public.notification_templates
set link = 'confirm+organizations+decline'
where usage = 'update'
  and (link is null or btrim(link) = '' or lower(btrim(link)) = 'update');

update public.notification_templates
set link = 'login+members+groups'
where usage = 'updated'
  and (link is null or btrim(link) = '' or lower(btrim(link)) = 'updated');

update public.notification_templates
set link = 'login+settings+decline'
where usage = 'confirm'
  and (link is null or btrim(link) = '');

update public.notification_templates
set link = 'confirm+settings+decline'
where usage = 'decline'
  and (link is null or btrim(link) = '');
