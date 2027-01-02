// /utils/adaptNextWeek.ts
//
// Adaptive Week v1: a PURE, deterministic rules engine that adjusts next
// week's already-scaffolded sessions based on what actually happened last
// week. No LLM in the loop — adaptation decisions must be reliable,
// explainable, and free. The principles:
//
//   1. NEVER increase load in response to missed training.
//   2. Missed anchor (Long Ride / Long Run) → repeat its progression, don't stack.
//   3. Mostly-missed week → reset: trim volume, convert quality to endurance.
//   4. Partially-missed week → downgrade one quality session.
//   5. Race week is untouchable. Deload weeks only get the anchor-repeat rule.
//
// Every change carries a human-readable reason, and the whole adaptation is
// summarized in plain language for the weekly email / UI diff.

import type { WeekJson } from '@/types/plan';

export type StructuredPlanSession = {
  sport?: string;
  title?: string;
  details?: string;
  type?: string;
  durationMinutes?: number;
  priority?: string;
  [key: string]: unknown;
};

export type AdaptationChange = {
  date: string;
  sport: string;
  title: string;
  change: 'capped_duration' | 'reduced_duration' | 'downgraded_intensity';
  from: string;
  to: string;
  reason: string;
};

export type AdaptationInputs = {
  shortMatchedSessions?: number;
  plannedCount: number; // non-rest planned sessions in the ended week
  completedCount: number;
  complianceRatio: number; // 0..1
  missedAnchors: Array<{ title: string; durationMinutes: number | null }>;
  nextWeekIsRaceWeek: boolean;
  nextWeekDeload: boolean;
  trainingPaused?: boolean;
  easeBackIn?: boolean;
  easeVolumeFactor?: number;
  completedNextWeekSessions?: Array<{ date: string; title: string }>;
};

export type AdaptationResult = {
  week: WeekJson;
  changes: AdaptationChange[];
  summary: string;
};

const MIN_SESSION_MINUTES = 20;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function roundTo5(minutes: number) {
  return Math.max(MIN_SESSION_MINUTES, Math.round(minutes / 5) * 5);
}

function isRestOrRace(session: StructuredPlanSession) {
  const sport = String(session.sport ?? '').toLowerCase();
  const title = String(session.title ?? '').toLowerCase();
  return sport === 'rest' || sport === 'other' || /race day|rest day/.test(title);
}

function isAnchor(session: StructuredPlanSession) {
  if (String(session.priority ?? '').toLowerCase() === 'anchor') return true;
  return /^(long ride|long run)$/i.test(String(session.title ?? '').trim());
}

function isQuality(session: StructuredPlanSession) {
  const type = String(session.type ?? '').toLowerCase();
  const title = String(session.title ?? '').toLowerCase();
  return /quality/.test(type) || /threshold|intervals|benchmark/.test(title);
}

function fitReducedWorkout(session: StructuredPlanSession) {
  const minutes = Number(session.durationMinutes);
  const sport = String(session.sport || '').toLowerCase();
  if (!(minutes > 0) || !['run', 'bike', 'swim'].includes(sport)) return;
  // Never display the previous longer interval sequence after reducing a
  // session. The conservative adaptation is intentionally aerobic.
  const safeIntensity = typeof session.intensity === 'string' &&
    !/threshold|interval|tempo|stride|hard|race effort/i.test(session.intensity) ? session.intensity : '';
  const intensity = (safeIntensity ? safeIntensity + ' ' : '') + 'Conversational RPE 2–3/10; stay comfortable.';
  session.intensity = intensity;
  session.details = `Purpose: Preserve consistency at the reduced training load.\nWorkout: ${minutes}min easy aerobic ${sport} at comfortable effort.\nIntensity: ${intensity}`;
}

function annotate(session: StructuredPlanSession, reason: string) {
  const details = String(session.details ?? '').trim();
  const line = `Adaptation: ${reason}`;
  session.details = details ? `${details}\n${line}` : line;
}

function downgradeToEndurance(session: StructuredPlanSession): { from: string; to: string } | null {
  const sport = String(session.sport ?? '').toLowerCase();
  const from = String(session.title ?? '');

  if (['bike','run','swim'].includes(sport)) {
    session.intensity = 'Easy';
    session.purpose = 'Rebuild consistency';
    session.coachNote = 'Keep this session comfortable.';
    session.details = `Purpose: Rebuild consistency.\nWorkout: ${session.durationMinutes ?? ''} min easy aerobic ${sport} at comfortable effort.`;
  }
  if (sport === 'swim') {
    session.title = 'Swim Technique';
    session.type = 'swim_technique';
    return { from, to: 'Swim Technique' };
  }
  if (sport === 'bike') {
    session.title = 'Bike Endurance';
    session.type = 'bike_endurance';
    return { from, to: 'Bike Endurance' };
  }
  if (sport === 'run') {
    session.title = 'Run Easy';
    session.type = 'run_easy';
    return { from, to: 'Run Easy' };
  }
  return null;
}

