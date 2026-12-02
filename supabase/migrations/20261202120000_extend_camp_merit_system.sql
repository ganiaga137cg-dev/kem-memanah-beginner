-- Merit system extension for each KEM.
-- Existing camp merit ledger and rules are extended; no parallel scoring ledger is created.

begin;

alter table public.profiles
  add column if not exists role text not null default 'coach',
  add column if not exists can_view_merit_reports boolean not null default false;

alter table public.profiles
  drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('admin', 'coach'));

-- The existing enabled account is the initial KEM administrator.
update public.profiles
set role = 'admin'
where access_enabled = true;

alter table public.profiles
  alter column role set default 'coach';

create or replace function private.is_kem_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.access_enabled = true
      and p.role = 'admin'
  );
$$;

create or replace function private.can_manage_merit()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.access_enabled = true
      and p.role in ('admin', 'coach')
  );
$$;

create or replace function private.can_view_merit_reports()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.access_enabled = true
      and (p.role = 'admin' or (p.role = 'coach' and p.can_view_merit_reports = true))
  );
$$;

grant usage on schema private to authenticated;
revoke all on function private.is_kem_admin() from public, anon;
revoke all on function private.can_manage_merit() from public, anon;
revoke all on function private.can_view_merit_reports() from public, anon;
grant execute on function private.is_kem_admin() to authenticated;
grant execute on function private.can_manage_merit() to authenticated;
grant execute on function private.can_view_merit_reports() to authenticated;

drop policy if exists "Admins can view all staff profiles" on public.profiles;
create policy "Admins can view all staff profiles"
  on public.profiles for select to authenticated
  using (private.is_kem_admin());

drop policy if exists "Admins can manage staff roles and report access" on public.profiles;
create policy "Admins can manage staff roles and report access"
  on public.profiles for update to authenticated
  using (private.is_kem_admin())
  with check (private.is_kem_admin());

create or replace function private.prevent_last_kem_admin_demotion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $
declare
  v_admin_count integer;
begin
  if old.role = 'admin' and old.access_enabled = true
     and (new.role <> 'admin' or new.access_enabled = false) then
    select count(*)::integer into v_admin_count
    from public.profiles
    where role = 'admin' and access_enabled = true and id <> old.id;
    if v_admin_count = 0 then
      raise exception 'Sekurang-kurangnya seorang Admin KEM mesti kekal aktif.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$;

drop trigger if exists profiles_prevent_last_kem_admin_demotion on public.profiles;
create trigger profiles_prevent_last_kem_admin_demotion
before update of role, access_enabled on public.profiles
for each row execute function private.prevent_last_kem_admin_demotion();

drop trigger if exists audit_profiles_merit_access on public.profiles;
create trigger audit_profiles_merit_access
after update of role, can_view_merit_reports, access_enabled on public.profiles
for each row execute function private.write_audit_log();

alter table public.participant_merit_ledger
  drop constraint if exists participant_merit_ledger_event_type_check;
alter table public.participant_merit_ledger
  add constraint participant_merit_ledger_manual_adjustment_check
  check (event_type <> 'manual_adjustment' or (points between -1000 and 1000 and nullif(trim(note), '') is not null));

alter table public.participant_merit_ledger
  add constraint participant_merit_ledger_event_type_check
  check (event_type = any (array[
    'late',
    'attendance_present',
    'attendance_punctual',
    'attendance_late',
    'attendance_absent',
    'arrows_target_met',
    'arrows_below_target',
    'scoring_points',
    'er_points',
    'jogging_points',
    'coach_assessment',
    'manual_adjustment'
  ]::text[]));

-- A shortfall in arrow count carries no merit and no penalty.
alter table public.camp_merit_rules
  alter column daily_arrow_target set default 250,
  alter column arrows_target_points set default 1,
  alter column arrows_below_points set default 0,
  alter column late_penalty set default -1;
update public.camp_merit_rules
set daily_arrow_target = 250,
    arrows_target_points = 1,
    arrows_below_points = 0,
    late_penalty = -1;

