import {fitsSlot,timedFormat} from '@/utils/timedWorkout';
// /app/api/enrich-week/route.ts
//
// Enriches a single week of an already-saved running or triathlon plan.
// The scaffold is the source of truth for structure, dates, durations, and
// zone targets. This route asks the LLM to upgrade ONLY the `details` text of
// each session — adding concrete prescriptions and week-over-week continuity
// ("last week 3x8' at threshold, this week 3x10'") — then writes the enriched
// details back to both the plan JSON and the sessions table.
//
// Design constraints:
// - One week per call (fast, fits serverless budgets, client drives sequencing).
// - Idempotent: re-running a week simply re-enriches it.
// - Fail-safe: if the model output is invalid, the scaffold details stay.

import { assertAthleteContextHonored } from '@/utils/scheduleAthleteContext';
import { NextResponse } from 'next/server';
import OpenAI from 'openai';

import { AuthError, assertSameUser, createRouteSupabaseClient, requireUser } from '@/lib/supabase/server';
import { stripUnsupportedParams } from '@/utils/openaiSafeParams';
import type { GeneratedPlan, WeekJson } from '@/types/plan';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type StructuredSession = {
  sport?: string;
  title?: string;
  details?: string;
  type?: string;
  durationMinutes?: number;
  priority?: string;
  purpose?: string;
  intensity?: string;
  coachNote?: string;
};

type EnrichedSessionOut = {
  date: string;
  sport: string;
  title: string;
  details: string;
};