function cloneWeek(week: WeekJson): WeekJson {
  return JSON.parse(JSON.stringify(week)) as WeekJson;
}

function eachSession(week: WeekJson, fn: (session: StructuredPlanSession, date: string) => void) {
  for (const [date, items] of Object.entries(week.days ?? {})) {
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (isPlainRecord(item)) fn(item as StructuredPlanSession, date);
    }
  }
}

function buildSummary(inputs: AdaptationInputs, changes: AdaptationChange[]): string {
  const { completedCount, plannedCount } = inputs;
  const base =
    plannedCount > 0
      ? `You completed ${completedCount} of ${plannedCount} sessions last week.`
      : 'Last week had no scheduled sessions.';

  if (inputs.nextWeekIsRaceWeek) {
    return `${base} It's race week — the plan stays exactly as designed. Trust the taper.`;
  }

  if (!changes.length) {
    if (inputs.complianceRatio >= 0.8) {
      return `${base} Right on track — next week runs as planned. Protect the long ride and long run first.`;
    }
    return `${base} Next week runs as planned. Aim to bank the key sessions early in case life gets busy.`;
  }

  const capped = changes.filter((change) => change.change === 'capped_duration');
  const reduced = changes.filter((change) => change.change === 'reduced_duration');
  const downgraded = changes.filter((change) => change.change === 'downgraded_intensity');

  const parts: string[] = [];
  if (capped.length) {
    parts.push(
      `held ${capped.map((change) => change.title).join(' and ')} at last week's planned duration instead of progressing (the missed session needs to be absorbed, not stacked)`
    );
  }
  if (downgraded.length) {
    parts.push(`converted ${downgraded.map((change) => `${change.from} to ${change.to}`).join(', ')} to rebuild rhythm before intensity`);
  }
  if (reduced.length && !capped.length) {
    parts.push(`trimmed overall volume about 15–20% to reset after a tough week`);
  } else if (reduced.length) {
    parts.push(`trimmed supporting volume to keep the week absorbable`);
  }

  return `${base} I adjusted next week: ${parts.join('; ')}. Consistency beats catching up.`;
}

export function countShortSessions(rows: Array<{ duration?: number | null; completedDurationMinutes?: number | null }>) {
  return rows.filter(({ duration, completedDurationMinutes: actual }) =>
    duration != null && duration >= 30 && actual != null && actual > 0 && actual < duration * 0.75
  ).length;
}