insert into public.camp_merit_rules
  (camp_id, daily_arrow_target, arrows_target_points, arrows_below_points, late_penalty)
select id, 250, 1, 0, -1 from public.camps
on conflict (camp_id) do nothing;

create or replace function private.create_default_camp_merit_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $
begin
  insert into public.camp_merit_rules
    (camp_id, daily_arrow_target, arrows_target_points, arrows_below_points, late_penalty)
  values (new.id, 250, 1, 0, -1)
  on conflict (camp_id) do nothing;
  return new;
end;
$;

drop trigger if exists camps_create_default_merit_rules on public.camps;
create trigger camps_create_default_merit_rules
after insert on public.camps
for each row execute function private.create_default_camp_merit_rules();

delete from public.participant_merit_ledger
where event_type = 'arrows_below_target';

-- Replace the old late-only calculation with the full attendance rule:
-- present +1; punctual +1; late -1; absent (including excused absence) -1.
create or replace function public.sync_late_merit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_camp_id uuid;
  v_participant_id uuid;
  v_session_id uuid;
  v_status text;
begin
  if tg_op = 'DELETE' then
    v_camp_id := old.camp_id;
    v_participant_id := old.participant_id;
    v_session_id := old.session_id;
    delete from public.participant_merit_ledger
    where camp_id = v_camp_id and participant_id = v_participant_id
      and source_key = v_session_id::text
      and event_type in ('late', 'attendance_present', 'attendance_punctual', 'attendance_late', 'attendance_absent');
    return old;
  end if;

  v_camp_id := new.camp_id;
  v_participant_id := new.participant_id;
  v_session_id := new.session_id;
  v_status := new.attendance_status;

  delete from public.participant_merit_ledger
  where camp_id = v_camp_id and participant_id = v_participant_id
    and source_key = v_session_id::text
    and event_type in ('late', 'attendance_present', 'attendance_punctual', 'attendance_late', 'attendance_absent');

  if v_status = 'hadir' then
    insert into public.participant_merit_ledger (camp_id, participant_id, event_type, source_key, points, note)
    values
      (v_camp_id, v_participant_id, 'attendance_present', v_session_id::text, 1, 'Hadir sesi latihan'),
      (v_camp_id, v_participant_id, 'attendance_punctual', v_session_id::text, 1, 'Hadir tepat masa');
  elsif v_status = 'lewat' then
    insert into public.participant_merit_ledger (camp_id, participant_id, event_type, source_key, points, note)
    values
      (v_camp_id, v_participant_id, 'attendance_present', v_session_id::text, 1, 'Hadir sesi latihan'),
      (v_camp_id, v_participant_id, 'attendance_late', v_session_id::text, -1, 'Penalti lewat hadir');
  elsif v_status in ('tidak_hadir', 'bersebab') then
    insert into public.participant_merit_ledger (camp_id, participant_id, event_type, source_key, points, note)
    values (v_camp_id, v_participant_id, 'attendance_absent', v_session_id::text, -1, 'Tidak hadir sesi latihan');
  end if;

  return new;
end;
$$;

drop trigger if exists attendance_sync_late_merit on public.attendance;
create trigger attendance_sync_late_merit
after insert or update or delete on public.attendance
for each row execute function public.sync_late_merit();

-- Rebuild historical attendance merit under the agreed formula.
delete from public.participant_merit_ledger
where event_type in ('late', 'attendance_present', 'attendance_punctual', 'attendance_late', 'attendance_absent');

insert into public.participant_merit_ledger (camp_id, participant_id, event_type, source_key, points, note)
select camp_id, participant_id, 'attendance_present', session_id::text, 1, 'Hadir sesi latihan'
from public.attendance
where attendance_status in ('hadir', 'lewat')
on conflict (camp_id, participant_id, event_type, source_key)
do update set points = excluded.points, note = excluded.note;

