create table if not exists public.participant_coach_assessments (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps(id) on delete cascade,
  participant_id uuid not null,
  assessment_date date not null default current_date,
  stance_score integer not null check (stance_score between 1 and 10),
  posture_score integer not null check (posture_score between 1 and 10),
  anchor_score integer not null check (anchor_score between 1 and 10),
  release_score integer not null check (release_score between 1 and 10),
  grouping_score integer not null check (grouping_score between 1 and 10),
  consistency_score integer not null check (consistency_score between 1 and 10),
  discipline_score integer not null check (discipline_score between 1 and 10),
  commitment_score integer not null check (commitment_score between 1 and 10),
  development_score integer not null check (development_score between 1 and 10),
  overall_score integer generated always as (round((stance_score + posture_score + anchor_score + release_score + grouping_score + consistency_score + discipline_score + commitment_score + development_score)::numeric / 9)::integer) stored,
  coach_comment text,
  merit_points integer not null default 0 check (merit_points between 0 and 10),
  status text not null default 'verified' check (status in ('verified','rejected')),
  coach_id uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint coach_assessment_camp_participant_fk foreign key (camp_id, participant_id)
    references public.camp_participants(camp_id, participant_id) on delete cascade
);
create index if not exists coach_assessment_camp_date_idx on public.participant_coach_assessments(camp_id, assessment_date desc);
create index if not exists coach_assessment_participant_idx on public.participant_coach_assessments(camp_id, participant_id, assessment_date desc);

alter table public.participant_merit_ledger drop constraint if exists participant_merit_ledger_event_type_check;
alter table public.participant_merit_ledger add constraint participant_merit_ledger_event_type_check
  check (event_type in ('late','arrows_target_met','arrows_below_target','scoring_points','er_points','manual_adjustment','jogging_points','coach_assessment'));

create or replace function public.sync_coach_assessment_merit()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare v_score integer;
begin
  if tg_op = 'DELETE' then
    delete from public.participant_merit_ledger
    where camp_id = old.camp_id and participant_id = old.participant_id
      and event_type = 'coach_assessment' and source_key = old.id::text;
    return old;
  end if;
  v_score := round((new.stance_score + new.posture_score + new.anchor_score + new.release_score +
    new.grouping_score + new.consistency_score + new.discipline_score + new.commitment_score +
    new.development_score)::numeric / 9)::integer;
  if new.status = 'verified' then
    new.merit_points := v_score;
    insert into public.participant_merit_ledger(camp_id, participant_id, event_type, source_key, points, note, created_by)
    values(new.camp_id, new.participant_id, 'coach_assessment', new.id::text, new.merit_points,
      'Penilaian jurulatih · skor keseluruhan ' || v_score::text || '/10', new.coach_id)
    on conflict (camp_id, participant_id, event_type, source_key)
    do update set points = excluded.points, note = excluded.note;
  else
    new.merit_points := 0;
    delete from public.participant_merit_ledger
    where camp_id = new.camp_id and participant_id = new.participant_id
      and event_type = 'coach_assessment' and source_key = new.id::text;
  end if;
  return new;
end;
$$;
drop trigger if exists coach_assessment_sync_merit on public.participant_coach_assessments;
create trigger coach_assessment_sync_merit
before insert or update of status, stance_score, posture_score, anchor_score, release_score,
  grouping_score, consistency_score, discipline_score, commitment_score, development_score, coach_id
on public.participant_coach_assessments
for each row execute function public.sync_coach_assessment_merit();

alter table public.participant_coach_assessments enable row level security;
revoke all on public.participant_coach_assessments from anon, public;
grant select, insert, update on public.participant_coach_assessments to authenticated;
create policy "Enabled staff manage coach assessments"
on public.participant_coach_assessments for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));

drop trigger if exists audit_participant_coach_assessments on public.participant_coach_assessments;
create trigger audit_participant_coach_assessments
after insert or update or delete on public.participant_coach_assessments
for each row execute function private.write_audit_log();
