
create policy "Service role manages participant QR tokens"
on public.participant_qr_tokens for all to service_role
using (true) with check (true);

create policy "Service role manages camp check-in config"
on public.camp_checkin_config for all to service_role
using (true) with check (true);
