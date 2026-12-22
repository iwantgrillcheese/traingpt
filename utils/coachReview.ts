import type { SupabaseClient } from '@supabase/supabase-js';
import {
  coachWorkouts,
  editFor,
  localClock,
  selectForReview,
  shiftDate,
  type Coaching,
  type Stored,
} from '@/utils/planCoach';
import { findCompletion } from '@/utils/sessionCompletion';
import { dateIsPaused, trainingIsPaused } from '@/utils/trainingPause';
import type { GeneratedPlan } from '@/types/plan';

type RecordPlan = { id: string; user_id: string; plan: GeneratedPlan };
export async function review(db: SupabaseClient, record: RecordPlan, now: Date) {
  const { plan, user_id: user, id } = record;
  const config = plan.metadata?.coaching as Coaching | undefined;
  if (
    config?.version !== 1 ||
    config.enabled !== true ||
    !plan.metadata?.timedWorkouts ||
    plan.planType !== 'triathlon'
  )
    return 0;
  const { date, hour } = localClock(now, config.zone);
  if (hour < 18 || hour > 20) return 0;
  const mode = new Date(date).getUTCDay() === 0 ? 'weekly' : 'evening';
  const tomorrow = shiftDate(date, 1),
    end = shiftDate(date, mode === 'weekly' ? 7 : 1);
  if (!plan.weeks.some((w) => Object.keys(w.days).some((d) => d >= tomorrow && d <= end && w.days[d].length)))
    return 0;
  const [pause, scheduled, completion] = await Promise.all([
    db.from('training_pauses').select('*').eq('user_id', user).eq('plan_id', id),
    db
      .from('sessions')
      .select('id,date,title,duration,sport,details,structured_workout,raw,status,strava_id')
      .eq('user_id', user)
      .eq('plan_id', id)
      .gte('date', shiftDate(date, -7))
      .lte('date', end),
    db
      .from('completed_sessions')
      .select('session_id,session_title,date,status')
      .eq('user_id', user)
      .gte('date', shiftDate(date, -7))
      .lte('date', end),
  ]);
  if (pause.error || scheduled.error || completion.error) throw Error('Review data unavailable');
  if (trainingIsPaused(pause.data || [])) return 0;
  const available = (scheduled.data as Stored[]).filter((r) => !dateIsPaused(r.date, pause.data || []));
  const status = (r: Stored) =>
    r.strava_id ? 'done' : findCompletion(completion.data || [], r)?.status || r.status;
  const pending = available.filter(
    (r) => r.status === 'planned' && status(r) === 'planned' && r.raw?.coach?.easy !== true,
  );
  const rows = selectForReview(pending, date, mode) as Stored[];
  if (!rows.length) return 0;
  const past = available.filter((s) => s.date <= date);
  const completed = {
    done: past.filter((r) => status(r) === 'done').length,
    skipped: past.filter((r) => status(r) === 'skipped').length,
  };
  const history =
    config.history === true
      ? await db
          .from('strava_activities')
          .select('start_date,sport_type,distance,moving_time')
          .eq('user_id', user)
          .gte('start_date', new Date(+now - 56 * 86400000).toISOString())
          .order('start_date', { ascending: false })
          .limit(1000)
      : { data: [], error: null };
  if (history.error) throw Error('History unavailable');
  const result = await coachWorkouts({
    config,
    mode,
    date,
    params: plan.params,
    weeks: plan.weeks,
    rows,
    activities: history.data || [],
    completed,
    now: +now,
  });
  if (!result.updates.length) throw Error('No usable workout instructions');
  const after = structuredClone(plan);
  const edits = result.updates.map(({ row, raw }) => {
    const week = after.weeks.find((w) => w.days[row.date]);
    const slots = week?.days[row.date]?.filter(
      (s) => typeof s !== 'string' && s.sport === row.sport && s.details === row.details,
    );
    if (slots?.length !== 1 || typeof slots[0] === 'string' || !week) throw Error('Stale slot');
    Object.assign(slots[0], raw);
    if (after.days) after.days[row.date] = week.days[row.date];
    return editFor(row as Stored, raw, raw.coach.easy ? raw.title : row.title);
  });
  after.metadata = {
    ...after.metadata,
    coaching: { ...config, strategy: result.strategy, focus: result.focus },
  };
  const saved = await db.rpc('apply_coached_sessions', {
    p_user: user,
    p_id: id,
    p_before: plan,
    p_after: after,
    p_edits: edits,
  });
  if (saved.error) throw Error('Review conflict');
  return edits.length;
}