insert into public.participant_merit_ledger (camp_id, participant_id, event_type, source_key, points, note)
select camp_id, participant_id, 'attendance_punctual', session_id::text, 1, 'Hadir tepat masa'
from public.attendance
where attendance_status = 'hadir'
on conflict (camp_id, participant_id, event_type, source_key)
do update set points = excluded.points, note = excluded.note;

insert into public.participant_merit_ledger (camp_id, participant_id, event_type, source_key, points, note)
select camp_id, participant_id, 'attendance_late', session_id::text, -1, 'Penalti lewat hadir'
from public.attendance
where attendance_status = 'lewat'
on conflict (camp_id, participant_id, event_type, source_key)
do update set points = excluded.points, note = excluded.note;

insert into public.participant_merit_ledger (camp_id, participant_id, event_type, source_key, points, note)
select camp_id, participant_id, 'attendance_absent', session_id::text, -1, 'Tidak hadir sesi latihan'
from public.attendance
where attendance_status in ('tidak_hadir', 'bersebab')
on conflict (camp_id, participant_id, event_type, source_key)
do update set points = excluded.points, note = excluded.note;

drop policy if exists "Enabled staff manage camp merit rules" on public.camp_merit_rules;
drop policy if exists "Staff read camp merit rules" on public.camp_merit_rules;
create policy "Staff read camp merit rules"
  on public.camp_merit_rules for select to authenticated
  using (private.can_manage_merit());
drop policy if exists "Admins manage camp merit rules" on public.camp_merit_rules;
create policy "Admins manage camp merit rules"
  on public.camp_merit_rules for all to authenticated
  using (private.is_kem_admin())
  with check (private.is_kem_admin());

drop policy if exists "Enabled staff manage arrow counts" on public.participant_daily_arrow_counts;
create policy "Enabled staff manage arrow counts"
  on public.participant_daily_arrow_counts for all to authenticated
  using (private.can_manage_merit())
  with check (private.can_manage_merit());

-- Arrow-count merit is awarded only after coach verification and reaching 250 arrows.
create or replace function public.sync_arrow_count_merit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_camp_id uuid;
  v_participant_id uuid;
  v_record_date date;
  v_total_arrows integer;
  v_status text;
  v_target integer := 250;
  v_points integer := 1;
begin
  if tg_op = 'DELETE' then
    v_camp_id := old.camp_id;
    v_participant_id := old.participant_id;
    v_record_date := old.record_date;
    delete from public.participant_merit_ledger
    where camp_id = v_camp_id and participant_id = v_participant_id
      and event_type in ('arrows_target_met', 'arrows_below_target')
      and source_key = v_record_date::text;
    return old;
  end if;

  v_camp_id := new.camp_id;
  v_participant_id := new.participant_id;
  v_record_date := new.record_date;
  v_total_arrows := new.total_arrows;
  v_status := new.status;

  select daily_arrow_target, arrows_target_points
  into v_target, v_points
  from public.camp_merit_rules
  where camp_id = v_camp_id;

  delete from public.participant_merit_ledger
  where camp_id = v_camp_id and participant_id = v_participant_id
    and event_type in ('arrows_target_met', 'arrows_below_target')
    and source_key = v_record_date::text;

  if v_status = 'verified' and v_total_arrows >= coalesce(v_target, 250) then
    insert into public.participant_merit_ledger
      (camp_id, participant_id, event_type, source_key, points, note)
    values
      (v_camp_id, v_participant_id, 'arrows_target_met', v_record_date::text,
       coalesce(v_points, 1), 'Mencapai sekurang-kurangnya 250 anak panah');
  end if;

  return new;
end;
$$;

drop trigger if exists daily_arrow_counts_sync_merit on public.participant_daily_arrow_counts;
create trigger daily_arrow_counts_sync_merit
after insert or update or delete on public.participant_daily_arrow_counts
for each row execute function public.sync_arrow_count_merit();