export function adaptNextWeek({
  nextWeek,
  inputs,
}: {
  nextWeek: WeekJson;
  inputs: AdaptationInputs;
}): AdaptationResult {
  const week = cloneWeek(nextWeek);
  const changes: AdaptationChange[] = [];
  const applyToSessions = (fn: (session: StructuredPlanSession, date: string) => void) => eachSession(week, (session, date) => {
    if (inputs.completedNextWeekSessions?.some(done => done.date === date && done.title === session.title)) return;
    fn(session, date);
  });

  if (inputs.trainingPaused) return { week, changes, summary: 'Training is paused. The plan stays unchanged; paused sessions are not missed training.' };

  if (inputs.easeBackIn) {
    const reason = 'Conservative return week: reduced aerobic volume, with intensity held back.';
    applyToSessions((session, date) => {
      if (isRestOrRace(session)) return;
      const current = Number(session.durationMinutes ?? 0);
      const factor = inputs.easeVolumeFactor ?? 0.75;
      const next = Math.min(current, roundTo5(current * Math.max(0.5, Math.min(1, factor))));
      if (current > 0 && next < current) {
        session.durationMinutes = next;
        changes.push({ date, sport: String(session.sport ?? ''), title: String(session.title ?? ''), change: 'reduced_duration', from: `${current}min`, to: `${next}min`, reason });
      }
      if (isQuality(session)) {
        const swap = downgradeToEndurance(session);
        if (swap) changes.push({ date, sport: String(session.sport ?? ''), title: swap.to, change: 'downgraded_intensity', ...swap, reason });
      }
      // Do not leave the old threshold prescription or old duration in details.
      session.details = `Purpose: Ease back into consistent training.\nWorkout: ${session.durationMinutes ?? current}min easy aerobic ${session.sport ?? 'training'}, at conversational effort.\nCoach note: ${reason}`;
    });
    return { week, changes, summary: reason };
  }

  // Rule 0: race week is sacred. No signal, no adaptation needed either way.
  if (inputs.nextWeekIsRaceWeek || inputs.plannedCount === 0) {
    return { week, changes, summary: buildSummary(inputs, changes) };
  }

  // Rule 0.5 — dormancy guard: a completely silent week (no completions, no
  // Strava, no manual marks) means the athlete is paused, not struggling.
  // Rewriting a plan nobody is following helps no one, and repeating a 20%
  // trim every silent week would shrink the plan into nothing. Adaptation
  // rules below are for athletes who showed up partially.
  if (inputs.completedCount === 0) {
    return {
      week,
      changes,
      summary: `Last week didn't happen — life does that sometimes. The plan is right where you left it: this week runs as written, and the only move that matters is doing the very next session on the calendar.`,
    };
  }

  // Rule 1 — anchor repeat: a missed Long Ride / Long Run means next week's
  // matching anchor must not progress past what was already missed.
  for (const missed of inputs.missedAnchors) {
    const cap = Number(missed.durationMinutes ?? 0);
    if (!Number.isFinite(cap) || cap <= 0) continue;

    applyToSessions((session, date) => {
      if (!isAnchor(session)) return;
      if (String(session.title ?? '').trim().toLowerCase() !== missed.title.trim().toLowerCase()) return;

      const current = Number(session.durationMinutes ?? 0);
      if (current > cap) {
        const reason = `last week's ${missed.title} was missed, so this one repeats that progression (${cap}min) instead of building on a session that didn't happen.`;
        session.durationMinutes = cap;
        fitReducedWorkout(session);
        annotate(session, reason);
        changes.push({
          date,
          sport: String(session.sport ?? ''),
          title: String(session.title ?? ''),
          change: 'capped_duration',
          from: `${current}min`,
          to: `${cap}min`,
          reason,
        });
      }
    });
  }

  const lowCompliance = inputs.complianceRatio < 0.5 && inputs.plannedCount >= 3;
  // A missed anchor at otherwise-high compliance is handled by the cap rule
  // alone — downgrading quality on top of it double-punishes one bad Saturday.
  const shortWeek = (inputs.shortMatchedSessions ?? 0) >= 2 && inputs.complianceRatio >= 0.8
    && !inputs.missedAnchors.length && !/taper|recovery/i.test(week.phase);
  const midCompliance = !lowCompliance && (inputs.complianceRatio < 0.8 || shortWeek);

  // Rule 2 — reset week: most of last week was missed. Trim volume, strip intensity.
  if (lowCompliance && !inputs.nextWeekDeload) {
    applyToSessions((session, date) => {
      if (isRestOrRace(session)) return;

      const current = Number(session.durationMinutes ?? 0);
      const factor = isAnchor(session) ? 0.85 : 0.8;
      if (Number.isFinite(current) && current > MIN_SESSION_MINUTES) {
        const next = roundTo5(current * factor);
        if (next < current) {
          const reason = 'reset week after a mostly-missed week — rebuild consistency at lower volume before progressing again.';
          session.durationMinutes = next;
          fitReducedWorkout(session);
          annotate(session, reason);
          changes.push({
            date,
            sport: String(session.sport ?? ''),
            title: String(session.title ?? ''),
            change: 'reduced_duration',
            from: `${current}min`,
            to: `${next}min`,
            reason,
          });
        }
      }

      if (isQuality(session)) {
        const swap = downgradeToEndurance(session);
        if (swap) {
          const reason = 'intensity comes back after a consistent week — endurance first.';
          annotate(session, reason);
          changes.push({
            date,
            sport: String(session.sport ?? ''),
            title: swap.to,
            change: 'downgraded_intensity',
            from: swap.from,
            to: swap.to,
            reason,
          });
        }
      }
    });
  }

  // Rule 3 — trim: a partially-missed week downgrades ONE quality session.
  if (midCompliance && !lowCompliance && !inputs.nextWeekDeload) {
    let done = false;
    applyToSessions((session, date) => {
      if (done || isRestOrRace(session) || !isQuality(session) || isAnchor(session)) return;
      const swap = downgradeToEndurance(session);
      if (swap) {
        session.details = `Purpose: Rebuild consistency.\nWorkout: ${session.durationMinutes ?? ''} min easy aerobic ${session.sport} at conversational effort.`;
        const reason = shortWeek
          ? 'at least two matched workouts were under 75% of the planned time, so one hard session becomes aerobic.'
          : `last week was incomplete (${inputs.completedCount}/${inputs.plannedCount}), so one quality session becomes steady endurance to protect the key work.`;
        annotate(session, reason);
        changes.push({
          date,
          sport: String(session.sport ?? ''),
          title: swap.to,
          change: 'downgraded_intensity',
          from: swap.from,
          to: swap.to,
          reason,
        });
        done = true;
      }
    });
  }

  return { week, changes, summary: buildSummary(inputs, changes) };
}
