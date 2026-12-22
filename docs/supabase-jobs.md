# Supabase Queues and Cron

The database migrations create two durable queues (`ams_email`, `ams_embeddings`) with `pgmq` and register jobs with `pg_cron`. The only HTTP hops are from Supabase `pg_net` to Supabase Edge Functions. Remove any old external scheduler entries. Next.js serves interactive requests and the Resend webhook; it does not run scheduled tasks.

## Deployment

1. Enable Supabase Queues, Cron, pg_net and Vault on the target project or use a migration role allowed to install those extensions. Leave the queue API unexposed. In **Vault**, create these secrets using the dashboard (no secrets in migration SQL):

   | Vault name | Value |
   |---|---|
   | `ams_project_url` | `https://<project-ref>.supabase.co` |
   | `ams_anon_key` | Project's legacy anon JWT for the Edge gateway, not a service key |
   | `ams_cron_secret` | A dedicated random secret shared only with Edge Functions |

2. Set Edge Function secrets in Supabase: `CRON_SECRET` matching `ams_cron_secret`, `APP_URL` (public frontend origin), `RESEND_API_KEY`, `EMAIL_FROM`, optional `SUPPORT_EMAIL`. Copy `AWS_BEARER_TOKEN_BEDROCK`, `BEDROCK_REGION`, `BEDROCK_EMBEDDING_MODEL`, `GEMINI_API_KEY`, `GEMINI_EMBEDDING_MODEL`, `AI_DAILY_CALL_LIMIT` from the server AI configuration. Use the same models, region and budget as the interactive app. Keep JWT verification enabled.

3. Pause old workers, run `npm run db:push`, then deploy:

   ```sh
   npx supabase functions deploy admin-members
   npx supabase functions deploy embedding-worker
   ```

4. Check **Integrations → Cron** and **Queues**. Email dispatch and inbox publication run every minute; embeddings every five minutes; reminders and retention hourly. Do not add duplicate dashboard schedules. If AI is intentionally disabled, pause `ams-embedding-index`.

## Verification

Use SQL Editor with a privileged role:

```sql
select jobname, schedule, active from cron.job;
select * from pgmq.metrics('ams_email');
select * from pgmq.metrics('ams_embeddings');
select jobid, status, return_message, start_time from cron.job_run_details order by start_time desc limit 20;
select id, status_code, timed_out, error_msg, created from net._http_response order by created desc limit 20;
```

Cron success records the asynchronous HTTP submission, not delivery. Check HTTP responses and Edge Function logs for authentication or provider errors. The email job skips idle queues. Queue messages carry IDs only. The application dashboard reads `email_queue` for delivery history, while successful transactions acknowledge messages in `pgmq`. Failed embedding batches become visible again after one hour. Model changes are backfilled by the worker. Staging tests should include one scheduled campaign, one cancellation, and one opted-in profile topic change.