create table if not exists public.participant_jogging_submissions (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null,
  participant_id uuid not null,
  activity_date date not null default ((now() at time zone 'Asia/Kuala_Lumpur')::date),
  distance_km numeric(2,1) not null check (distance_km in (2.5, 4.8)),
  duration_seconds integer not null check (duration_seconds > 0 and duration_seconds <= 86400),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  participant_note text,
  coach_note text,
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint jogging_camp_participant_fk
    foreign key (camp_id, participant_id)
    references public.camp_participants(camp_id, participant_id) on delete cascade,
  constraint jogging_once_per_distance_per_day
    unique (camp_id, participant_id, activity_date, distance_km)
);

create index if not exists participant_jogging_camp_status_idx
  on public.participant_jogging_submissions(camp_id, status, activity_date desc);

alter table public.participant_jogging_submissions enable row level security;
revoke all on public.participant_jogging_submissions from anon;
grant select on public.participant_jogging_submissions to authenticated;
revoke update on public.participant_jogging_submissions from authenticated;
grant update (status, coach_note, reviewed_by, reviewed_at) on public.participant_jogging_submissions to authenticated;
drop policy if exists "Coaches can review jogging submissions" on public.participant_jogging_submissions;
create policy "Coaches can review jogging submissions"
  on public.participant_jogging_submissions for select to authenticated
  using (private.can_manage_merit());
drop policy if exists "Coaches can update jogging submissions" on public.participant_jogging_submissions;
create policy "Coaches can update jogging submissions"
  on public.participant_jogging_submissions for update to authenticated
  using (private.is_kem_admin() or (private.can_manage_merit() and status = 'pending'))
  with check (private.can_manage_merit() and reviewed_by = (select auth.uid()));
drop policy if exists "Service role manages jogging submissions" on public.participant_jogging_submissions;
create policy "Service role manages jogging submissions"
  on public.participant_jogging_submissions for all to service_role
  using (true) with check (true);

create or replace function public.sync_jogging_merit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_points integer := 0;
  v_camp_id uuid;
  v_participant_id uuid;
  v_id uuid;
  v_status text;
  v_distance numeric;
  v_duration integer;
begin
  if tg_op = 'DELETE' then
    delete from public.participant_merit_ledger
    where event_type = 'jogging_points' and source_key = old.id::text
      and camp_id = old.camp_id and participant_id = old.participant_id;
    return old;
  end if;

  v_camp_id := new.camp_id;
  v_participant_id := new.participant_id;
  v_id := new.id;
  v_status := new.status;
  v_distance := new.distance_km;
  v_duration := new.duration_seconds;

  delete from public.participant_merit_ledger
  where event_type = 'jogging_points' and source_key = v_id::text
    and camp_id = v_camp_id and participant_id = v_participant_id;

  if v_status = 'approved' then
    if v_distance = 2.5 then
      v_points := 1 + case when v_duration < 900 then 1 else 0 end;
    elsif v_distance = 4.8 then
      v_points := 2 + case when v_duration < 2400 then 2 else 0 end;
    end if;

    insert into public.participant_merit_ledger
      (camp_id, participant_id, event_type, source_key, points, note, created_by)
    values
      (v_camp_id, v_participant_id, 'jogging_points', v_id::text, v_points,
       'Jogging ' || v_distance::text || ' km · ' || v_duration::text || ' saat', new.reviewed_by);
  end if;

  return new;
end;
$$;

drop trigger if exists jogging_submissions_sync_merit on public.participant_jogging_submissions;
create trigger jogging_submissions_sync_merit
after insert or update or delete on public.participant_jogging_submissions
for each row execute function public.sync_jogging_merit();

drop trigger if exists jogging_submissions_set_updated_at on public.participant_jogging_submissions;
create trigger jogging_submissions_set_updated_at
before update on public.participant_jogging_submissions
for each row execute function public.set_updated_at();

drop trigger if exists audit_participant_jogging_submissions on public.participant_jogging_submissions;
create trigger audit_participant_jogging_submissions
after insert or update or delete on public.participant_jogging_submissions
for each row execute function private.write_audit_log();

