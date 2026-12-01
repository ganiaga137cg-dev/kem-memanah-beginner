create index if not exists camps_created_by_idx on public.camps(created_by);
create index if not exists participants_created_by_idx on public.participants(created_by);
create index if not exists camp_participants_created_by_idx on public.camp_participants(created_by);
create index if not exists training_sessions_created_by_idx on public.training_sessions(created_by);
create index if not exists attendance_camp_participant_idx on public.attendance(camp_id, participant_id);
create index if not exists attendance_session_camp_idx on public.attendance(session_id, camp_id);
create index if not exists attendance_marked_by_idx on public.attendance(marked_by);

create sequence if not exists public.participant_code_seq start with 1;

create or replace function public.assign_participant_code()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.participant_code is null or btrim(new.participant_code) = '' then
    new.participant_code :=
      'KMB-' || to_char(current_date, 'YYYY') || '-' ||
      lpad(nextval('public.participant_code_seq')::text, 5, '0');
  end if;
  return new;
end;
$$;

create trigger participants_assign_code
before insert on public.participants
for each row execute function public.assign_participant_code();

revoke all on function public.assign_participant_code() from public, anon, authenticated;
