begin;

-- KEM recurve training scorecard: exactly two sets of six ends per distance.
-- Existing production data has no scoring rows with set_number above 2.
alter table public.scoring_ends
  drop constraint if exists scoring_ends_set_number_check;

alter table public.scoring_ends
  add constraint scoring_ends_set_number_check
  check (set_number >= 1 and set_number <= 2);

alter table public.scoring_ends
  drop constraint if exists scoring_ends_arrow_scores_check;

alter table public.scoring_ends
  add constraint scoring_ends_arrow_scores_check
  check (jsonb_typeof(arrow_scores) = 'array' and jsonb_array_length(arrow_scores) = 6);

commit;
