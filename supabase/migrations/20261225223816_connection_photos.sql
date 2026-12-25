-- Connect CRM: one optional profile photo per connection, kept in a private Storage bucket.
-- Files live at <owner id>/<connection id>/<random>.jpg. The app re-encodes every photo to a
-- small JPEG in the browser (which also drops embedded metadata such as GPS location), so the
-- bucket only accepts small JPEGs.

alter table public.connections
  add column photo_path text,
  add constraint connections_photo_path_own_folder
    check (photo_path is null or (length(photo_path) <= 200 and photo_path like owner_id::text || '/%'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('connection-photos', 'connection-photos', false, 1048576, array['image/jpeg'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Each account reaches only its own folder, and only with MFA when MFA is enrolled (as 0003).
-- No update policy: every upload gets a new file name, so files are never overwritten.
create policy "connection photos: owner reads" on storage.objects for select to authenticated
  using (
    bucket_id = 'connection-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select public.mfa_satisfied())
  );

create policy "connection photos: owner uploads" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'connection-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select public.mfa_satisfied())
  );

create policy "connection photos: owner deletes" on storage.objects for delete to authenticated
  using (
    bucket_id = 'connection-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select public.mfa_satisfied())
  );
