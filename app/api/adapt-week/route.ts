import { assertAthleteContextHonored } from '@/utils/scheduleAthleteContext';
import { dateIsPaused, trainingIsPaused, type TrainingPause } from '@/utils/trainingPause';
import { sessionIsComplete } from '@/utils/sessionCompletion';
// /app/api/adapt-week/route.ts
//
// Adaptive Week v1 cron. Runs Sunday 20:00 UTC — one hour BEFORE the weekly
// upcoming-week email — so the email can carry the adaptation summary.
//
// For every active plan (race date today or later):
//   1. Identify the week that just ended (Mon–Sun containing "today" in the
//      reference timezone) and the week about to start.
//   2. Determine what was actually completed: sessions.status === 'done',
//      manual completed_sessions rows, or a Strava activity match via the
//      same mergeSessionsWithStrava used by the web app.
//   3. Run the deterministic adaptNextWeek rules engine on next week.
//   4. Persist safely:
//        a. claim plan_adaptations first (unique plan_id+week_index) so retries
//           cannot double-apply load changes after a partial write;
//        b. update plan JSON with the existing coachRevision guard;
//        c. mirror session rows with hard error checks;
//        d. if the claim succeeded but plan save failed, release the claim so a
//           later run can recover; if plan save succeeded, keep the claim so a
//           retry never re-adapts the same week (session mirror may resume).
//
// Testing: ?dry=1 computes and returns everything without writing;
// ?user=<uuid> restricts the run to one user.

import { NextResponse, NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';

import mergeSessionsWithStrava from '@/utils/mergeSessionWithStrava';
import { adaptNextWeek, countShortSessions, type AdaptationChange, type AdaptationInputs, type StructuredPlanSession } from '@/utils/adaptNextWeek';
import type { GeneratedPlan, WeekJson } from '@/types/plan';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type PlanRow = {
  id: string;
  user_id: string;
  race_date: string | null;
  plan: GeneratedPlan | null;
};

type DbSessionRow = {
  id: string;
  date: string;
  sport: string | null;
  title: string | null;
  session_title?: string | null;
  duration: number | null;
  status: string | null;
  raw: any;
};

type CronAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; error: string };

/** Fail closed: missing or invalid credentials never authorize a live run. */
function authorizeCronRequest(req: NextRequest): CronAuthResult {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return {
      ok: false,
      status: 503,
      error: 'CRON_SECRET is not configured',
    };
  }

  const authHeader = req.headers.get('authorization') ?? '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const querySecret = req.nextUrl.searchParams.get('secret') ?? '';

  if (bearerToken === cronSecret || querySecret === cronSecret) {
    return { ok: true };
  }

  return { ok: false, status: 401, error: 'Unauthorized' };
}

function isUniqueViolation(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  if (error.code === '23505') return true;
  return /duplicate key|unique constraint/i.test(String(error.message ?? ''));
}

/** Monday (ISO date) of the week containing "now" in the reference timezone. */
function referenceWeekStart(now = new Date()) {
  const tz = process.env.DAILY_EMAIL_TIMEZONE || 'America/Los_Angeles';
  const todayISO = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

  const anchor = new Date(`${todayISO}T12:00:00Z`);
  const jsDay = anchor.getUTCDay(); // 0 = Sunday
  const offset = jsDay === 0 ? -6 : 1 - jsDay;
  anchor.setUTCDate(anchor.getUTCDate() + offset);
  return anchor.toISOString().slice(0, 10);
}

