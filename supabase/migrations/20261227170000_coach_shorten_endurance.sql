-- Apply a single reviewed proposal. The caller never supplies plan JSON or a user ID.
create or replace function public.apply_coach_change(
  p_session uuid, p_expected date, p_minutes integer, p_date date, p_new_minutes integer, p_zone text
) returns void language plpgsql security invoker set search_path = public as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone p_zone)::date;
  s public.sessions%rowtype;
  doc jsonb; w jsonb; item jsonb; slots jsonb;
  idx integer; pid uuid; details_text text;
begin
  if uid is null or today is null or p_expected is null or p_date is null or p_new_minutes is null
    or p_minutes is null or least(p_expected,p_date) < today
    or p_date >= date_trunc('week',today)::date + 14
    or date_trunc('week',p_expected) <> date_trunc('week',p_date)
    or p_new_minutes < 20 or (p_expected = p_date and p_new_minutes >= p_minutes)
    or (p_expected <> p_date and p_new_minutes <> p_minutes)
    then raise exception 'Invalid change'; end if;
  select plan_id into pid from public.sessions where id=p_session and user_id=uid;
  select plan into doc from public.plans where user_id=uid and id=pid for update;
  if doc is null or exists(select 1 from public.training_pauses where plan_id=pid and user_id=uid and status='paused')
    then raise exception 'No active plan'; end if;
  select * into s from public.sessions where id=p_session and user_id=uid and plan_id=pid for update;
  if not found or s.date is distinct from p_expected or s.duration is distinct from p_minutes
    or coalesce(s.status,'planned') <> 'planned' or s.strava_id is not null
    or exists(select 1 from public.completed_sessions c where c.user_id=uid and c.status in ('done','skipped')
      and (c.session_id=s.id or (c.session_id is null and c.date=s.date and c.session_title=s.title)))
    or exists(select 1 from public.sessions other where other.user_id=uid and other.id<>p_session
      and other.date in (p_expected,p_date) and lower(other.sport) <> 'rest')
    then raise exception 'Session changed or slot occupied'; end if;
  select value, (ordinality-1)::integer into w,idx from jsonb_array_elements(doc->'weeks') with ordinality
    where value->'days' ? p_expected::text;
  slots := w->'days'->p_expected::text;
  item := slots->0;
  if w is null or jsonb_array_length(slots) is distinct from 1
    or not (
      (coalesce(item->>'type','') in ('bike_endurance','run_easy','swim_technique','swim_endurance')
        and coalesce(item->>'priority','') <> 'anchor')
      or (p_date = p_expected and p_new_minutes < p_minutes and
        ((coalesce(item->>'type','') = 'long_run' and lower(coalesce(s.title,'')) = 'long run' and lower(coalesce(s.sport,'')) = 'run')
        or (coalesce(item->>'type','') = 'long_ride' and lower(coalesce(s.title,'')) = 'long ride' and lower(coalesce(s.sport,'')) = 'bike')))
    )
    or lower(item->>'sport') is distinct from lower(s.sport)
    or item->>'title' is distinct from s.title or (item->>'durationMinutes')::integer is distinct from p_minutes
    or (p_expected<>p_date and coalesce(jsonb_array_length(w->'days'->p_date::text),0)>0)
    or w->>'phase' ilike '%taper%' or p_date::text >= doc->'params'->>'raceDate'
    then raise exception 'Protected workout or stale plan'; end if;
  if p_date<>p_expected then
    -- Existing function checks confirmed rest days and sport-specific availability.
    perform public.move_training_session(p_session,p_date);
    w := jsonb_set(w,array['days',p_expected::text],'[]'::jsonb);
    doc := jsonb_set(doc,array['days',p_expected::text],'[]'::jsonb);
  else
    details_text := format(E'Purpose: Maintain consistency.\nWorkout: %smin easy aerobic %s at relaxed effort.\nCoach note: Shortened at your request.',p_new_minutes,s.sport);
    if item->>'type' in ('long_run','long_ride') and nullif(item->>'intensity','') is not null then
      details_text := details_text || E'\nIntensity: ' || (item->>'intensity');
    end if;
    item := (item - 'description' - 'intensity' - 'coachNote' - 'purpose') ||
      jsonb_build_object('durationMinutes',p_new_minutes,'details',details_text,'intensity',case when item->>'type' in ('long_run','long_ride') then coalesce(item->>'intensity','Easy') else 'Easy' end);
    update public.sessions set duration=p_new_minutes,details=details_text,raw=item,structured_workout=null
      where id=s.id and user_id=uid;
  end if;
  w := jsonb_set(w,array['days',p_date::text],jsonb_build_array(item));
  doc := jsonb_set(doc,array['weeks',idx::text],w);
  doc := jsonb_set(doc,array['days',p_date::text],jsonb_build_array(item));
  doc := jsonb_set(doc,'{metadata}',coalesce(doc->'metadata','{}'::jsonb) ||
      jsonb_build_object('coachRevision',gen_random_uuid()));
  update public.plans set plan=doc where id=pid and user_id=uid;
  if not found then raise exception 'Plan unavailable'; end if;
end;
$$;
revoke all on function public.apply_coach_change(uuid,date,integer,date,integer,text) from public,anon;
grant execute on function public.apply_coach_change(uuid,date,integer,date,integer,text) to authenticated;
