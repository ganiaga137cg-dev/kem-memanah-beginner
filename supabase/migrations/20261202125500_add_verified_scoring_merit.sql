begin;

create table if not exists public.participant_scoring_merit_reviews (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null,
  participant_id uuid not null,
  session_id uuid not null,
  distance_m integer not null check (distance_m in (70, 50, 30)),
  total_score integer not null default 0 check (total_score between 0 and 720),
  merit_points integer not null default 0 check (merit_points between 0 and 15),
  status text not null default 'pending' check (status in ('pending', 'approved')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (camp_id, participant_id, session_id, distance_m),
  constraint scoring_merit_camp_participant_fk foreign key (camp_id, participant_id)
    references public.camp_participants(camp_id, participant_id) on delete cascade,
  constraint scoring_merit_session_camp_fk foreign key (session_id, camp_id)
    references public.training_sessions(id, camp_id) on delete cascade
);

create index if not exists scoring_merit_reviews_camp_participant_idx
  on public.participant_scoring_merit_reviews(camp_id, participant_id, status);

alter table public.participant_scoring_merit_reviews enable row level security;
revoke all on public.participant_scoring_merit_reviews from anon, authenticated;
grant all on public.participant_scoring_merit_reviews to service_role;

create or replace function public.sync_scoring_merit_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_camp_id uuid;
  v_participant_id uuid;
  v_session_id uuid;
  v_distance integer;
  v_end_count integer := 0;
  v_arrow_count integer := 0;
  v_total_score integer := 0;
  v_all_verified boolean := false;
  v_points integer := 0;
  v_status text := 'pending';
  v_source_key text;
  v_reviewer uuid;
begin
  if tg_op = 'DELETE' then
    v_camp_id := old.camp_id;
    v_participant_id := old.participant_id;
    v_session_id := old.session_id;
    v_distance := old.distance_m;
  else
    v_camp_id := new.camp_id;
    v_participant_id := new.participant_id;
    v_session_id := new.session_id;
    v_distance := new.distance_m;
    v_reviewer := new.verified_by;
  end if;

  if v_distance not in (70, 50, 30) then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  v_source_key := v_session_id::text || ':' || v_distance::text;

  select
    count(*)::integer,
    coalesce(sum(jsonb_array_length(se.arrow_scores)), 0)::integer,
    coalesce(sum(se.total_score), 0)::integer,
    coalesce(bool_and(se.verified_at is not null), false)
  into v_end_count, v_arrow_count, v_total_score, v_all_verified
  from public.scoring_ends se
  where se.camp_id = v_camp_id
    and se.participant_id = v_participant_id
    and se.session_id = v_session_id
    and se.distance_m = v_distance
    and se.set_number in (1, 2)
    and se.end_number between 1 and 6;

  if v_end_count = 12 and v_arrow_count = 72 then
    v_points := case
      when v_distance = 70 then
        case
          when v_total_score >= 640 then 15
          when v_total_score >= 630 then 12
          when v_total_score >= 620 then 10
          when v_total_score >= 611 then 8
          when v_total_score >= 600 then 5
          else 0
        end
      when v_distance = 50 then
        case
          when v_total_score >= 630 then 3
          when v_total_score >= 616 then 2
          when v_total_score >= 600 then 1
          else 0
        end
      when v_distance = 30 then
        case
          when v_total_score >= 660 then 3
          when v_total_score >= 640 then 2
          when v_total_score >= 620 then 1
          else 0
        end
      else 0
    end;

    v_status := case when v_all_verified then 'approved' else 'pending' end;

    insert into public.participant_scoring_merit_reviews
      (camp_id, participant_id, session_id, distance_m, total_score, merit_points, status, reviewed_by, reviewed_at, updated_at)
    values
      (v_camp_id, v_participant_id, v_session_id, v_distance, v_total_score, v_points, v_status,
       case when v_all_verified then v_reviewer else null end,
       case when v_all_verified then now() else null end,
       now())
    on conflict (camp_id, participant_id, session_id, distance_m)
    do update set
      total_score = excluded.total_score,
      merit_points = excluded.merit_points,
      status = excluded.status,
      reviewed_by = excluded.reviewed_by,
      reviewed_at = excluded.reviewed_at,
      updated_at = now();

    if v_all_verified and v_points > 0 then
      insert into public.participant_merit_ledger
        (camp_id, participant_id, event_type, source_key, points, note, created_by)
      values
        (v_camp_id, v_participant_id, 'scoring_points', v_source_key, v_points,
         v_distance::text || 'm · ' || v_total_score::text || '/720 · Disahkan jurulatih', v_reviewer)
      on conflict (camp_id, participant_id, event_type, source_key)
      do update set points = excluded.points, note = excluded.note;
    else
      delete from public.participant_merit_ledger
      where camp_id = v_camp_id and participant_id = v_participant_id
        and event_type = 'scoring_points' and source_key = v_source_key;
    end if;
  else
    delete from public.participant_scoring_merit_reviews
    where camp_id = v_camp_id and participant_id = v_participant_id
      and session_id = v_session_id and distance_m = v_distance;
    delete from public.participant_merit_ledger
    where camp_id = v_camp_id and participant_id = v_participant_id
      and event_type = 'scoring_points' and source_key = v_source_key;
  end if;

  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

drop trigger if exists scoring_ends_sync_merit_review on public.scoring_ends;
create trigger scoring_ends_sync_merit_review
after insert or update of arrow_scores, total_score, verified_by, verified_at or delete
on public.scoring_ends
for each row execute function public.sync_scoring_merit_review();

commit;
