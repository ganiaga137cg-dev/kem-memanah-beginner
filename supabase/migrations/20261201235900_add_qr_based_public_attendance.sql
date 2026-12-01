-- QR-based participant attendance for Kem Recurve Siri 1.
create table if not exists public.participant_qr_tokens (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  token_hash text not null unique,
  issued_by uuid references public.profiles(id) on delete set null,
  issued_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (camp_id, participant_id)
);
create table if not exists public.camp_checkin_config (
  camp_id uuid primary key references public.camps(id) on delete cascade,
  center_lat double precision not null,
  center_lng double precision not null,
  radius_m integer not null default 150 check (radius_m between 50 and 500),
  max_accuracy_m integer not null default 50 check (max_accuracy_m between 10 and 200),
  window_before_minutes integer not null default 30 check (window_before_minutes between 0 and 180),
  window_after_minutes integer not null default 120 check (window_after_minutes between 15 and 360),
  timezone text not null default 'Asia/Kuala_Lumpur',
  coordinate_note text,
  updated_at timestamptz not null default now()
);
create index if not exists participant_qr_tokens_camp_participant_idx on public.participant_qr_tokens(camp_id, participant_id);
create unique index if not exists training_sessions_camp_date_title_uidx on public.training_sessions(camp_id, session_date, session_title);
alter table public.participant_qr_tokens enable row level security;
alter table public.camp_checkin_config enable row level security;
revoke all on table public.participant_qr_tokens, public.camp_checkin_config from public, anon, authenticated;
grant select, insert, update, delete on table public.participant_qr_tokens, public.camp_checkin_config to service_role;
update public.camps set location = 'SMK Megat Dewa, Jalan Kodiang, Kodiang, Kedah'
where camp_code = 'KMB-REC-2026-S1' and (location is null or btrim(location) = '');
insert into public.camp_checkin_config (
  camp_id, center_lat, center_lng, radius_m, max_accuracy_m, window_before_minutes,
  window_after_minutes, timezone, coordinate_note
)
select id, 6.33078, 100.34613, 150, 50, 30, 120, 'Asia/Kuala_Lumpur',
  'Koordinat rujukan direktori pendidikan; perlu disahkan di lokasi sekolah sebelum hari kem.'
from public.camps where camp_code = 'KMB-REC-2026-S1'
on conflict (camp_id) do nothing;
insert into public.training_sessions (camp_id, session_title, session_date, session_type, start_time, venue, status)
select c.id, s.session_title, d.session_day::date, 'latihan', s.start_time, 'SMK Megat Dewa', 'planned'
from public.camps c
cross join generate_series(date '2026-12-08', date '2026-12-12', interval '1 day') as d(session_day)
cross join (values ('Sesi 1', time '08:30'::time), ('Sesi 2', null::time)) as s(session_title, start_time)
where c.camp_code = 'KMB-REC-2026-S1'
on conflict (camp_id, session_date, session_title) do nothing;
