begin;

-- KEM recurve training scorecard: exactly two sets of six ends per distance.
-- Existing production data has no scoring rows with set_number above 2.
alter table public.scoring_ends
  drop constraint if exists scoring_ends_set_number_check;

alter table public.scoring_ends
  add constraint scoring_ends_set_number_check
  check (set_number >= 1 and set_number <= 2);

commit;
