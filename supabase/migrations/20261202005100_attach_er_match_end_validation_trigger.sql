drop trigger if exists er_match_ends_prepare on public.er_match_ends;
create trigger er_match_ends_prepare
before insert or update on public.er_match_ends
for each row execute function public.prepare_er_match_end();

revoke all on function public.prepare_er_match_end() from public, anon, authenticated;
