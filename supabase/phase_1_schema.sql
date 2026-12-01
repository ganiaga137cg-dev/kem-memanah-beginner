-- Kem Memanah Beginner — consolidated Phase 1 schema.
-- Apply only to the dedicated Supabase project:
-- https://supabase.com/dashboard/project/uohrazejfbmmbrzrqwbo

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  access_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create sequence public.participant_code_seq start with 1;

create table public.camps (
  id uuid primary key default gen_random_uuid(),
  camp_code text unique,
  camp_name text not null,
  location text,
  start_date date not null,
  end_date date,
  status text not null default 'draft'
    check (status in ('draft', 'planned', 'ongoing', 'completed', 'cancelled')),
  notes text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint camps_date_range_check check (end_date is null or end_date >= start_date)
);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  participant_code text not null unique default (
    'KMB-' || to_char(current_date, 'YYYY') || '-' ||
    lpad(nextval('public.participant_code_seq')::text, 5, '0')
  ),
  full_name text not null,
  gender text check (gender in ('lelaki', 'perempuan', 'tidak_dinyatakan')),
  birth_date date,
  school_name text,
  school_level text,
  guardian_name text,
  guardian_phone text,
  contact_phone text,
  notes text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.camp_participants (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete restrict,
  registration_status text not null default 'active'
    check (registration_status in ('active', 'completed', 'withdrawn')),
  registered_at timestamptz not null default now(),
  notes text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (camp_id, participant_id)
);

create table public.training_sessions (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps(id) on delete cascade,
  session_title text not null,
  session_date date not null,
  session_type text not null default 'latihan'
    check (session_type in ('latihan', 'ujian', 'perlawanan', 'lain_lain')),
  start_time time,
  end_time time,
  venue text,
  status text not null default 'planned'
    check (status in ('planned', 'completed', 'cancelled')),
  notes text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint training_sessions_time_check check (
    start_time is null or end_time is null or end_time > start_time
  ),
  unique (id, camp_id)
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null,
  session_id uuid not null,
  participant_id uuid not null,
  attendance_status text not null
    check (attendance_status in ('hadir', 'tidak_hadir', 'lewat', 'bersebab')),
  remarks text,
  marked_by uuid references public.profiles(id) on delete set null default auth.uid(),
  marked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (session_id, participant_id),
  constraint attendance_session_camp_fk
    foreign key (session_id, camp_id)
    references public.training_sessions(id, camp_id) on delete cascade,
  constraint attendance_camp_participant_fk
    foreign key (camp_id, participant_id)
    references public.camp_participants(camp_id, participant_id) on delete cascade
);

create index camps_status_start_date_idx on public.camps(status, start_date);
create index camps_created_by_idx on public.camps(created_by);
create index participants_name_idx on public.participants(full_name);
create index participants_created_by_idx on public.participants(created_by);
create index camp_participants_participant_idx on public.camp_participants(participant_id);
create index camp_participants_created_by_idx on public.camp_participants(created_by);
create index training_sessions_camp_date_idx on public.training_sessions(camp_id, session_date);
create index training_sessions_created_by_idx on public.training_sessions(created_by);
create index attendance_session_idx on public.attendance(session_id);
create index attendance_participant_idx on public.attendance(participant_id);
create index attendance_camp_participant_idx on public.attendance(camp_id, participant_id);
create index attendance_session_camp_idx on public.attendance(session_id, camp_id);
create index attendance_marked_by_idx on public.attendance(marked_by);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.assign_participant_code()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.participant_code is null or btrim(new.participant_code) = '' then
    new.participant_code :=
      'KMB-' || to_char(current_date, 'YYYY') || '-' ||
      lpad(nextval('public.participant_code_seq')::text, 5, '0');
  end if;
  return new;
end;
$$;

create or replace function public.set_attendance_marked_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.marked_at = now();
  return new;
end;
$$;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create trigger camps_set_updated_at
before update on public.camps
for each row execute function public.set_updated_at();

create trigger participants_set_updated_at
before update on public.participants
for each row execute function public.set_updated_at();

create trigger participants_assign_code
before insert on public.participants
for each row execute function public.assign_participant_code();

create trigger attendance_marked_at
before insert or update on public.attendance
for each row execute function public.set_attendance_marked_at();

create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute function public.handle_new_auth_user();

-- Explicitly grant only the required Data API privileges.
revoke all on table
  public.profiles, public.camps, public.participants, public.camp_participants,
  public.training_sessions, public.attendance
from anon, authenticated;

revoke all on sequence public.participant_code_seq from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant select, insert, update, delete on
  public.camps, public.participants, public.camp_participants,
  public.training_sessions, public.attendance
to authenticated;
grant usage, select on sequence public.participant_code_seq to authenticated;

alter table public.profiles enable row level security;
alter table public.camps enable row level security;
alter table public.participants enable row level security;
alter table public.camp_participants enable row level security;
alter table public.training_sessions enable row level security;
alter table public.attendance enable row level security;

create policy "Users can view their own profile"
on public.profiles for select to authenticated
using ((select auth.uid()) = id);

create policy "Users can update their own display name"
on public.profiles for update to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

create policy "Enabled staff can manage camps"
on public.camps for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));

create policy "Enabled staff can manage participants"
on public.participants for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));

create policy "Enabled staff can manage camp registrations"
on public.camp_participants for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));

create policy "Enabled staff can manage training sessions"
on public.training_sessions for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));

create policy "Enabled staff can manage attendance"
on public.attendance for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));

revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.assign_participant_code() from public, anon, authenticated;
revoke all on function public.set_attendance_marked_at() from public, anon, authenticated;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

-- Featured program displayed on the front page.
insert into public.camps (camp_code, camp_name, location, start_date, end_date, status, notes)
values (
  'KMB-REC-2026-S1',
  'Kem Recurve Siri 1',
  null,
  date '2026-12-08',
  date '2026-12-12',
  'planned',
  'Program utama yang dipaparkan pada halaman hadapan.'
)
on conflict (camp_code) do update
set camp_name = excluded.camp_name,
    start_date = excluded.start_date,
    end_date = excluded.end_date,
    status = excluded.status,
    notes = excluded.notes;
