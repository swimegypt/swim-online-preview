-- 0007 — organization settings: logo + editable identity.
alter table public.organizations add column if not exists logo_url text;

insert into storage.buckets (id, name, public)
values ('org-logos', 'org-logos', true)
on conflict (id) do nothing;

drop policy if exists org_logos_read on storage.objects;
create policy org_logos_read on storage.objects
  for select using (bucket_id = 'org-logos');

drop policy if exists org_logos_write on storage.objects;
create policy org_logos_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'org-logos'
    and (storage.foldername(name))[1] in (
      select om.org_id::text from public.org_members om
      where om.user_id = auth.uid() and om.role in ('owner', 'manager')
    )
  );

drop policy if exists org_logos_update on storage.objects;
create policy org_logos_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'org-logos'
    and (storage.foldername(name))[1] in (
      select om.org_id::text from public.org_members om
      where om.user_id = auth.uid() and om.role in ('owner', 'manager')
    )
  );
