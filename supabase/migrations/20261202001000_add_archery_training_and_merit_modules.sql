-- Participant photos, daily arrow count, merit ledger, scoring ends and ER matches.
alter table public.participants add column if not exists photo_path text;

create table if not exists public.camp_merit_rules (
  camp_id uuid primary key references public.camps(id) on delete cascade,
  daily_arrow_target integer not null default 250 check (daily_arrow_target between 1 and 2000),
  late_penalty integer not null default -1 check (late_penalty <= 0 and late_penalty >= -100),
  arrows_target_points integer not null default 1 check (arrows_target_points between 0 and 100),
  arrows_below_points integer not null default -1 check (arrows_below_points <= 0 and arrows_below_points >= -100),
  updated_at timestamptz not null default now()
);
create table if not exists public.participant_daily_arrow_counts (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps(id) on delete cascade,
  participant_id uuid not null,
  record_date date not null,
  total_arrows integer not null check (total_arrows >= 0 and total_arrows <= 5000),
  status text not null default 'submitted' check (status in ('submitted','verified','rejected')),
  participant_note text, coach_note text, submitted_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (camp_id, participant_id, record_date),
  constraint daily_arrows_camp_participant_fk foreign key (camp_id, participant_id)
    references public.camp_participants(camp_id, participant_id) on delete cascade
);
create table if not exists public.participant_merit_ledger (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps(id) on delete cascade,
  participant_id uuid not null,
  event_type text not null check (event_type in ('late','arrows_target_met','arrows_below_target','scoring_points','er_points','manual_adjustment')),
  source_key text not null, points integer not null, note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (camp_id, participant_id, event_type, source_key),
  constraint merit_camp_participant_fk foreign key (camp_id, participant_id)
    references public.camp_participants(camp_id, participant_id) on delete cascade
);
create table if not exists public.scoring_ends (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps(id) on delete cascade,
  session_id uuid not null, participant_id uuid not null,
  distance_m integer not null check (distance_m between 5 and 90),
  set_number integer not null default 1 check (set_number between 1 and 100),
  end_number integer not null default 1 check (end_number between 1 and 100),
  arrow_scores jsonb not null check (jsonb_typeof(arrow_scores) = 'array' and jsonb_array_length(arrow_scores) between 1 and 12),
  total_score integer not null default 0 check (total_score between 0 and 120),
  remarks text, verified_by uuid references public.profiles(id) on delete set null, verified_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (camp_id, session_id, participant_id, distance_m, set_number, end_number),
  constraint scoring_end_session_camp_fk foreign key (session_id, camp_id)
    references public.training_sessions(id, camp_id) on delete cascade,
  constraint scoring_end_camp_participant_fk foreign key (camp_id, participant_id)
    references public.camp_participants(camp_id, participant_id) on delete cascade
);
create table if not exists public.er_matches (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps(id) on delete cascade,
  stage_name text not null, match_number integer not null check (match_number > 0),
  participant_a_id uuid not null, participant_b_id uuid,
  score_a integer check (score_a is null or score_a >= 0),
  score_b integer check (score_b is null or score_b >= 0),
  winner_participant_id uuid, scheduled_at timestamptz, venue text,
  status text not null default 'scheduled' check (status in ('scheduled','in_progress','completed','walkover','cancelled')),
  notes text, created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (camp_id, stage_name, match_number),
  check (participant_b_id is null or participant_b_id <> participant_a_id),
  check (winner_participant_id is null or winner_participant_id = participant_a_id or winner_participant_id = participant_b_id),
  constraint er_match_participant_a_fk foreign key (camp_id, participant_a_id)
    references public.camp_participants(camp_id, participant_id) on delete cascade,
  constraint er_match_participant_b_fk foreign key (camp_id, participant_b_id)
    references public.camp_participants(camp_id, participant_id) on delete cascade,
  constraint er_match_winner_fk foreign key (camp_id, winner_participant_id)
    references public.camp_participants(camp_id, participant_id) on delete set null
);
create index if not exists daily_arrow_counts_camp_date_idx on public.participant_daily_arrow_counts(camp_id, record_date);
create index if not exists merit_ledger_camp_participant_idx on public.participant_merit_ledger(camp_id, participant_id);
create index if not exists scoring_ends_session_participant_idx on public.scoring_ends(session_id, participant_id);
create index if not exists er_matches_camp_stage_idx on public.er_matches(camp_id, stage_name, match_number);

create or replace function public.calculate_scoring_end_total()
returns trigger language plpgsql set search_path = ''
as $$
declare arrow_value integer; calculated_total integer := 0;
begin
  if jsonb_typeof(new.arrow_scores) <> 'array' or jsonb_array_length(new.arrow_scores) < 1 or jsonb_array_length(new.arrow_scores) > 12 then
    raise exception 'An end must contain between 1 and 12 arrows';
  end if;
  for arrow_value in select value::integer from jsonb_array_elements_text(new.arrow_scores)
  loop
    if arrow_value < 0 or arrow_value > 10 then raise exception 'Each arrow score must be between 0 and 10'; end if;
    calculated_total := calculated_total + arrow_value;
  end loop;
  new.total_score := calculated_total;
  return new;
end;
$$;
drop trigger if exists scoring_ends_calculate_total on public.scoring_ends;
create trigger scoring_ends_calculate_total before insert or update of arrow_scores on public.scoring_ends
for each row execute function public.calculate_scoring_end_total();

