-- Kem Recurve Siri 1: participant registration fields and read-only programme schedule.
-- Participant records and guardian/health details are intentionally NOT seeded in this public repository.
-- Those records are inserted directly into the protected Supabase database.

alter table public.participants
  add column if not exists age_years integer,
  add column if not exists special_case boolean not null default false,
  add column if not exists experience_level text,
  add column if not exists shooting_distances text[] not null default '{}',
  add column if not exists shooting_distance_note text,
  add column if not exists shirt_size text,
  add column if not exists previous_coach text,
  add column if not exists meal_required boolean not null default false,
  add column if not exists meal_fee_per_day numeric(8,2) not null default 0,
  add column if not exists health_notes text;

create table if not exists public.camp_program_items (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps(id) on delete cascade,
  program_date date not null,
  start_time time,
  end_time time,
  activity_title text not null,
  activity_details text,
  activity_category text not null default 'aktiviti'
    check (activity_category in ('pendaftaran','persediaan','regangan','memanah','rehat','kecergasan','taklimat','kebersihan','ibadah','penutup','aktiviti')),
  display_order integer not null,
  is_parallel boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (camp_id, program_date, display_order),
  check (end_time is null or start_time is null or end_time > start_time)
);
create index if not exists camp_program_items_camp_day_idx
  on public.camp_program_items(camp_id, program_date, display_order);
alter table public.camp_program_items enable row level security;
grant select, insert, update, delete on public.camp_program_items to authenticated, service_role;

drop policy if exists "Enabled staff can manage camp program schedule" on public.camp_program_items;
create policy "Enabled staff can manage camp program schedule"
on public.camp_program_items for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.access_enabled = true));
drop policy if exists "Service role manages camp program schedule" on public.camp_program_items;
create policy "Service role manages camp program schedule"
on public.camp_program_items for all to service_role using (true) with check (true);

drop trigger if exists camp_program_items_set_updated_at on public.camp_program_items;
create trigger camp_program_items_set_updated_at
before update on public.camp_program_items
for each row execute function public.set_updated_at();

update public.camps
set location = 'SMK Megat Dewa, Kodiang, Kedah'
where camp_code = 'KMB-REC-2026-S1';

update public.camp_checkin_config
set center_lat = 6.330429002473052,
    center_lng = 100.3444277288362,
    radius_m = 150,
    coordinate_note = 'Koordinat gelanggang dibekalkan urus setia pada 2 Disember 2026.'
where camp_id = (select id from public.camps where camp_code = 'KMB-REC-2026-S1');

update public.training_sessions ts
set start_time = case ts.session_date
  when date '2026-12-08' then time '14:30'
  when date '2026-12-09' then time '14:30'
  when date '2026-12-10' then time '14:30'
  when date '2026-12-11' then time '15:00'
  when date '2026-12-12' then time '11:00'
end,
end_time = null
from public.camps c
where c.id = ts.camp_id and c.camp_code = 'KMB-REC-2026-S1' and ts.session_title = 'Sesi 2';

insert into public.camp_program_items (
  camp_id, program_date, start_time, end_time, activity_title,
  activity_details, activity_category, display_order, is_parallel
)
select c.id, p.program_date, p.start_time, p.end_time, p.activity_title,
       p.activity_details, p.activity_category, p.display_order, p.is_parallel
