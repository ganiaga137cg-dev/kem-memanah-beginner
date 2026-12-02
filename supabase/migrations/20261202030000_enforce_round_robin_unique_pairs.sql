-- Prevent duplicate fixtures for the same pair in a camp's Round Robin league.
-- The pair is normalized with least/greatest so A-vs-B and B-vs-A are treated identically.
create unique index if not exists er_matches_round_robin_unique_pair
on public.er_matches (
  camp_id,
  least(participant_a_id, participant_b_id),
  greatest(participant_a_id, participant_b_id)
)
where participant_b_id is not null
  and stage_name like 'Round Robin - Pusingan %';