create or replace function public.sync_late_merit()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.participant_merit_ledger
    where camp_id = old.camp_id and participant_id = old.participant_id and event_type = 'late' and source_key = old.session_id::text;
    return old;
  end if;
  if new.attendance_status = 'lewat' then
    insert into public.participant_merit_ledger (camp_id, participant_id, event_type, source_key, points, note)
    select new.camp_id, new.participant_id, 'late', new.session_id::text, coalesce(r.late_penalty, -1), 'Lewat untuk sesi ' || new.session_id::text
    from public.camp_merit_rules r where r.camp_id = new.camp_id
    on conflict (camp_id, participant_id, event_type, source_key) do update set points = excluded.points, note = excluded.note;
    if not found then
      insert into public.participant_merit_ledger (camp_id, participant_id, event_type, source_key, points, note)
      values (new.camp_id, new.participant_id, 'late', new.session_id::text, -1, 'Lewat untuk sesi ' || new.session_id::text)
      on conflict (camp_id, participant_id, event_type, source_key) do nothing;
    end if;
  else
    delete from public.participant_merit_ledger
    where camp_id = new.camp_id and participant_id = new.participant_id and event_type = 'late' and source_key = new.session_id::text;
  end if;
  return new;
end;
$$;
drop trigger if exists attendance_sync_late_merit on public.attendance;
create trigger attendance_sync_late_merit after insert or update of attendance_status or delete on public.attendance
for each row execute function public.sync_late_merit();

create or replace function public.sync_arrow_count_merit()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare target_count integer := 250; met_points integer := 1; below_points integer := -1;
begin
  select daily_arrow_target, arrows_target_points, arrows_below_points
  into target_count, met_points, below_points from public.camp_merit_rules where camp_id = new.camp_id;
  if new.status = 'verified' then
    if new.total_arrows >= coalesce(target_count, 250) then
      insert into public.participant_merit_ledger (camp_id, participant_id, event_type, source_key, points, note)
      values (new.camp_id, new.participant_id, 'arrows_target_met', new.record_date::text, coalesce(met_points, 1), 'Mencapai sasaran anak panah harian')
      on conflict (camp_id, participant_id, event_type, source_key) do update set points = excluded.points, note = excluded.note;
      delete from public.participant_merit_ledger where camp_id = new.camp_id and participant_id = new.participant_id and event_type = 'arrows_below_target' and source_key = new.record_date::text;
    else
      insert into public.participant_merit_ledger (camp_id, participant_id, event_type, source_key, points, note)
      values (new.camp_id, new.participant_id, 'arrows_below_target', new.record_date::text, coalesce(below_points, -1), 'Tidak mencapai sasaran anak panah harian')
      on conflict (camp_id, participant_id, event_type, source_key) do update set points = excluded.points, note = excluded.note;
      delete from public.participant_merit_ledger where camp_id = new.camp_id and participant_id = new.participant_id and event_type = 'arrows_target_met' and source_key = new.record_date::text;
    end if;
  else
    delete from public.participant_merit_ledger
    where camp_id = new.camp_id and participant_id = new.participant_id
      and event_type in ('arrows_target_met', 'arrows_below_target') and source_key = new.record_date::text;
  end if;
  return new;
end;
$$;
drop trigger if exists daily_arrow_counts_sync_merit on public.participant_daily_arrow_counts;
create trigger daily_arrow_counts_sync_merit after insert or update of total_arrows, status on public.participant_daily_arrow_counts
for each row execute function public.sync_arrow_count_merit();

insert into public.camp_merit_rules (camp_id, daily_arrow_target, late_penalty, arrows_target_points, arrows_below_points)
select id, 250, -1, 1, -1 from public.camps where camp_code = 'KMB-REC-2026-S1'
on conflict (camp_id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('participant-photos', 'participant-photos', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

alter table public.camp_merit_rules enable row level security;
alter table public.participant_daily_arrow_counts enable row level security;
alter table public.participant_merit_ledger enable row level security;
alter table public.scoring_ends enable row level security;
alter table public.er_matches enable row level security;
grant select, insert, update, delete on public.camp_merit_rules, public.participant_daily_arrow_counts, public.participant_merit_ledger, public.scoring_ends, public.er_matches to authenticated, service_role;

create policy "Enabled staff manage camp merit rules" on public.camp_merit_rules for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));
create policy "Service role manages camp merit rules" on public.camp_merit_rules for all to service_role using (true) with check (true);
create policy "Enabled staff manage arrow counts" on public.participant_daily_arrow_counts for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));
create policy "Service role manages arrow counts" on public.participant_daily_arrow_counts for all to service_role using (true) with check (true);
create policy "Enabled staff manage merit ledger" on public.participant_merit_ledger for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));
create policy "Service role manages merit ledger" on public.participant_merit_ledger for all to service_role using (true) with check (true);
create policy "Enabled staff manage scoring ends" on public.scoring_ends for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));
create policy "Service role manages scoring ends" on public.scoring_ends for all to service_role using (true) with check (true);
create policy "Enabled staff manage ER matches" on public.er_matches for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));
create policy "Service role manages ER matches" on public.er_matches for all to service_role using (true) with check (true);
create policy "Service role manages participant photo objects" on storage.objects for all to service_role
using (bucket_id = 'participant-photos') with check (bucket_id = 'participant-photos');

revoke all on function public.calculate_scoring_end_total() from public, anon, authenticated;
revoke all on function public.sync_late_merit() from public, anon, authenticated;
revoke all on function public.sync_arrow_count_merit() from public, anon, authenticated;
