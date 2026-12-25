-- 0018 — packages carry an English copy so the English interface is not half Arabic.

alter table public.packages
  add column if not exists name_en text,
  add column if not exists description_en text,
  add column if not exists features_en text[] not null default '{}'::text[];

update public.packages set
  name_en = case sessions_count
    when 4 then 'Trial pack · 4 sessions'
    when 8 then '8-session pack'
    when 12 then '12-session pack'
    when 16 then '16-session pack'
    when 20 then '20-session pack'
    when 24 then '24-session pack'
    else name_en end,
  description_en = case sessions_count
    when 4 then 'For a trial or once-a-week swimming.'
    when 8 then 'The most popular choice: twice a week for a month.'
    when 12 then 'Three sessions a week with weekly level follow-up.'
    when 16 then 'Four sessions a week for regular swimmers.'
    when 20 then 'Five sessions a week, built for competition prep.'
    else 'Almost daily training for the competitive squad.' end,
  features_en = array[format('%s training sessions', sessions_count), format('Valid %s days', validity_days)]
    || case sessions_count
         when 4 then array['Coach feedback after every session']
         when 8 then array['Monthly level report', 'Priority slot booking']
         when 12 then array['Monthly level report', 'Make-up sessions']
         when 16 then array['One-to-one coach follow-up', 'Make-up sessions']
         when 20 then array['Personal training plan', 'Swim video analysis']
         else array['Personal training plan', 'Swim video analysis', 'Priority in camps']
       end
where org_id is not null;
