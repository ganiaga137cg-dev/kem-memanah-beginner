create or replace function public.is_valid_er_submission_arrows(p_scores jsonb, p_expected_count integer)
returns boolean
language sql
immutable
parallel safe
as $$
  select case
    when jsonb_typeof(p_scores) <> 'array' then false
    when jsonb_array_length(p_scores) <> p_expected_count then false
    else not exists (
      select 1
      from jsonb_array_elements(p_scores) as item(value)
      where jsonb_typeof(item.value) <> 'number'
        or (item.value #>> '{}')::numeric <> trunc((item.value #>> '{}')::numeric)
        or (item.value #>> '{}')::numeric < 0
        or (item.value #>> '{}')::numeric > 10
    )
  end;
$$;

create table public.er_match_end_submissions (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.er_matches(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  end_number integer not null check (end_number between 1 and 100),
  is_shoot_off boolean not null default false,
  arrow_scores jsonb not null,
  shoot_off_distance_mm numeric(8,2) check (shoot_off_distance_mm is null or shoot_off_distance_mm >= 0),
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint er_match_end_submissions_unique_participant_end
    unique (match_id, participant_id, end_number),
  constraint er_match_end_submissions_arrow_count_check
    check (public.is_valid_er_submission_arrows(arrow_scores, case when is_shoot_off then 1 else 3 end))
);

create or replace function public.validate_er_match_end_submission()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.er_matches%rowtype;
begin
  select * into v_match
  from public.er_matches
  where id = new.match_id
  for update;

  if not found then
    raise exception 'Perlawanan tidak ditemui.';
  end if;

  if new.participant_id <> v_match.participant_a_id
     and new.participant_id is distinct from v_match.participant_b_id then
    raise exception 'Peserta bukan pemanah dalam perlawanan ini.';
  end if;

  if v_match.status <> 'in_progress' then
    raise exception 'Perlawanan belum bermula atau telah ditamatkan.';
  end if;

  if exists (
    select 1 from public.er_match_ends
    where match_id = new.match_id and end_number = new.end_number
  ) then
    raise exception 'Skor end ini telah dimuktamadkan dan dikunci.';
  end if;

  if not exists (
    select 1 from public.camp_participants cp
    where cp.camp_id = v_match.camp_id
      and cp.participant_id = new.participant_id
      and cp.registration_status = 'active'
  ) then
    raise exception 'Pendaftaran peserta tidak aktif.';
  end if;

  new.updated_at := now();
  new.submitted_at := now();
  return new;
end;
$$;

create trigger validate_er_match_end_submission_before_write
before insert or update on public.er_match_end_submissions
for each row execute function public.validate_er_match_end_submission();

alter table public.er_match_end_submissions enable row level security;

create policy "Enabled staff can view ER self score submissions"
on public.er_match_end_submissions
for select
to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.access_enabled = true
  )
);

grant select on public.er_match_end_submissions to authenticated;
grant all on public.er_match_end_submissions to service_role;
grant execute on function public.is_valid_er_submission_arrows(jsonb, integer) to service_role;
