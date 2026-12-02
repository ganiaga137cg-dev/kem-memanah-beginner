revoke all on table public.er_match_end_submissions from anon, authenticated;
grant select on table public.er_match_end_submissions to authenticated;
grant all on table public.er_match_end_submissions to service_role;