function getOpenAI() {
  const key = process.env.OPENAI_API_KEY;
  if (!key || !key.trim()) throw new Error('OPENAI_API_KEY is missing');
  return new OpenAI({ apiKey: key });
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function asStructuredSessions(items: unknown): StructuredSession[] {
  return Array.isArray(items) ? items.filter(isPlainRecord) as StructuredSession[] : [];
}

/** Compact summary of the previous week's key sessions for progression context. */
function summarizePrevWeek(prev: WeekJson | undefined): string {
  if (!prev || !isPlainRecord(prev.days)) return 'This is the first week of the plan. Establish baselines; do not reference a previous week.';

  const lines: string[] = [];
  for (const [date, items] of Object.entries(prev.days)) {
    for (const item of asStructuredSessions(items)) {
      const priority = String(item.priority ?? '');
      const isKey = priority === 'anchor' || priority === 'key';
      const title = String(item.title ?? '');
      if (!isKey && !/long ride|long run|brick|threshold|quality/i.test(title)) continue;
      const dur = Number(item.durationMinutes ?? 0);
      const firstDetail = String(item.details ?? '').split('\n').find((l) => /workout:/i.test(l)) ?? '';
      lines.push(`- ${date} ${title}${dur ? ` (${dur}min)` : ''}${firstDetail ? ` — ${firstDetail.replace(/workout:\s*/i, '').slice(0, 140)}` : ''}`);
    }
  }

  return lines.length
    ? `Previous week (${prev.label}, ${prev.phase}${prev.deload ? ', deload' : ''}) key sessions:\n${lines.join('\n')}`
    : `Previous week was ${prev.label} (${prev.phase}${prev.deload ? ', deload' : ''}).`;
}

const ENRICH_SYSTEM_PROMPT = `
You are an endurance coach refining an already-structured running or triathlon training week.

The week's structure is FINAL: dates, sports, titles, session types, and durations must not change.
Your only job is to rewrite each session's "details" so it reads like a real coach wrote it.

Each details value MUST:
${timedFormat}
- Use the athlete's FTP / threshold pace / swim pace to write NUMERIC targets. Never write only "easy" or "moderate" when numbers are available.
- Write swim main sets as actual sets (e.g. alternating drill and freestyle lengths) — never "45min endurance swim".
- Fit the prescribed durationMinutes. Do not make sessions harder or longer than prescribed.
- No motivational filler. No markdown. Plain text with the five labeled lines.

Return ONLY valid JSON:
{"sessions":[{"date":"YYYY-MM-DD","sport":"...","title":"...","details":"..."}]}
Return exactly one entry per session slot you were given, with date/sport/title copied verbatim.
`.trim();

function buildEnrichUserPrompt({
  plan,
  week,
  weekIndex,
  prevSummary,
}: {
  plan: GeneratedPlan;
  week: WeekJson;
  weekIndex: number;
  prevSummary: string;
}) {
  const p = plan.params ?? ({} as GeneratedPlan['params']);
  const slots: Array<Record<string, unknown>> = [];

  for (const [date, items] of Object.entries(week.days ?? {})) {
    for (const item of asStructuredSessions(items)) {
      slots.push({
        date,
        sport: item.sport ?? '',
        title: item.title ?? '',
        type: item.type ?? '',
        priority: item.priority ?? '',
        durationMinutes: item.durationMinutes ?? null,
        currentDetails: item.details ?? '',
      });
    }
  }

  return `
## Athlete
- Plan type: ${plan.planType}
- Race: ${p.raceType} on ${p.raceDate}
- Experience: ${p.experience ?? 'unknown'}
- Max weekly hours: ${p.maxHours}
- Bike FTP: ${p.bikeFTP ?? p.bikeFtp ?? 'unknown'} watts
- Run threshold pace: ${p.runPace ?? 'unknown'}
- Swim threshold pace: ${p.swimPace ?? 'unknown'} per 100m
- Athlete notes: ${p.athleteNotes?.trim() || 'none'}

## Week being enriched
- ${week.label} (${week.phase}${week.deload ? ', deload' : ''}), week ${weekIndex + 1} of ${plan.weeks?.length ?? '?'}
- Start date: ${week.startDate}

## ${prevSummary}

Confirmed structured constraints are authoritative; notes are context only. Do not override dates, sport, duration, priority, or hard availability.

## Session slots (structure is final — rewrite "details" only)
${JSON.stringify(slots, null, 2)}
`.trim();
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const planId = typeof body?.planId === 'string' ? body.planId : '';
    const weekIndex = Number.isInteger(body?.weekIndex) ? Number(body.weekIndex) : -1;
    const clientUserId = typeof body?.clientUserId === 'string' ? body.clientUserId : '';

    if (!planId || weekIndex < 0) {
      return NextResponse.json({ ok: false, error: 'planId and weekIndex are required' }, { status: 400 });
    }

    const supabase = await createRouteSupabaseClient(req);
    const user = await requireUser(supabase);
    assertSameUser({ authenticatedUserId: user.id, requestedUserId: clientUserId || null, routeName: 'enrich-week' });

    const { data: planRow, error: planError } = await supabase
      .from('plans')
      .select('id, user_id, plan')
      .eq('id', planId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (planError || !planRow?.plan) {
      return NextResponse.json({ ok: false, error: 'Plan not found' }, { status: 404 });
    }

    const plan = planRow.plan as GeneratedPlan;

    if (!['triathlon', 'running', 'run'].includes(plan.planType)) {
      return NextResponse.json({ ok: true, skipped: true, reason: 'This plan type does not use post-generation enrichment.' });
    }

    if(plan.metadata?.timedWorkouts) return NextResponse.json({ok:true,skipped:true,reason:'Already detailed'});
    const weeks = Array.isArray(plan.weeks) ? plan.weeks : [];
    const week = weeks[weekIndex];
    if (!week || !isPlainRecord(week.days)) {
      return NextResponse.json({ ok: false, error: `Week ${weekIndex} not found` }, { status: 404 });
    }

    assertAthleteContextHonored([week], plan.params);
    const prevSummary = summarizePrevWeek(weeks[weekIndex - 1]);
    const model = process.env.ENRICH_MODEL ?? process.env.PLAN_MODEL ?? 'gpt-4o';

    let enriched: EnrichedSessionOut[] = [];
    try {
      const openai = getOpenAI();
      const resp = await openai.chat.completions.create(
        stripUnsupportedParams({
          model,
          top_p: 1,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: ENRICH_SYSTEM_PROMPT },
            { role: 'user', content: buildEnrichUserPrompt({ plan, week, weekIndex, prevSummary }) },
          ],
        }),
        { timeout: 25_000, maxRetries: 0, signal: AbortSignal.timeout(25_000) }
      );
      const parsed = JSON.parse(resp.choices[0]?.message?.content ?? '{}');
      enriched = Array.isArray(parsed?.sessions) ? parsed.sessions : [];
    } catch (error) {
      console.error('[enrich-week] LLM call failed; keeping scaffold details', {
        planId,
        weekIndex,
        error: error instanceof Error ? error.message : String(error),
      });
      return NextResponse.json({ ok: true, enrichedCount: 0, kept: 'scaffold' });
    }

    // Apply enriched details onto matching slots only. Anything unmatched or
    // invalid keeps its deterministic scaffold details.
    const updates: Array<{ date: string; sport: string; title: string; duration: number; details: string }> = [];
    let totalSlots=0;
    let enrichedCount = 0;

    for (const [date, items] of Object.entries(week.days)) {
      const sessions = asStructuredSessions(items);
      for (const session of sessions) {
        if(session.type==='race_day'||!session.durationMinutes) continue;
        totalSlots++;
        const match = enriched.find(
          (e) =>
            isPlainRecord(e) &&
            String(e.date) === date &&
            String(e.sport ?? '').toLowerCase() === String(session.sport ?? '').toLowerCase() &&
            String(e.title ?? '').trim().toLowerCase() === String(session.title ?? '').trim().toLowerCase()
        );
        if (match && fitsSlot(match.details,session.durationMinutes)) {
          session.details = match.details.trim();
          updates.push({ date, duration:session.durationMinutes, sport: String(session.sport ?? ''), title: String(session.title ?? ''), details: session.details });
          enrichedCount += 1;
        }
      }
      week.days[date] = sessions as any;
    }

    if(!totalSlots||updates.length!==totalSlots)return NextResponse.json({ok:true,kept:'scaffold',enrichedCount:0,totalSlots});
    // Mirror enriched details onto sessions rows so calendar/Today views update.
    for (const update of updates) {
      const { data: rows } = await supabase
        .from('sessions')
        .select('id, title, structured_workout')
        .eq('duration', update.duration)
        .eq('user_id', user.id)
        .eq('plan_id', planId)
        .eq('date', update.date)
        .eq('sport', update.sport.toLowerCase());

      const candidates = Array.isArray(rows) ? rows : [];
      const target =
        candidates.length === 1
          ? candidates[0]
          : candidates.find((r) => String(r.title ?? '').trim().toLowerCase() === update.title.trim().toLowerCase());

      if (!target?.id) return NextResponse.json({ok:false,error:'Session no longer matches the plan.'},{status:409});
      if (target.structured_workout != null) continue;
      const { data: saved, error } = await supabase.from('sessions')
        .update({ details: update.details })
        .eq('id', target.id).eq('user_id', user.id).eq('plan_id', planId)
        .eq('date', update.date).eq('duration', update.duration)
        .is('structured_workout', null).select('id').maybeSingle();
      if (error || !saved) return NextResponse.json({ ok: false, error: 'Could not save session details.' }, { status: 409 });
    }

    // Persist plan JSON with enrichment progress metadata.
    const metadata = isPlainRecord(plan.metadata) ? plan.metadata : {};
    const enrichment = isPlainRecord(metadata.enrichment) ? metadata.enrichment : {};
    const enrichedWeeks = Array.isArray((enrichment as any).enrichedWeeks) ? (enrichment as any).enrichedWeeks : [];
    if (!enrichedWeeks.includes(weekIndex)) enrichedWeeks.push(weekIndex);

    plan.weeks = weeks;
    plan.metadata = {
      ...metadata,
      enrichment: {
        ...(enrichment as Record<string, unknown>),
        enrichedWeeks,
        pending: enrichedWeeks.length < weeks.length,
        updatedAt: new Date().toISOString(),
      },
    } as GeneratedPlan['metadata'];

    // Rebuild the flattened days map for the enriched week's dates.
    if (isPlainRecord(plan.days)) {
      for (const [date, items] of Object.entries(week.days)) {
        (plan.days as Record<string, unknown[]>)[date] = items as unknown[];
      }
    }

    const { error: saveError } = await supabase
      .from('plans')
      .update({ plan })
      .eq('id', planId)
      .eq('user_id', user.id);

    if (saveError) {
      console.error('[enrich-week] failed to save plan JSON', saveError);
      return NextResponse.json({ ok: false, error: 'Failed to save enriched week' }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      weekIndex,
      enrichedCount,
      totalSlots,
      pendingWeeks: weeks.length - enrichedWeeks.length,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: error.status });
    }
    console.error('[enrich-week] unexpected error', error);
    return NextResponse.json({ ok: false, error: 'Failed to enrich week' }, { status: 500 });
  }
}
