-- Service-only optimistic transaction. A replacement reuses the plan UUID,
-- so check the actual snapshot and every original session before committing.
create or replace function public.apply_coached_sessions(
  p_user uuid, p_id uuid, p_before jsonb, p_after jsonb, p_edits jsonb
) returns integer language plpgsql security invoker set search_path = public as $$
declare
  edit jsonb;
  count_saved integer := 0;
begin
  if jsonb_typeof(p_edits) is distinct from 'array' or jsonb_typeof(p_after) is distinct from 'object'
    or p_before #>> '{metadata,timedWorkouts}' is distinct from 'true'
    or p_before->'params' is distinct from p_after->'params'
  then raise exception 'invalid coaching request'; end if;
  if exists (select 1 from public.training_pauses where user_id=p_user and plan_id=p_id and status='paused')
  then raise exception 'training paused'; end if;
  -- Update plan first so the existing history trigger snapshots original sessions.
  update public.plans set plan=p_after where id=p_id and user_id=p_user and plan::jsonb=p_before;
  if not found then raise exception 'stale coaching request'; end if;
  for edit in select value from jsonb_array_elements(p_edits) loop
    update public.sessions s set
      details=edit->>'details', structured_workout=edit->>'details', raw=edit->'raw',
      title=edit->>'title', session_title=edit->>'title', duration=(edit->>'duration')::integer
    where s.id::text=edit->>'id' and s.plan_id=p_id and s.user_id=p_user
      and s.status='planned' and s.strava_id is null and s.date=(edit->>'date')::date
      and s.title=edit->>'previousTitle' and s.duration=(edit->>'previousDuration')::integer
      and s.details=edit->>'previous' and s.structured_workout=s.details
      and s.raw::jsonb=edit->'previousRaw'
      and (edit->>'duration')::integer between 3 and s.duration
      and edit->>'details'=edit#>>'{raw,details}'
      and not exists (select 1 from public.completed_sessions c where c.user_id=p_user
        and coalesce(c.status,'done') <> 'planned' and (c.session_id=s.id or
          (c.session_id is null and c.date=s.date and lower(trim(c.session_title))=lower(trim(s.title)))));
    if not found then raise exception 'session changed during review'; end if;
    count_saved := count_saved+1;
  end loop;
  return count_saved;
end $$;
revoke all on function public.apply_coached_sessions(uuid,uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.apply_coached_sessions(uuid,uuid,jsonb,jsonb,jsonb) to service_role;

-- Existing opt-ins only. Never turns coaching on for a legacy plan.
create or replace function public.set_plan_coaching(p_id uuid,p_enabled boolean)
returns void language plpgsql security invoker set search_path = public as $$
begin
  update public.plans set plan=jsonb_set(plan::jsonb,'{metadata,coaching,enabled}',to_jsonb(p_enabled))
    where user_id=auth.uid() and id=p_id and plan::jsonb #>> '{metadata,coaching,version}'='1'
      and p_enabled is not null;
  if not found then raise exception 'coaching configuration unavailable'; end if;
end $$;
revoke all on function public.set_plan_coaching(uuid,boolean) from public,anon;
grant execute on function public.set_plan_coaching(uuid,boolean) to authenticated;
