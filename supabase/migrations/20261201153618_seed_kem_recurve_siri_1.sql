insert into public.camps (camp_code, camp_name, location, start_date, end_date, status, notes)
values (
  'KMB-REC-2026-S1',
  'Kem Recurve Siri 1',
  null,
  date '2026-12-08',
  date '2026-12-12',
  'planned',
  'Program utama yang dipaparkan pada halaman hadapan.'
)
on conflict (camp_code) do update
set camp_name = excluded.camp_name,
    start_date = excluded.start_date,
    end_date = excluded.end_date,
    status = excluded.status,
    notes = excluded.notes;
