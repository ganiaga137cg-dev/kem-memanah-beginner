alter table public.participants
  alter column participant_code
  set default (
    'KMB-' || to_char(current_date, 'YYYY') || '-' ||
    lpad(nextval('public.participant_code_seq')::text, 5, '0')
  );