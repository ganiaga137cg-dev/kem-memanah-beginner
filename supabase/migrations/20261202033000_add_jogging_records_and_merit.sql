create table if not exists public.participant_jogging_records (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps(id) on delete cascade,
  participant_id uuid not null,
  record_date date not null,
  distance_km numeric(6,2) not null check (distance_km > 0 and distance_km <= 100),
  duration_seconds integer not null check (duration_seconds > 0 and duration_seconds <= 86400),
  pace_seconds_per_km integer generated always as (round(duration_seconds / distance_km)::integer) stored,
  participant_note text,
  coach_note text,
  status text not null default 'submitted' check (status in ('submitted','verified','rejected')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  merit_points integer not null default 0 check (merit_points >= 0 and merit_points <= 30),
  personal_best boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint jogging_camp_participant_fk foreign key (camp_id, participant_id)
    references public.camp_participants(camp_id, participant_id) on delete cascade
);
create index if not exists jogging_camp_date_idx on public.participant_jogging_records(camp_id, record_date);
create index if not exists jogging_participant_distance_idx on public.participant_jogging_records(camp_id, participant_id, distance_km, status);

alter table public.participant_merit_ledger drop constraint if exists participant_merit_ledger_event_type_check;
alter table public.participant_merit_ledger add constraint participant_merit_ledger_event_type_check
  check (event_type in ('late','arrows_target_met','arrows_below_target','scoring_points','er_points','manual_adjustment','jogging_points','coach_assessment'));

create or replace function public.sync_jogging_merit()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare previous_best integer; base_points integer := 0; bonus_points integer := 0; is_pb boolean := false;
begin
  if tg_op = 'DELETE' then
    delete from public.participant_merit_ledger where camp_id = old.camp_id and participant_id = old.participant_id and event_type = 'jogging_points' and source_key = old.id::text;
    return old;
  end if;
  if new.status = 'verified' then
    select min(duration_seconds) into previous_best from public.participant_jogging_records
    where camp_id = new.camp_id and participant_id = new.participant_id and distance_km = new.distance_km and status = 'verified' and id <> new.id;
    if new.distance_km >= 4.8 then
      base_points := 2;
      if new.duration_seconds < 2400 then bonus_points := bonus_points + 2; end if;
    elsif new.distance_km >= 2.5 then
      base_points := 1;
      if new.duration_seconds < 900 then bonus_points := bonus_points + 1; end if;
    end if;
    is_pb := previous_best is not null and new.duration_seconds < previous_best;
    if is_pb then bonus_points := bonus_points + 1; end if;
    new.personal_best := is_pb;
    new.merit_points := base_points + bonus_points;
    if new.merit_points > 0 then
      insert into public.participant_merit_ledger (camp_id, participant_id, event_type, source_key, points, note, created_by)
      values (new.camp_id, new.participant_id, 'jogging_points', new.id::text, new.merit_points,
        'Jogging ' || new.distance_km::text || ' km · ' || new.duration_seconds::text || ' saat' || case when is_pb then ' · Rekod peribadi baharu' else '' end, new.reviewed_by)
      on conflict (camp_id, participant_id, event_type, source_key) do update set points = excluded.points, note = excluded.note;
    else
      delete from public.participant_merit_ledger where camp_id = new.camp_id and participant_id = new.participant_id and event_type = 'jogging_points' and source_key = new.id::text;
    end if;
  else
    new.merit_points := 0; new.personal_best := false;
    delete from public.participant_merit_ledger where camp_id = new.camp_id and participant_id = new.participant_id and event_type = 'jogging_points' and source_key = new.id::text;
  end if;
  return new;
end;
$$;
drop trigger if exists jogging_sync_merit on public.participant_jogging_records;
create trigger jogging_sync_merit before insert or update of status, distance_km, duration_seconds, reviewed_by
on public.participant_jogging_records for each row execute function public.sync_jogging_merit();

alter table public.participant_jogging_records enable row level security;
grant select, insert, update on public.participant_jogging_records to authenticated;
create policy "Enabled staff manage jogging records" on public.participant_jogging_records for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));
