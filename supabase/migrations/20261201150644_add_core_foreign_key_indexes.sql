create index if not exists camps_created_by_idx on public.camps(created_by);
create index if not exists participants_created_by_idx on public.participants(created_by);
create index if not exists camp_participants_created_by_idx on public.camp_participants(created_by);
create index if not exists training_sessions_created_by_idx on public.training_sessions(created_by);
create index if not exists attendance_camp_participant_idx on public.attendance(camp_id, participant_id);
create index if not exists attendance_session_camp_idx on public.attendance(session_id, camp_id);
create index if not exists attendance_marked_by_idx on public.attendance(marked_by);
