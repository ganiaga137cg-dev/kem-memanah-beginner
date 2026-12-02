alter table public.participants
  add column if not exists nickname text;

comment on column public.participants.nickname
  is 'Nama panggilan atlet untuk paparan ringkas dalam profil dan input skor.';

update public.participants
set nickname = case participant_code
  when 'KMB-2026-00001' then 'Humaira'
  when 'KMB-2026-00002' then 'Faryana'
  when 'KMB-2026-00003' then 'Ellisya'
  when 'KMB-2026-00004' then 'Mujahid'
  when 'KMB-2026-00005' then 'Naufal'
  when 'KMB-2026-00006' then 'Farzana'
  when 'KMB-2026-00007' then 'Qayyum'
  when 'KMB-2026-00008' then 'Rayyan'
  when 'KMB-2026-00009' then 'Zikry'
  when 'KMB-2026-00010' then 'Aisyah'
  when 'KMB-2026-00011' then 'Hanan'
  when 'KMB-2026-00012' then 'Ariana'
  when 'KMB-2026-00013' then 'Iyman'
  else nickname
end,
updated_at = now()
where participant_code in (
  'KMB-2026-00001','KMB-2026-00002','KMB-2026-00003',
  'KMB-2026-00004','KMB-2026-00005','KMB-2026-00006',
  'KMB-2026-00007','KMB-2026-00008','KMB-2026-00009',
  'KMB-2026-00010','KMB-2026-00011','KMB-2026-00012',
  'KMB-2026-00013'
);
