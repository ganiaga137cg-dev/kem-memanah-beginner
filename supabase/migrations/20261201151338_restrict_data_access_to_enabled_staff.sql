alter table public.profiles
  add column if not exists access_enabled boolean not null default false;

drop policy if exists "Signed-in staff can manage camps" on public.camps;
drop policy if exists "Signed-in staff can manage participants" on public.participants;
drop policy if exists "Signed-in staff can manage camp registrations" on public.camp_participants;
drop policy if exists "Signed-in staff can manage training sessions" on public.training_sessions;
drop policy if exists "Signed-in staff can manage attendance" on public.attendance;

create policy "Enabled staff can manage camps"
on public.camps for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));

create policy "Enabled staff can manage participants"
on public.participants for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));

create policy "Enabled staff can manage camp registrations"
on public.camp_participants for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));

create policy "Enabled staff can manage training sessions"
on public.training_sessions for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));

create policy "Enabled staff can manage attendance"
on public.attendance for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));
