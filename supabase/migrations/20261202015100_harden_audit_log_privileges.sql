revoke all privileges on table public.audit_logs from public, anon, authenticated;
grant select on table public.audit_logs to authenticated;
create index if not exists audit_logs_actor_idx on public.audit_logs (actor_id, occurred_at desc);
