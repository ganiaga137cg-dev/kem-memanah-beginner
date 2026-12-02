grant select, insert, update on table public.camp_checkin_config to authenticated;

create policy "Enabled staff can view camp check-in config"
on public.camp_checkin_config
for select
to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.access_enabled = true
  )
);

create policy "Enabled staff can create camp check-in config"
on public.camp_checkin_config
for insert
to authenticated
with check (
  exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.access_enabled = true
  )
);

create policy "Enabled staff can update camp check-in config"
on public.camp_checkin_config
for update
to authenticated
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