create table if not exists public.participant_coach_assessments (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null,
  participant_id uuid not null,
  rating integer not null check (rating between 1 and 10),
  note text,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint coach_assessment_camp_participant_fk
    foreign key (camp_id, participant_id)
    references public.camp_participants(camp_id, participant_id) on delete cascade
);

create index if not exists participant_coach_assessments_camp_participant_idx
  on public.participant_coach_assessments(camp_id, participant_id, created_at desc);

alter table public.participant_coach_assessments enable row level security;
grant select, insert on public.participant_coach_assessments to authenticated;
drop policy if exists "Staff can view coach assessments" on public.participant_coach_assessments;
create policy "Staff can view coach assessments"
  on public.participant_coach_assessments for select to authenticated
  using (private.can_view_merit_reports());
drop policy if exists "Coaches can create assessments" on public.participant_coach_assessments;
create policy "Coaches can create assessments"
  on public.participant_coach_assessments for insert to authenticated
  with check (private.can_manage_merit() and created_by = (select auth.uid()));
drop policy if exists "Service role manages coach assessments" on public.participant_coach_assessments;
create policy "Service role manages coach assessments"
  on public.participant_coach_assessments for all to service_role
  using (true) with check (true);

create or replace function public.add_coach_assessment_merit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.participant_merit_ledger
    (camp_id, participant_id, event_type, source_key, points, note, created_by)
  values
    (new.camp_id, new.participant_id, 'coach_assessment', new.id::text,
     new.rating, coalesce(nullif(new.note, ''), 'Penilaian jurulatih'), new.created_by)
  on conflict (camp_id, participant_id, event_type, source_key)
  do update set points = excluded.points, note = excluded.note, created_by = excluded.created_by;
  return new;
end;
$$;

drop trigger if exists coach_assessments_add_merit on public.participant_coach_assessments;
create trigger coach_assessments_add_merit
after insert on public.participant_coach_assessments
for each row execute function public.add_coach_assessment_merit();

drop trigger if exists audit_participant_coach_assessments on public.participant_coach_assessments;
create trigger audit_participant_coach_assessments
after insert on public.participant_coach_assessments
for each row execute function private.write_audit_log();

-- Coaches can read the ledger and review submissions. Only Admin can write manual adjustments.
drop policy if exists "Enabled staff manage merit ledger" on public.participant_merit_ledger;
drop policy if exists "Enabled staff read merit ledger" on public.participant_merit_ledger;
create policy "Enabled staff read merit ledger"
  on public.participant_merit_ledger for select to authenticated
  using (private.can_view_merit_reports());
drop policy if exists "Admins insert manual merit adjustments" on public.participant_merit_ledger;
create policy "Admins insert manual merit adjustments"
  on public.participant_merit_ledger for insert to authenticated
  with check (private.is_kem_admin() and event_type = 'manual_adjustment'
    and created_by = (select auth.uid()) and nullif(trim(note), '') is not null);
drop policy if exists "Admins update merit ledger" on public.participant_merit_ledger;
create policy "Admins update merit ledger"
  on public.participant_merit_ledger for update to authenticated
  using (private.is_kem_admin()) with check (private.is_kem_admin());
drop policy if exists "Admins delete merit ledger" on public.participant_merit_ledger;
create policy "Admins delete merit ledger"
  on public.participant_merit_ledger for delete to authenticated
  using (private.is_kem_admin());

-- ER merit is awarded only after the full round-robin schedule is complete.
-- The existing ER leaderboard ranks athletes by wins; equal wins share a rank.
create or replace function public.sync_er_ranking_merit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_camp_id uuid;
  v_participant_count integer;
  v_expected_matches integer;
  v_match_count integer;
  v_pending_count integer;
