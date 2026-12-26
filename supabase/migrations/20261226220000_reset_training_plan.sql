-- Only the authenticated athlete can reset the plan they confirmed.
-- Lock and archive before removing dependencies. Any failure rolls back every step.
create or replace function public.reset_training_plan(p_plan_id uuid, p_session_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  current_plan public.plans%rowtype;
begin
  if actor is null then raise exception 'Sign in again'; end if;
  select * into current_plan from public.plans where id=p_plan_id and user_id=actor for update;
  if not found then raise exception 'Plan changed. Refresh and try again.'; end if;
  perform 1 from public.sessions where id=p_session_id and plan_id=p_plan_id and user_id=actor for update;
  if not found then raise exception 'Schedule changed. Refresh and try again.'; end if;

  insert into public.plan_history(user_id,source_plan_id,race_type,race_date,plan,sessions,completed_sessions,archived_at)
  values(actor,p_plan_id,current_plan.race_type,current_plan.race_date,current_plan.plan,
    coalesce((select jsonb_agg(to_jsonb(s) order by s.date) from public.sessions s
      where s.user_id=actor and s.plan_id=p_plan_id),'[]'::jsonb),
    coalesce((select jsonb_agg(to_jsonb(c) order by c.date) from public.completed_sessions c
      where c.user_id=actor and c.plan_id=p_plan_id),'[]'::jsonb),now());

  delete from public.training_pauses where user_id=actor and plan_id=p_plan_id;
  delete from public.completed_sessions where user_id=actor and plan_id=p_plan_id;
  delete from public.sessions where user_id=actor and plan_id=p_plan_id;
  delete from public.plans where user_id=actor and id=p_plan_id;
  if not found then raise exception 'Plan changed during reset'; end if;
end;
$$;
revoke all on function public.reset_training_plan(uuid,uuid) from public,anon;
grant execute on function public.reset_training_plan(uuid,uuid) to authenticated;
