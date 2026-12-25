-- 0021 — one word for one thing: the product says «تمرين» everywhere, never «حصة».
-- Package names and descriptions are content, so they move with the code.

update public.packages set
  name = replace(replace(replace(replace(replace(name,
    'حصتان', 'تمرينان'), 'الحصص', 'التمارين'), 'حصص', 'تمارين'), 'الحصة', 'التمرين'), 'حصة', 'تمرين'),
  description = replace(replace(replace(replace(replace(coalesce(description, ''),
    'حصتان', 'تمرينان'), 'الحصص', 'التمارين'), 'حصص', 'تمارين'), 'الحصة', 'التمرين'), 'حصة', 'تمرين'),
  features = coalesce((
    select array_agg(replace(replace(replace(replace(replace(f,
      'حصتان', 'تمرينان'), 'الحصص', 'التمارين'), 'حصص', 'تمارين'), 'الحصة', 'التمرين'), 'حصة', 'تمرين'))
    from unnest(features) as f
  ), '{}'::text[])
where name like '%حص%' or coalesce(description, '') like '%حص%' or array_to_string(features, ' ') like '%حص%';

-- «8 تمارين تدريب» reads like a translation; the count alone is enough
update public.packages set
  features = coalesce((select array_agg(replace(f, ' تمارين تدريب', ' تمارين')) from unnest(features) as f), '{}'::text[])
where array_to_string(features, ' ') like '%تمارين تدريب%';
update public.packages set
  features = coalesce((select array_agg(replace(f, ' تمرين تدريب', ' تمرين')) from unnest(features) as f), '{}'::text[])
where array_to_string(features, ' ') like '%تمرين تدريب%';
