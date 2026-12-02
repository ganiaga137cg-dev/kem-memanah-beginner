create or replace function public.sync_er_match_result()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_match_id uuid;
  v_match public.er_matches%rowtype;
  v_normal_count integer;
  v_points_a integer;
  v_points_b integer;
  v_last_shoot_winner text;
  v_winner_id uuid;
  v_next_status text;
begin
  if tg_op = 'DELETE' then
    v_match_id := old.match_id;
  else
    v_match_id := new.match_id;
  end if;

  select * into v_match from public.er_matches where id = v_match_id;
  if not found then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  if v_match.status in ('walkover','cancelled') then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  select count(*), coalesce(sum(set_points_a),0), coalesce(sum(set_points_b),0)
    into v_normal_count, v_points_a, v_points_b
  from public.er_match_ends
  where match_id = v_match_id and not is_shoot_off;

  select winner_side into v_last_shoot_winner
  from public.er_match_ends
  where match_id = v_match_id and is_shoot_off
  order by end_number desc
  limit 1;

  v_winner_id := null;
  v_next_status := 'scheduled';

  if v_points_a >= 6 or v_points_b >= 6 then
    v_winner_id := case when v_points_a > v_points_b then v_match.participant_a_id else v_match.participant_b_id end;
    v_next_status := 'completed';
  elsif v_normal_count = 5 and v_points_a <> v_points_b then
    v_winner_id := case when v_points_a > v_points_b then v_match.participant_a_id else v_match.participant_b_id end;
    v_next_status := 'completed';
  elsif v_normal_count = 5 and v_points_a = 5 and v_points_b = 5 then
    if v_last_shoot_winner = 'a' then
      v_winner_id := v_match.participant_a_id;
      v_next_status := 'completed';
    elsif v_last_shoot_winner = 'b' then
      v_winner_id := v_match.participant_b_id;
      v_next_status := 'completed';
    else
      v_next_status := 'in_progress';
    end if;
  elsif v_normal_count > 0 or v_last_shoot_winner is not null then
    v_next_status := 'in_progress';
  end if;

  update public.er_matches
  set score_a = v_points_a,
      score_b = v_points_b,
      winner_participant_id = v_winner_id,
      status = v_next_status,
      updated_at = now()
  where id = v_match_id;

  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$function$;

drop trigger if exists er_match_ends_sync_result on public.er_match_ends;
create trigger er_match_ends_sync_result
after insert or update or delete on public.er_match_ends
for each row execute function public.sync_er_match_result();

revoke all on function public.sync_er_match_result() from public, anon, authenticated;
