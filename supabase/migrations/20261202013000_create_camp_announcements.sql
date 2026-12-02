create table public.camp_announcements (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  message text not null check (char_length(btrim(message)) between 1 and 4000),
  category text not null default 'general'
    check (category in ('general', 'schedule', 'urgent', 'equipment')),
  publish_at timestamptz not null default now(),
  expires_at timestamptz,
  is_published boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint camp_announcements_expiry_after_publish
    check (expires_at is null or expires_at > publish_at)
);
create index camp_announcements_camp_publish_idx
  on public.camp_announcements (camp_id, publish_at desc);
alter table public.camp_announcements enable row level security;
create policy "Enabled staff can manage camp announcements"
on public.camp_announcements for all to authenticated
using (exists (
  select 1 from public.profiles p
  where p.id = (select auth.uid()) and p.access_enabled = true
))
with check (exists (
  select 1 from public.profiles p
  where p.id = (select auth.uid()) and p.access_enabled = true
));
revoke all on table public.camp_announcements from anon;
grant select, insert, update, delete on table public.camp_announcements to authenticated;
grant select, insert, update, delete on table public.camp_announcements to service_role;