begin
  if tg_op = 'DELETE' then
    v_camp_id := old.camp_id;
  else
    v_camp_id := new.camp_id;
  end if;

  select count(*)::integer into v_participant_count
  from public.camp_participants
  where camp_id = v_camp_id and registration_status in ('active', 'completed');

  v_expected_matches := (v_participant_count * (v_participant_count - 1)) / 2;

  select
    count(*) filter (where participant_b_id is not null)::integer,
    count(*) filter (
      where participant_b_id is not null
        and status not in ('completed', 'walkover')
    )::integer
  into v_match_count, v_pending_count
  from public.er_matches
  where camp_id = v_camp_id;

  delete from public.participant_merit_ledger
  where camp_id = v_camp_id and event_type = 'er_points'
    and source_key = 'round-robin-final';

  if v_expected_matches = 0 or v_match_count <> v_expected_matches or v_pending_count > 0 then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  insert into public.participant_merit_ledger
    (camp_id, participant_id, event_type, source_key, points, note)
  select
    v_camp_id,
    ranked.participant_id,
    'er_points',
    'round-robin-final',
    case ranked.er_rank when 1 then 6 when 2 then 5 when 3 then 4 when 4 then 3 when 5 then 2 when 6 then 1 else 0 end,
    'Ranking akhir Elimination Round: kedudukan ' || ranked.er_rank::text
  from (
    select
      participant_id,
      rank() over (order by er_wins desc)::integer as er_rank
    from public.camp_participant_rankings
    where camp_id = v_camp_id and er_matches_played > 0
  ) ranked
  where ranked.er_rank between 1 and 6
  on conflict (camp_id, participant_id, event_type, source_key)
  do update set points = excluded.points, note = excluded.note;

  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

drop trigger if exists er_matches_sync_merit on public.er_matches;
create trigger er_matches_sync_merit
after insert or update or delete on public.er_matches
for each row execute function public.sync_er_ranking_merit();

revoke update on public.profiles from authenticated;
grant update (display_name, updated_at) on public.profiles to authenticated;

create or replace function public.admin_update_staff_access(
  p_user_id uuid,
  p_role text,
  p_can_view_merit_reports boolean,
  p_access_enabled boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $
begin
  if not private.is_kem_admin() then
    raise exception 'Hanya Admin boleh mengurus akses staf.' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'coach') then
    raise exception 'Peranan staf tidak sah.' using errcode = '22023';
  end if;
  update public.profiles
  set role = p_role,
      can_view_merit_reports = case when p_role = 'admin' then false else coalesce(p_can_view_merit_reports, false) end,
      access_enabled = coalesce(p_access_enabled, false)
  where id = p_user_id;
  if not found then
    raise exception 'Akaun staf tidak ditemui.' using errcode = 'P0002';
  end if;
end;
$;

revoke all on function public.admin_update_staff_access(uuid, text, boolean, boolean) from public, anon;
grant execute on function public.admin_update_staff_access(uuid, text, boolean, boolean) to authenticated;

create table if not exists public.camp_final_merit_reports (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps(id) on delete cascade,
  version_number integer not null check (version_number > 0),
  snapshot jsonb not null,
  generated_by uuid references public.profiles(id) on delete set null,
  generated_at timestamptz not null default now(),
  unique (camp_id, version_number)
);

alter table public.camp_final_merit_reports enable row level security;
grant select on public.camp_final_merit_reports to authenticated;
drop policy if exists "Authorized staff can view final merit reports" on public.camp_final_merit_reports;
create policy "Authorized staff can view final merit reports"
  on public.camp_final_merit_reports for select to authenticated
  using (private.can_view_merit_reports());

drop trigger if exists audit_camp_final_merit_reports on public.camp_final_merit_reports;
create trigger audit_camp_final_merit_reports
after insert on public.camp_final_merit_reports
for each row execute function private.write_audit_log();