from public.camps c
cross join (
  values
  -- 8 Disember 2026
  (date '2026-12-08', time '08:30', time '09:00', 'Pendaftaran peserta', 'Pengesahan pendaftaran dan urusan ketibaan peserta.', 'pendaftaran', 1, false),
  (date '2026-12-08', time '09:00', time '09:30', 'Persediaan dan pemasangan bow', 'Persediaan peralatan memanah.', 'persediaan', 2, false),
  (date '2026-12-08', time '09:15', time '09:30', 'Stretching bersama', 'Regangan berkumpulan sebelum latihan.', 'regangan', 3, true),
  (date '2026-12-08', time '09:45', time '11:00', 'Shoot form', 'Latihan asas teknik dan bentuk panahan.', 'memanah', 4, false),
  (date '2026-12-08', time '11:00', time '12:00', 'Taklimat kem', 'Penerangan program dan panduan sepanjang kem.', 'taklimat', 5, false),
  (date '2026-12-08', time '14:30', time '14:45', 'Stretching', 'Regangan sebelum sesi petang.', 'regangan', 6, false),
  (date '2026-12-08', time '15:00', time '16:30', 'Shoot form', 'Sambungan latihan teknik panahan.', 'memanah', 7, false),
  (date '2026-12-08', time '16:30', time '16:45', 'Rehat', 'Rehat selama 15 minit.', 'rehat', 8, false),
  (date '2026-12-08', time '16:45', time '17:30', 'Gotong-royong', 'Membersihkan dan mengemas kawasan latihan.', 'kebersihan', 9, false),

  -- 9 Disember 2026
  (date '2026-12-09', time '08:30', time '08:50', 'Stretching', 'Regangan pagi.', 'regangan', 1, false),
  (date '2026-12-09', time '09:00', time '10:30', 'Shoot form + free shooting 30m', 'Sasaran 250 batang anak panah.', 'memanah', 2, false),
  (date '2026-12-09', time '10:30', time '10:50', 'Rehat', 'Rehat selama 20 minit.', 'rehat', 3, false),
  (date '2026-12-09', time '10:50', time '11:30', 'Sambungan shooting', 'Sambungan latihan shooting 30m.', 'memanah', 4, false),
  (date '2026-12-09', time '11:30', null, 'Cooling down', 'Regangan dan penyejukan badan selepas latihan.', 'regangan', 5, false),
  (date '2026-12-09', time '14:30', time '14:45', 'Stretching', 'Regangan petang.', 'regangan', 6, false),
  (date '2026-12-09', time '15:00', time '16:30', 'Shooting 70m / 50m / 30m', 'Sasaran 250 batang anak panah mengikut jarak yang ditetapkan.', 'memanah', 7, false),
  (date '2026-12-09', time '16:45', null, 'Rehat', 'Mula rehat pada 4:45 petang sebelum sambungan shooting. Tempoh rehat tidak dinyatakan.', 'rehat', 8, false),
  (date '2026-12-09', time '16:50', time '17:10', 'Sambungan shooting', 'Sambungan latihan memanah.', 'memanah', 9, false),
  (date '2026-12-09', null, null, 'Jogging 2.4km', 'Tempoh sasaran: 25 minit. Dilaksanakan selepas sesi shooting.', 'kecergasan', 10, false),

  -- 10 Disember 2026
  (date '2026-12-10', time '08:30', time '08:50', 'Stretching', 'Regangan pagi.', 'regangan', 1, false),
  (date '2026-12-10', time '09:00', time '10:30', 'Shoot form + free shooting 30m', 'Sasaran 250 batang anak panah.', 'memanah', 2, false),
  (date '2026-12-10', time '10:30', time '10:50', 'Rehat', 'Rehat selama 20 minit.', 'rehat', 3, false),
  (date '2026-12-10', time '10:50', time '11:30', 'Sambungan shooting', 'Sambungan latihan shooting 30m.', 'memanah', 4, false),
  (date '2026-12-10', time '11:30', null, 'Cooling down', 'Penyejukan badan selepas sesi pagi.', 'regangan', 5, false),
  (date '2026-12-10', time '14:30', time '14:45', 'Stretching', 'Regangan petang.', 'regangan', 6, false),
  (date '2026-12-10', time '15:00', time '16:00', 'Scoring 70m / 50m / 30m', '2 set. Jarak scoring bergantung kepada jarak yang mampu ditembak oleh peserta.', 'memanah', 7, false),
  (date '2026-12-10', time '16:00', time '17:00', 'Sambungan scoring', 'Sambungan scoring mengikut jarak peserta.', 'memanah', 8, false),
  (date '2026-12-10', null, null, 'Bow training + flexibility partner', 'Bow training 3 set dan latihan fleksibiliti secara berpasangan. Masa khusus belum dinyatakan.', 'kecergasan', 9, false),

  -- 11 Disember 2026
  (date '2026-12-11', time '08:30', time '08:50', 'Stretching', 'Regangan pagi.', 'regangan', 1, false),
  (date '2026-12-11', time '09:00', time '10:15', 'Shoot form + scoring 30m / 50m / 70m', 'Latihan teknik dan scoring mengikut jarak peserta.', 'memanah', 2, false),
  (date '2026-12-11', time '10:15', time '10:35', 'Rehat', 'Rehat selama 20 minit.', 'rehat', 3, false),
  (date '2026-12-11', time '10:35', null, 'Sambungan scoring set 2', 'Sambungan scoring sehingga selesai sesi pagi.', 'memanah', 4, false),
  (date '2026-12-11', null, null, 'Cooling down', 'Penyejukan badan selepas latihan pagi.', 'regangan', 5, false),
  (date '2026-12-11', null, null, 'Solat Jumaat', 'Masa mengikut waktu dan urusan solat Jumaat.', 'ibadah', 6, false),
  (date '2026-12-11', time '15:00', time '15:15', 'Stretching', 'Regangan petang.', 'regangan', 7, false),
  (date '2026-12-11', time '15:20', time '16:10', 'Elimination Round 70m / 50m / 30m', '2 set mengikut jarak peserta.', 'memanah', 8, false),
  (date '2026-12-11', time '16:10', time '16:25', 'Rehat', 'Rehat selama 15 minit.', 'rehat', 9, false),
  (date '2026-12-11', time '16:30', time '17:10', 'Sambungan Elimination Round', 'Sambungan perlawanan dan latihan ER.', 'memanah', 10, false),
  (date '2026-12-11', null, null, 'Exercise + flexibility individual', 'Exercise 3 set dan latihan fleksibiliti secara individu. Masa khusus belum dinyatakan.', 'kecergasan', 11, false),

  -- 12 Disember 2026
  (date '2026-12-12', time '08:30', time '08:50', 'Stretching', 'Regangan pagi.', 'regangan', 1, false),
  (date '2026-12-12', time '09:00', time '10:15', 'Scoring 30m / 50m / 70m', 'Scoring mengikut jarak peserta.', 'memanah', 2, false),
  (date '2026-12-12', time '10:15', time '10:35', 'Rehat', 'Rehat selama 20 minit.', 'rehat', 3, false),
  (date '2026-12-12', time '10:35', time '11:00', 'Sambungan scoring set 2', 'Sambungan set kedua sehingga jam 11:00 pagi.', 'memanah', 4, false),
  (date '2026-12-12', time '11:00', null, 'Jogging 2.4km + exercise + flexibility', 'Aktiviti kecergasan penutup. Tempoh khusus belum dinyatakan.', 'kecergasan', 5, false),
  (date '2026-12-12', null, null, 'Bersurai', 'Penutup dan bersurai selepas semua aktiviti selesai.', 'penutup', 6, false)
) as p(program_date,start_time,end_time,activity_title,activity_details,activity_category,display_order,is_parallel)
where c.camp_code = 'KMB-REC-2026-S1'
on conflict (camp_id, program_date, display_order) do update
set start_time = excluded.start_time,
    end_time = excluded.end_time,
    activity_title = excluded.activity_title,
    activity_details = excluded.activity_details,
    activity_category = excluded.activity_category,
    is_parallel = excluded.is_parallel;
