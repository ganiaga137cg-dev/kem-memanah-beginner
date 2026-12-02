create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.audit_logs (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id text not null,
  camp_id uuid references public.camps(id) on delete set null,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  actor_id uuid references auth.users(id) on delete set null,
  changed_fields text[] not null default '{}'::text[],
  occurred_at timestamptz not null default now()
);

create index audit_logs_occurred_at_idx on public.audit_logs (occurred_at desc);
create index audit_logs_camp_occurred_at_idx on public.audit_logs (camp_id, occurred_at desc);

alter table public.audit_logs enable row level security;
revoke all on table public.audit_logs from anon, public;
grant select on table public.audit_logs to authenticated;

create policy "Enabled staff can view audit logs"
on public.audit_logs for select to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.access_enabled = true
  )
);

create or replace function private.write_audit_log()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_row jsonb;
  v_old jsonb;
  v_record_id text;
  v_camp_text text;
  v_camp_id uuid;
  v_changed_fields text[] := '{}'::text[];
begin
  if tg_op = 'DELETE' then
    v_row := to_jsonb(old);
  else
    v_row := to_jsonb(new);
  end if;

  if tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    select coalesce(array_agg(k order by k), '{}'::text[])
      into v_changed_fields
    from jsonb_object_keys(v_row) as keys(k)
    where v_row -> k is distinct from v_old -> k
      and k not in ('updated_at', 'created_at', 'marked_at', 'submitted_at', 'reviewed_at');

    if cardinality(v_changed_fields) = 0 then
      return new;
    end if;
  else
    select coalesce(array_agg(k order by k), '{}'::text[])
      into v_changed_fields
    from jsonb_object_keys(v_row) as keys(k)
    where k not in ('updated_at', 'created_at', 'marked_at', 'submitted_at', 'reviewed_at');
  end if;

  v_record_id := coalesce(v_row ->> 'id', v_row ->> 'camp_id', 'unknown');
  v_camp_text := coalesce(
    v_row ->> 'camp_id',
    case when tg_table_name = 'camps' then v_row ->> 'id' else null end
  );

  if v_camp_text is not null then
    begin
      v_camp_id := v_camp_text::uuid;
    exception when invalid_text_representation then
      v_camp_id := null;
    end;
  end if;

  insert into public.audit_logs (table_name, record_id, camp_id, action, actor_id, changed_fields)
  values (tg_table_name, v_record_id, v_camp_id, tg_op, auth.uid(), v_changed_fields);

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;

revoke all on function private.write_audit_log() from public, anon, authenticated;

do $block$
declare
  v_table text;
  v_tables text[] := array[
    'camps', 'training_sessions', 'camp_program_items', 'participants',
    'camp_participants', 'attendance', 'participant_daily_arrow_counts',
    'scoring_ends', 'er_matches', 'er_match_ends', 'er_match_end_submissions',
    'participant_merit_ledger', 'camp_announcements', 'camp_checkin_config',
    'camp_merit_rules', 'participant_qr_tokens'
  ];
begin
  foreach v_table in array v_tables loop
    execute format(
      'create trigger audit_%I after insert or update or delete on public.%I for each row execute function private.write_audit_log()',
      v_table, v_table
    );
  end loop;
end;
$block$;