function addDaysISO(iso: string, days: number) {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function isCountableSport(sport: string | null | undefined) {
  const value = String(sport ?? '').toLowerCase();
  return value === 'swim' || value === 'bike' || value === 'run' || value === 'strength';
}

function isAnchorRow(row: DbSessionRow) {
  const priority = String(row.raw?.priority ?? '').toLowerCase();
  if (priority === 'anchor') return true;
  return /^(long ride|long run)$/i.test(String(row.title ?? '').trim());
}

function weekDates(week: WeekJson): string[] {
  const start = String(week.startDate ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return [];
  return Array.from({ length: 7 }, (_, index) => addDaysISO(start, index));
}

async function mirrorAdaptedSessions(args: {
  supabase: import('@supabase/supabase-js').SupabaseClient;
  userId: string;
  planId: string;
  changes: AdaptationChange[];
  adaptedWeek: WeekJson;
}) {
  const { supabase, userId, planId, changes, adaptedWeek } = args;

  for (const change of changes) {
    const originalTitle = change.change === 'downgraded_intensity' ? change.from : change.title;

    const { data: rows, error: selectError } = await supabase
      .from('sessions')
      .select('id, title')
      .eq('user_id', userId)
      .eq('plan_id', planId)
      .eq('date', change.date)
      .eq('sport', change.sport.toLowerCase());

    if (selectError) throw selectError;

    const candidates = Array.isArray(rows) ? rows : [];
    const target =
      candidates.length === 1
        ? candidates[0]
        : candidates.find(
            (row) => String(row.title ?? '').trim().toLowerCase() === originalTitle.trim().toLowerCase()
          );

    if (!target?.id) {
      throw new Error(
        `adapt-week could not locate session row for ${change.date} ${change.sport} (${originalTitle})`
      );
    }

    const adaptedItems = (adaptedWeek.days?.[change.date] ?? []) as StructuredPlanSession[];
    const sportKey = change.sport.toLowerCase();
    const titleKeys = [change.title, change.to, change.from]
      .map((value) => String(value ?? '').trim().toLowerCase())
      .filter(Boolean);
    const sameSport = adaptedItems.filter(
      (item) => String(item?.sport ?? '').toLowerCase() === sportKey
    );
    // A reduced/capped change may keep the pre-downgrade title while the week
    // JSON already carries the post-downgrade title for the same session.
    const adaptedSession =
      sameSport.find((item) => titleKeys.includes(String(item?.title ?? '').trim().toLowerCase())) ??
      (sameSport.length === 1 ? sameSport[0] : undefined);

    if (!adaptedSession) {
      throw new Error(
        `adapt-week could not locate adapted session payload for ${change.date} ${change.sport} (${change.title})`
      );
    }

    const { error: updateError } = await supabase
      .from('sessions')
      .update({
        title: String(adaptedSession.title ?? change.title),
        session_title: String(adaptedSession.title ?? change.title),
        duration:
          typeof adaptedSession.durationMinutes === 'number' ? adaptedSession.durationMinutes : undefined,
        details: typeof adaptedSession.details === 'string' ? adaptedSession.details : undefined,
        ...(change.change === 'downgraded_intensity' ? { structured_workout: null } : {}),
        raw: adaptedSession,
      })
      .eq('id', target.id);

    if (updateError) throw updateError;
  }
}

export async function GET(req: NextRequest) {
  const auth = authorizeCronRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json(
      { success: false, error: 'SUPABASE_URL/NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not configured' },
      { status: 500 }
    );
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);
  const dryRun = req.nextUrl.searchParams.get('dry') === '1';
  const onlyUser = req.nextUrl.searchParams.get('user');

  const endedWeekStart = referenceWeekStart();
  const endedWeekEnd = addDaysISO(endedWeekStart, 6);
  const todayISO = new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.DAILY_EMAIL_TIMEZONE || 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  let plansQuery = supabase
    .from('plans')
    .select('id, user_id, race_date, plan')
    .or(`race_date.gte.${todayISO},plan->params->secondaryEvent->>raceDate.gte.${todayISO}`)
    .order('created_at', { ascending: false });

  if (onlyUser) plansQuery = plansQuery.eq('user_id', onlyUser);

  const { data: planRows, error: plansError } = await plansQuery;

  if (plansError) {
    console.error('[adapt-week] error fetching plans:', plansError);
    return NextResponse.json({ success: false, error: plansError.message }, { status: 500 });
  }

  // Latest plan per user only.
  const latestByUser = new Map<string, PlanRow>();
  for (const row of (planRows ?? []) as PlanRow[]) {
    if (!latestByUser.has(row.user_id)) latestByUser.set(row.user_id, row);
  }

  const results: Array<Record<string, unknown>> = [];
  let adapted = 0;
  let unchanged = 0;
  let skipped = 0;
  const errors: Array<{ planId: string; error: string }> = [];

  for (const planRow of latestByUser.values()) {
    try {
      const { data: pauseRows, error: pauseError } = await supabase.from('training_pauses').select('*').eq('plan_id', planRow.id).eq('user_id', planRow.user_id);
      if (pauseError) throw pauseError;
      const pauses = (pauseRows ?? []) as TrainingPause[];
      if (trainingIsPaused(pauses)) { skipped += 1; results.push({ planId: planRow.id, summary: 'Training paused; no adaptation.' }); continue; }
      const plan = planRow.plan;
      const weeks = Array.isArray(plan?.weeks) ? (plan!.weeks as WeekJson[]) : [];

      if (!plan || plan.planType !== 'triathlon' || !weeks.length) {
        skipped += 1;
        continue;
      }

      const endedIndex = weeks.findIndex((week) => String(week?.startDate ?? '') === endedWeekStart);
      const nextIndex = endedIndex + 1;

      if (endedIndex < 0 || nextIndex >= weeks.length) {
        skipped += 1;
        continue;
      }

      const nextWeek = weeks[nextIndex];
      const { data: existingAdaptation, error: existingError } = await supabase
        .from('plan_adaptations')
        .select('plan_id, changes')
        .eq('plan_id', planRow.id)
        .eq('week_index', nextIndex)
        .maybeSingle();
      if (existingError) throw existingError;
      if (existingAdaptation) {
        // Claim already exists: never re-run the rules engine. Resume session
        // mirroring from the current plan week when prior writes were partial.
        if (!dryRun && Array.isArray(existingAdaptation.changes) && existingAdaptation.changes.length) {
          await mirrorAdaptedSessions({
            supabase,
            userId: planRow.user_id,
            planId: planRow.id,
            changes: existingAdaptation.changes as AdaptationChange[],
            adaptedWeek: nextWeek,
          });
        }
        skipped += 1;
        continue;
      }

      // ---- Gather what actually happened in the ended week ----
      const [{ data: sessionRows, error: sessionError }, { data: completedRows, error: completedError }, { data: stravaRows, error: stravaError }] = await Promise.all([
        supabase
          .from('sessions')
          .select('id, date, sport, title, session_title, duration, status, raw')
          .eq('user_id', planRow.user_id)
          .eq('plan_id', planRow.id)
          .gte('date', endedWeekStart)
          .lte('date', endedWeekEnd),
        supabase
          .from('completed_sessions')
          .select('date, session_title, status, session_id, completed_at')
          .eq('user_id', planRow.user_id),
        supabase
          .from('strava_activities')
          .select('id, strava_id, sport_type, start_date, start_date_local, moving_time, distance, name')
          .eq('user_id', planRow.user_id)
          .gte('start_date', `${endedWeekStart}T00:00:00`)
          .lte('start_date', `${endedWeekEnd}T23:59:59`),
      ]);

      if (sessionError || completedError || stravaError) throw sessionError ?? completedError ?? stravaError;
      const planned = ((sessionRows ?? []) as DbSessionRow[]).filter((row) => isCountableSport(row.sport) && !dateIsPaused(row.date, pauses));

      // completed_sessions stores both 'done' and 'skipped' rows — a skipped
      // session must never count as completed work.
      const { merged } = mergeSessionsWithStrava(planned as any[], (stravaRows ?? []) as any[], process.env.DAILY_EMAIL_TIMEZONE || 'America/Los_Angeles', completedRows ?? []);
      const stravaMatchedIds = new Set(
        merged.filter((session: any) => session?.stravaActivity).map((session: any) => String(session.id))
      );

      const isCompleted = (row: DbSessionRow) =>
        sessionIsComplete(row, completedRows ?? []) ||
        stravaMatchedIds.has(String(row.id));

      const completedCount = planned.filter(isCompleted).length;
      const plannedCount = planned.length;
      const complianceRatio = plannedCount > 0 ? completedCount / plannedCount : 1;

      const missedAnchors = planned
        .filter((row) => isAnchorRow(row) && !isCompleted(row))
        .map((row) => ({
          title: String(row.title ?? 'Long Ride'),
          durationMinutes: typeof row.duration === 'number' ? row.duration : Number(row.raw?.durationMinutes ?? 0) || null,
        }));

      const raceDate = String(planRow.race_date ?? plan.params?.raceDate ?? '');
      const nextWeekIsRaceWeek = weekDates(nextWeek).includes(raceDate) || weekDates(nextWeek).includes(plan.params?.secondaryEvent?.raceDate ?? '');
      const { data: nextSessions, error: nextSessionsError } = await supabase.from('sessions').select('id,date,title,status,strava_id')
        .eq('user_id', planRow.user_id).eq('plan_id', planRow.id).in('date', weekDates(nextWeek));
      if (nextSessionsError) throw nextSessionsError;

      const inputs: AdaptationInputs = {
        shortMatchedSessions: countShortSessions(merged),
        plannedCount,
        completedCount,
        complianceRatio,
        missedAnchors,
        nextWeekIsRaceWeek,
        nextWeekDeload: Boolean(nextWeek.deload),
        completedNextWeekSessions: (nextSessions ?? []).filter(row => row.strava_id || sessionIsComplete(row, completedRows ?? []))
          .map(row => ({ date: row.date, title: String(row.title ?? '') })),
      };

      const { week: adaptedWeek, changes, summary } = adaptNextWeek({ nextWeek, inputs });

      assertAthleteContextHonored([adaptedWeek], plan.params);
      results.push({
        planId: planRow.id,
        userId: planRow.user_id,
        compliance: Math.round(complianceRatio * 100),
        plannedCount,
        completedCount,
        missedAnchors: missedAnchors.map((anchor) => anchor.title),
        changes,
        summary,
      });

      if (dryRun) continue;

      // ---- Persist (claim → plan → sessions) ----
      const weekStart = addDaysISO(endedWeekStart, 7);
      const claimPayload = {
        user_id: planRow.user_id,
        plan_id: planRow.id,
        week_index: nextIndex,
        week_start: weekStart,
        compliance: Math.round(complianceRatio * 100),
        changes,
        summary,
      };

      const { error: claimError } = await supabase.from('plan_adaptations').insert(claimPayload);
      if (claimError) {
        if (isUniqueViolation(claimError)) {
          // Lost the race to another worker; never re-apply rules for this week.
          skipped += 1;
          continue;
        }
        throw claimError;
      }

      let planSaved = false;
      try {
        if (changes.length) {
          weeks[nextIndex] = adaptedWeek;
          plan.weeks = weeks;

          if (plan.days && typeof plan.days === 'object') {
            for (const [date, items] of Object.entries(adaptedWeek.days ?? {})) {
              (plan.days as Record<string, unknown[]>)[date] = items as unknown[];
            }
          }

          const save = supabase
            .from('plans')
            .update({ plan })
            .eq('id', planRow.id)
            .eq('user_id', planRow.user_id);

          const revision = plan.metadata?.coachRevision;
          const { data: saved, error: planSaveError } = await (typeof revision === 'string'
            ? save.eq('plan->metadata->>coachRevision', revision)
            : save.is('plan->metadata->>coachRevision', null)).select('id').maybeSingle();
          if (planSaveError) throw planSaveError;
          if (!saved) {
            // Concurrent coach edit won; release claim so a later run can retry.
            await supabase
              .from('plan_adaptations')
              .delete()
              .eq('plan_id', planRow.id)
              .eq('week_index', nextIndex);
            skipped += 1;
            continue;
          }
          planSaved = true;

          await mirrorAdaptedSessions({
            supabase,
            userId: planRow.user_id,
            planId: planRow.id,
            changes,
            adaptedWeek,
          });

          adapted += 1;
        } else {
          unchanged += 1;
        }
      } catch (persistError) {
        if (!planSaved) {
          // No plan mutation landed; release the claim so retry is safe.
          await supabase
            .from('plan_adaptations')
            .delete()
            .eq('plan_id', planRow.id)
            .eq('week_index', nextIndex);
        }
        // If planSaved, keep the claim to prevent double adaptation; the next
        // run resumes session mirroring from the existing claim/plan week.
        throw persistError;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[adapt-week] failed for plan ${planRow.id}:`, error);
      errors.push({ planId: planRow.id, error: message });
    }
  }

  return NextResponse.json({
    success: true,
    endedWeek: { start: endedWeekStart, end: endedWeekEnd },
    plansChecked: latestByUser.size,
    adapted,
    unchanged,
    skipped,
    dryRun,
    results: dryRun || onlyUser ? results : undefined,
    errors,
  });
}
