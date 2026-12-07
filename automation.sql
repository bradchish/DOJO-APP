-- KyuConnect: run automatic billing every day
-- Run this ONCE in Supabase > SQL Editor, AFTER deploying the "daily-billing" Edge Function.
-- Before running, replace PASTE_YOUR_CRON_SECRET below with the same long random text you saved
-- as the CRON_SECRET secret in Supabase > Edge Functions > Secrets.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Remove an earlier schedule if this is run again
select cron.unschedule(jobid) from cron.job where jobname = 'kyuconnect-daily-billing';

-- Every day at 21:00 UTC = 8am Sydney in summer (7am in winter)
select cron.schedule(
  'kyuconnect-daily-billing',
  '0 21 * * *',
  $$
  select net.http_post(
    url := 'https://lfgcqsdivjqzooetpcwc.supabase.co/functions/v1/daily-billing',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'BoozeHag12xSandew12x#!'),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

-- To check it later: select * from cron.job_run_details order by start_time desc limit 5;
