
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
where c.id = ts.camp_id
  and c.camp_code = 'KMB-REC-2026-S1'
  and ts.session_title = 'Sesi 2';

update public.camp_program_items i
set start_time = time '16:45',
    end_time = null,
    activity_details = 'Mula rehat pada 4:45 petang sebelum sambungan shooting. Tempoh rehat tidak dinyatakan.'
from public.camps c
where i.camp_id = c.id
  and c.camp_code = 'KMB-REC-2026-S1'
  and i.program_date = date '2026-12-09'
  and i.activity_title = 'Rehat'
  and i.display_order = 8;

update public.camps set location = 'SMK Megat Dewa, Kodiang, Kedah'
where camp_code = 'KMB-REC-2026-S1';
