create table public.er_match_ends (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.er_matches(id) on delete cascade,
  end_number integer not null check (end_number between 1 and 100),
  is_shoot_off boolean not null default false,
  arrow_scores_a jsonb not null,
  arrow_scores_b jsonb not null,
  total_score_a integer not null default 0 check (total_score_a between 0 and 30),
  total_score_b integer not null default 0 check (total_score_b between 0 and 30),
  set_points_a integer not null default 0 check (set_points_a between 0 and 2),
  set_points_b integer not null default 0 check (set_points_b between 0 and 2),
  shoot_off_distance_a_mm numeric(8,2),
  shoot_off_distance_b_mm numeric(8,2),
  winner_side text not null default 'pending' check (winner_side in ('a','b','tie','pending')),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint er_match_ends_unique_match_end unique (match_id, end_number),
  constraint er_match_ends_arrow_array_check check (
    jsonb_typeof(arrow_scores_a) = 'array'
    and jsonb_typeof(arrow_scores_b) = 'array'
    and jsonb_array_length(arrow_scores_a) = case when is_shoot_off then 1 else 3 end
    and jsonb_array_length(arrow_scores_b) = case when is_shoot_off then 1 else 3 end
  ),
  constraint er_match_ends_distance_nonnegative check (
    (shoot_off_distance_a_mm is null or shoot_off_distance_a_mm >= 0)
    and (shoot_off_distance_b_mm is null or shoot_off_distance_b_mm >= 0)
  ),
  constraint er_match_ends_shoot_off_distance_only check (
    is_shoot_off or (shoot_off_distance_a_mm is null and shoot_off_distance_b_mm is null)
  )
);

create index er_match_ends_match_idx
  on public.er_match_ends (match_id, is_shoot_off, end_number);

alter table public.er_match_ends enable row level security;
revoke all on table public.er_match_ends from anon;
grant select, insert, update, delete on table public.er_match_ends to authenticated;
grant all on table public.er_match_ends to service_role;

create policy "Enabled staff manage ER match ends"
on public.er_match_ends for all to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.access_enabled = true
  )
)
with check (
  exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.access_enabled = true
  )
);

create policy "Service role manages ER match ends"
on public.er_match_ends for all to service_role
using (true) with check (true);
