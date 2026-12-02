create or replace view public.camp_participant_rankings
with (security_invoker = true)
as
with roster as (
  select
    cp.camp_id,
    p.id as participant_id,
    p.participant_code,
    p.full_name,
    p.gender
  from public.camp_participants cp
  join public.participants p on p.id = cp.participant_id
  where cp.registration_status = 'active'
),
merit as (
  select camp_id, participant_id, coalesce(sum(points), 0)::integer as merit_points
  from public.participant_merit_ledger
  group by camp_id, participant_id
),
scoring as (
  select
    se.camp_id,
    se.participant_id,
    count(distinct se.id)::integer as verified_end_count,
    coalesce(sum(se.total_score), 0)::integer as verified_score_total,
    count(*)::integer as verified_arrow_count,
    coalesce(sum(arrow.value::integer), 0)::integer as verified_arrow_score_sum
  from public.scoring_ends se
  cross join lateral jsonb_array_elements_text(se.arrow_scores) as arrow(value)
  where se.verified_at is not null
  group by se.camp_id, se.participant_id
),
er_matches as (
  select
    m.camp_id,
    side.participant_id,
    count(*)::integer as er_matches_played,
    count(*) filter (where m.winner_participant_id = side.participant_id)::integer as er_wins
  from public.er_matches m
  cross join lateral (values (m.participant_a_id), (m.participant_b_id)) as side(participant_id)
  where side.participant_id is not null
    and m.participant_b_id is not null
    and m.status in ('completed', 'walkover')
  group by m.camp_id, side.participant_id
),
er_set_points as (
  select
    m.camp_id,
    side.participant_id,
    sum(side.set_points)::integer as er_set_points
  from public.er_match_ends e
  join public.er_matches m on m.id = e.match_id
  cross join lateral (
    values
      (m.participant_a_id, e.set_points_a),
      (m.participant_b_id, e.set_points_b)
  ) as side(participant_id, set_points)
  where side.participant_id is not null
  group by m.camp_id, side.participant_id
),
base as (
  select
    r.camp_id,
    r.participant_id,
    r.participant_code,
    r.full_name,
    r.gender,
    coalesce(me.merit_points, 0)::integer as merit_points,
    coalesce(sc.verified_end_count, 0)::integer as verified_end_count,
    coalesce(sc.verified_arrow_count, 0)::integer as verified_arrow_count,
    coalesce(sc.verified_score_total, 0)::integer as verified_score_total,
    case when coalesce(sc.verified_arrow_count, 0) > 0
      then round(sc.verified_arrow_score_sum::numeric / sc.verified_arrow_count, 2)
      else null
    end as average_arrow_score,
    coalesce(em.er_matches_played, 0)::integer as er_matches_played,
    coalesce(em.er_wins, 0)::integer as er_wins,
    case when coalesce(em.er_matches_played, 0) > 0
      then round(100.0 * em.er_wins / em.er_matches_played, 1)
      else null
    end as er_win_rate,
    coalesce(es.er_set_points, 0)::integer as er_set_points
  from roster r
  left join merit me on me.camp_id = r.camp_id and me.participant_id = r.participant_id
  left join scoring sc on sc.camp_id = r.camp_id and sc.participant_id = r.participant_id
  left join er_matches em on em.camp_id = r.camp_id and em.participant_id = r.participant_id
  left join er_set_points es on es.camp_id = r.camp_id and es.participant_id = r.participant_id
),
ranked as (
  select
    b.*,
    row_number() over (
      partition by b.camp_id
      order by
        b.merit_points desc,
        b.average_arrow_score desc nulls last,
        b.er_win_rate desc nulls last,
        b.er_wins desc,
        b.verified_score_total desc,
        b.full_name asc,
        b.participant_id asc
    )::integer as calculated_rank
  from base b
)
select
  camp_id,
  participant_id,
  participant_code,
  full_name,
  gender,
  merit_points,
  verified_end_count,
  verified_arrow_count,
  verified_score_total,
  average_arrow_score,
  er_matches_played,
  er_wins,
  er_win_rate,
  er_set_points,
  case
    when merit_points = 0 and verified_arrow_count = 0 and er_matches_played = 0 then null
    else calculated_rank
  end as rank_position
from ranked;

revoke all on public.camp_participant_rankings from public, anon;
grant select on public.camp_participant_rankings to authenticated, service_role;
