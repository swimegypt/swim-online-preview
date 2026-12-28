-- 0092 — the sender's clock. Every five minutes the database asks the push function
-- to drain the notification outbox; the function encrypts each row for each phone
-- and hands it to the browser's push service.
--
-- What this file does not carry is anything secret: the function's URL and the key it
-- is called with live in the vault, one row each, set per environment. Without them
-- the job is a no-op instead of a failure, so a database restored somewhere new stays
-- quiet until it is told where to send.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- the same job name is replaced, never duplicated
select cron.unschedule('aquanex-push') where exists (select 1 from cron.job where jobname = 'aquanex-push');

select cron.schedule('aquanex-push', '*/5 * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'push_sender_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'push_service_key')),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000)
   where exists (select 1 from vault.decrypted_secrets where name = 'push_sender_url')
     and exists (select 1 from vault.decrypted_secrets where name = 'push_service_key');
$job$);
