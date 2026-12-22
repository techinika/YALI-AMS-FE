-- Supabase Cron invokes the Edge workers via pg_net. Secrets are resolved at
-- execution time so rotations do not require changing a cron job or migration.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

create schema if not exists ams_jobs;
revoke all on schema ams_jobs from public, anon, authenticated;
create function ams_jobs.invoke_worker(worker text) returns bigint
language plpgsql set search_path=pg_catalog,pg_temp as $$
declare
  project_url text;
  gateway_key text;
  worker_secret text;
  payload jsonb;
begin
  if worker='admin-members' then
    if not exists(select from pgmq.q_ams_email where vt<=clock_timestamp())
       and not exists(select from public.email_queue where status='processing' and updated_at<now()-interval '5 minutes') then
      return null;
    end if;
    payload:='{"action":"dispatch-email-queue","limit":20}';
  elsif worker='embedding-worker' then
    -- This worker also checks for missing vectors when the configured model changes.
    payload:='{}';
  else
    raise exception 'Unexpected worker';
  end if;

  select rtrim(decrypted_secret,'/') into project_url from vault.decrypted_secrets where name='ams_project_url';
  select decrypted_secret into gateway_key from vault.decrypted_secrets where name='ams_anon_key';
  select decrypted_secret into worker_secret from vault.decrypted_secrets where name='ams_cron_secret';
  if project_url is null or project_url !~ '^https://[a-zA-Z0-9.-]+$'
    or nullif(gateway_key,'') is null or nullif(worker_secret,'') is null then
    raise exception 'Configure ams_project_url, ams_anon_key and ams_cron_secret in Supabase Vault';
  end if;
  return net.http_post(
    url:=project_url || '/functions/v1/' || worker,
    headers:=jsonb_build_object('Content-Type','application/json','apikey',gateway_key,
      'Authorization','Bearer '||gateway_key,'x-cron-secret',worker_secret),
    body:=payload,timeout_milliseconds:=60000
  );
end $$;
revoke execute on function ams_jobs.invoke_worker(text) from public,anon,authenticated;

-- Named jobs update the previous hourly reminder in place. Publishing and
-- retention do not depend on Resend availability or successful HTTP calls.
select cron.schedule('generate-profile-update-notifications','0 * * * *',
  'select public.generate_profile_update_notifications()');
select cron.schedule('ams-publish-campaigns','* * * * *','select public.publish_campaigns()');
select cron.schedule('ams-email-dispatch','* * * * *',
  $$select ams_jobs.invoke_worker('admin-members')$$);
select cron.schedule('ams-embedding-index','*/5 * * * *',
  $$select ams_jobs.invoke_worker('embedding-worker')$$);
select cron.schedule('ams-communication-maintenance','17 * * * *',
  'select public.communication_maintenance()');