create or replace function public.generate_camp_merit_report(p_camp_id uuid)
returns table(report_id uuid, version_number integer, generated_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_version integer;
  v_snapshot jsonb;
  v_report_id uuid;
  v_generated_at timestamptz;
begin
  if not private.is_kem_admin() then
    raise exception 'Hanya Admin boleh menjana laporan akhir KEM.' using errcode = '42501';
  end if;

  select status into v_status from public.camps where id = p_camp_id;
  if v_status is distinct from 'completed' then
    raise exception 'KEM perlu ditamatkan sebelum laporan akhir dijana.' using errcode = '22023';
  end if;

  select coalesce(max(r.version_number), 0) + 1
  into v_version
  from public.camp_final_merit_reports r
  where r.camp_id = p_camp_id;

  select jsonb_build_object(
    'camp', (select to_jsonb(c) from public.camps c where c.id = p_camp_id),
    'generated_at', now(),
    'overall', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.rank_position nulls last, r.full_name)
      from public.camp_participant_rankings r where r.camp_id = p_camp_id
    ), '[]'::jsonb),
    'male', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.rank_male nulls last, r.full_name)
      from public.camp_participant_rankings r where r.camp_id = p_camp_id and lower(trim(coalesce(r.gender, ''))) in ('lelaki', 'male', 'm')
    ), '[]'::jsonb),
    'female', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.rank_female nulls last, r.full_name)
      from public.camp_participant_rankings r where r.camp_id = p_camp_id and lower(trim(coalesce(r.gender, ''))) in ('perempuan', 'female', 'f')
    ), '[]'::jsonb),
    'merit_breakdown', coalesce((
      select jsonb_agg(to_jsonb(breakdown) order by breakdown.participant_id, breakdown.event_type)
      from (
        select l.participant_id, l.event_type, sum(l.points)::integer as points
        from public.participant_merit_ledger l
        where l.camp_id = p_camp_id
        group by l.participant_id, l.event_type
      ) breakdown
    ), '[]'::jsonb)
  ) into v_snapshot;

  insert into public.camp_final_merit_reports as inserted_report
    (camp_id, version_number, snapshot, generated_by)
  values (p_camp_id, v_version, v_snapshot, (select auth.uid()))
  returning inserted_report.id, inserted_report.generated_at
  into v_report_id, v_generated_at;

  return query select v_report_id, v_version, v_generated_at;
end;
$$;

revoke all on function public.generate_camp_merit_report(uuid) from public, anon;
grant execute on function public.generate_camp_merit_report(uuid) to authenticated;

