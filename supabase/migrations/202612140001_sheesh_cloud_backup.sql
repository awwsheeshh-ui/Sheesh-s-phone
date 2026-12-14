-- Optional email-authenticated cloud backups for Sheesh's Phone.
-- Every archive is client-encrypted before upload. Never store plaintext backup payloads.
create table if not exists public.sheesh_cloud_backups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  backup_id text not null,
  file_name text not null,
  storage_path text not null unique,
  created_at timestamptz not null default now(),
  app_version text not null,
  format_version integer not null,
  backup_type text not null check (backup_type in ('full','incremental')),
  base_backup_id text,
  parent_backup_id text,
  sequence_number integer not null default 1 check (sequence_number > 0),
  size_bytes bigint not null check (size_bytes >= 0),
  sha256 text not null,
  encrypted boolean not null default true check (encrypted = true),
  encryption_mode text not null check (encryption_mode = 'aes-256-gcm-pbkdf2'),
  module_count integer not null default 0 check (module_count >= 0),
  record_count integer not null default 0 check (record_count >= 0),
  description text not null default '',
  unique (owner_id, backup_id)
);

alter table public.sheesh_cloud_backups enable row level security;

create policy "Users can read their own Sheesh backups"
on public.sheesh_cloud_backups for select
to authenticated
using (owner_id = (select auth.uid()));

create policy "Users can create their own Sheesh backups"
on public.sheesh_cloud_backups for insert
to authenticated
with check (owner_id = (select auth.uid()));

create policy "Users can delete their own Sheesh backups"
on public.sheesh_cloud_backups for delete
to authenticated
using (owner_id = (select auth.uid()));

-- Explicit table grants are required separately from RLS policies.
grant select, insert, delete on table public.sheesh_cloud_backups to authenticated;

insert into storage.buckets (id, name, public)
values ('sheesh-cloud-backups', 'sheesh-cloud-backups', false)
on conflict (id) do update set public = false;

create policy "Users can read their own Sheesh backup objects"
on storage.objects for select
to authenticated
using (
  bucket_id = 'sheesh-cloud-backups'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Users can upload their own Sheesh backup objects"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'sheesh-cloud-backups'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Users can delete their own Sheesh backup objects"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'sheesh-cloud-backups'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
