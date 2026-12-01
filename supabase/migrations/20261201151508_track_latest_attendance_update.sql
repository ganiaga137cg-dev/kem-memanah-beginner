create or replace function public.set_attendance_marked_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.marked_at = now();
  return new;
end;
$$;

create trigger attendance_marked_at
before insert or update on public.attendance
for each row execute function public.set_attendance_marked_at();

revoke all on function public.set_attendance_marked_at() from public, anon, authenticated;