-- Rebuild the shared ranking from merit points only. Overall, male and female
-- positions use RANK(), so equal totals share the same position.
create or replace view public.camp_participant_rankings
with (security_invoker = true)
as
with roster as (
  select cp.camp_id, p.id as participant_id, p.participant_code, p.full_name, p.gender
  from public.camp_participants cp
  join public.participants p on p.id = cp.participant_id
  where cp.registration_status in ('active', 'completed')
),
merit as (
  select camp_id, participant_id,
    coalesce(sum(points), 0)::integer as merit_points,
    count(*)::integer as merit_event_count
  from public.participant_merit_ledger
  group by camp_id, participant_id
),
scoring as (
  select se.camp_id, se.participant_id,
    count(*)::integer as verified_end_count,
    coalesce(sum(se.total_score), 0)::integer as verified_score_total,
    coalesce(sum(jsonb_array_length(se.arrow_scores)), 0)::integer as verified_arrow_count
  from public.scoring_ends se
  where se.verified_at is not null
  group by se.camp_id, se.participant_id
),
arrow_scoring as (
  select se.camp_id, se.participant_id,
    coalesce(sum(arrow.value::integer), 0)::integer as verified_arrow_score_sum
  from public.scoring_ends se
  cross join lateral jsonb_array_elements_text(se.arrow_scores) arrow(value)
  where se.verified_at is not null
  group by se.camp_id, se.participant_id
),
er_matches as (
  select m.camp_id, side.participant_id,
    count(*)::integer as er_matches_played,
    count(*) filter (where m.winner_participant_id = side.participant_id)::integer as er_wins
  from public.er_matches m
  cross join lateral (values (m.participant_a_id), (m.participant_b_id)) side(participant_id)
  where side.participant_id is not null
    and m.participant_b_id is not null
    and m.status = any (array['completed', 'walkover']::text[])
  group by m.camp_id, side.participant_id
),
er_set_points as (
  select m.camp_id, side.participant_id, sum(side.set_points)::integer as er_set_points
  from public.er_match_ends e
  join public.er_matches m on m.id = e.match_id
  cross join lateral (values (m.participant_a_id, e.set_points_a), (m.participant_b_id, e.set_points_b)) side(participant_id, set_points)
  where side.participant_id is not null
  group by m.camp_id, side.participant_id
),
base as (
  select r.camp_id, r.participant_id, r.participant_code, r.full_name, r.gender,
    coalesce(me.merit_points, 0) as merit_points,
    coalesce(me.merit_event_count, 0) as merit_event_count,
    coalesce(sc.verified_end_count, 0) as verified_end_count,
    coalesce(sc.verified_arrow_count, 0) as verified_arrow_count,
    coalesce(sc.verified_score_total, 0) as verified_score_total,
    coalesce(ars.verified_arrow_score_sum, 0) as verified_arrow_score_sum,
    case when coalesce(sc.verified_arrow_count, 0) > 0
      then round(ars.verified_arrow_score_sum::numeric / sc.verified_arrow_count::numeric, 2)
      else null::numeric end as average_arrow_score,
    coalesce(em.er_matches_played, 0) as er_matches_played,
    coalesce(em.er_wins, 0) as er_wins,
    case when coalesce(em.er_matches_played, 0) > 0
      then round(100.0 * em.er_wins::numeric / em.er_matches_played::numeric, 1)
      else null::numeric end as er_win_rate,
    coalesce(es.er_set_points, 0) as er_set_points
  from roster r
  left join merit me on me.camp_id = r.camp_id and me.participant_id = r.participant_id
  left join scoring sc on sc.camp_id = r.camp_id and sc.participant_id = r.participant_id
  left join arrow_scoring ars on ars.camp_id = r.camp_id and ars.participant_id = r.participant_id
  left join er_matches em on em.camp_id = r.camp_id and em.participant_id = r.participant_id
  left join er_set_points es on es.camp_id = r.camp_id and es.participant_id = r.participant_id
),
ranked as (
  select b.*,
    rank() over (partition by b.camp_id order by b.merit_points desc)::integer as calculated_rank,
    rank() over (
      partition by b.camp_id,
        case
          when lower(trim(coalesce(b.gender, ''))) in ('lelaki', 'male', 'm') then 'male'
          when lower(trim(coalesce(b.gender, ''))) in ('perempuan', 'female', 'f') then 'female'
          else 'other'
        end
      order by b.merit_points desc
    )::integer as category_rank
  from base b
)
select
  camp_id, participant_id, participant_code, full_name, gender, merit_points,
  verified_end_count, verified_arrow_count, verified_score_total, average_arrow_score,
  er_matches_played, er_wins, er_win_rate, er_set_points,
  calculated_rank as rank_position,
  case when lower(trim(coalesce(gender, ''))) in ('lelaki', 'male', 'm') then category_rank else null::integer end as rank_male,
  case when lower(trim(coalesce(gender, ''))) in ('perempuan', 'female', 'f') then category_rank else null::integer end as rank_female
from ranked;

create or replace function public.get_camp_participant_rankings(p_camp_id uuid)
returns setof public.camp_participant_rankings
language plpgsql
stable
security definer
set search_path = ''
as $
begin
  if not private.can_view_merit_reports() then
    raise exception 'Laporan merit hanya untuk Admin dan jurulatih yang diberi akses.' using errcode = '42501';
  end if;
  return query
    select * from public.camp_participant_rankings
    where camp_id = p_camp_id;
end;
$;

revoke all on function public.get_camp_participant_rankings(uuid) from public, anon;
grant execute on function public.get_camp_participant_rankings(uuid) to authenticated;

revoke all on public.camp_participant_rankings from anon, authenticated;
grant select on public.camp_participant_rankings to service_role;

commit;
