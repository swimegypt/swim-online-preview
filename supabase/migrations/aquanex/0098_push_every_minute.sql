-- the family should hear about a session while it still matters: every minute, not every five
do $$
declare v_id bigint;
begin
  select jobid into v_id from cron.job where jobname = 'aquanex-push';
  if v_id is not null then
    perform cron.alter_job(job_id := v_id, schedule := '* * * * *');
  end if;
end $$;
