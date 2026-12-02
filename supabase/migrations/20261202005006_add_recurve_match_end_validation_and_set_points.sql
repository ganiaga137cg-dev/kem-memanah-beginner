create or replace function public.prepare_er_match_end()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_parent_status text;
  v_participant_b uuid;
  v_prior_count integer := 0;
  v_prior_points_a integer := 0;
  v_prior_points_b integer := 0;
  v_shoot_count integer := 0;
  v_previous_shoot_winner text;
begin
  select status, participant_b_id
    into v_parent_status, v_participant_b
  from public.er_matches
  where id = new.match_id
  for update;

  if not found then
    raise exception 'Perlawanan tidak ditemui';
  end if;
  if v_participant_b is null or v_parent_status in ('walkover','cancelled') then
    raise exception 'Perlawanan ini tidak menerima rekod end';
  end if;

  if jsonb_typeof(new.arrow_scores_a) is distinct from 'array'
     or jsonb_typeof(new.arrow_scores_b) is distinct from 'array' then
    raise exception 'Skor anak panah mesti dalam bentuk senarai';
  end if;

  if jsonb_array_length(new.arrow_scores_a) <> (case when new.is_shoot_off then 1 else 3 end)
     or jsonb_array_length(new.arrow_scores_b) <> (case when new.is_shoot_off then 1 else 3 end) then
    raise exception 'End biasa perlu 3 anak panah; shoot-off perlu 1 anak panah setiap pemanah';
  end if;

  if exists (
    select 1 from jsonb_array_elements_text(new.arrow_scores_a) as s(value)
    where s.value !~ '^(0|[1-9]|10)$'
  ) or exists (
    select 1 from jsonb_array_elements_text(new.arrow_scores_b) as s(value)
    where s.value !~ '^(0|[1-9]|10)$'
  ) then
    raise exception 'Setiap anak panah mesti nombor bulat antara 0 hingga 10';
  end if;

  select coalesce(sum(value::integer),0) into new.total_score_a
  from jsonb_array_elements_text(new.arrow_scores_a);
  select coalesce(sum(value::integer),0) into new.total_score_b
  from jsonb_array_elements_text(new.arrow_scores_b);

  if not new.is_shoot_off then
    if new.end_number < 1 or new.end_number > 5 then
      raise exception 'Perlawanan biasa mempunyai maksimum 5 end';
    end if;

    select count(*), coalesce(sum(set_points_a),0), coalesce(sum(set_points_b),0)
      into v_prior_count, v_prior_points_a, v_prior_points_b
    from public.er_match_ends
    where match_id = new.match_id
      and not is_shoot_off
      and end_number < new.end_number
      and id <> new.id;

    if v_prior_count <> new.end_number - 1 then
      raise exception 'Rekod end mesti dimasukkan mengikut turutan tanpa melangkau end';
    end if;
    if v_prior_points_a >= 6 or v_prior_points_b >= 6 then
      raise exception 'Perlawanan sudah dimenangi selepas end sebelumnya';
    end if;
    if exists (
      select 1 from public.er_match_ends
      where match_id = new.match_id and is_shoot_off and id <> new.id
    ) then
      raise exception 'End biasa tidak boleh ditambah selepas shoot-off bermula';
    end if;

    if new.total_score_a > new.total_score_b then
      new.set_points_a := 2; new.set_points_b := 0; new.winner_side := 'a';
    elsif new.total_score_b > new.total_score_a then
      new.set_points_a := 0; new.set_points_b := 2; new.winner_side := 'b';
    else
      new.set_points_a := 1; new.set_points_b := 1; new.winner_side := 'tie';
    end if;

    new.shoot_off_distance_a_mm := null;
    new.shoot_off_distance_b_mm := null;
  else
    if new.end_number < 6 then
      raise exception 'Shoot-off hanya boleh bermula selepas lima end biasa';
    end if;

    select count(*), coalesce(sum(set_points_a),0), coalesce(sum(set_points_b),0)
      into v_prior_count, v_prior_points_a, v_prior_points_b
    from public.er_match_ends
    where match_id = new.match_id and not is_shoot_off;

    if v_prior_count <> 5 or v_prior_points_a <> 5 or v_prior_points_b <> 5 then
      raise exception 'Shoot-off hanya dibenarkan selepas keputusan 5-5 dalam lima end';
    end if;

    select count(*) into v_shoot_count
    from public.er_match_ends
    where match_id = new.match_id and is_shoot_off and id <> new.id;

    if new.end_number <> 6 + v_shoot_count then
      raise exception 'Shoot-off tambahan mesti direkodkan mengikut turutan';
    end if;

    select winner_side into v_previous_shoot_winner
    from public.er_match_ends
    where match_id = new.match_id and is_shoot_off and id <> new.id
    order by end_number desc
    limit 1;

    if v_previous_shoot_winner in ('a','b') then
      raise exception 'Shoot-off telah mempunyai pemenang';
    end if;

    new.set_points_a := 0;
    new.set_points_b := 0;
    if new.total_score_a > new.total_score_b then
      new.winner_side := 'a';
    elsif new.total_score_b > new.total_score_a then
      new.winner_side := 'b';
    elsif new.shoot_off_distance_a_mm is not null
       and new.shoot_off_distance_b_mm is not null
       and new.shoot_off_distance_a_mm < new.shoot_off_distance_b_mm then
      new.winner_side := 'a';
    elsif new.shoot_off_distance_a_mm is not null
       and new.shoot_off_distance_b_mm is not null
       and new.shoot_off_distance_b_mm < new.shoot_off_distance_a_mm then
      new.winner_side := 'b';
    else
      new.winner_side := 'pending';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$function$;
