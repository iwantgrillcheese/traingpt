import { consult, type Snapshot } from './coachingPolicy.ts';
import type { Result, Sport } from '../mobile/src/utils/fitness';
import type { UserParams, WeekJson } from '../types/plan';
import { plannedDuration } from './plannedDuration.ts';
import { retimeWorkout } from './triathlonWeekBudget.ts';

const sports: Sport[] = ['swim', 'bike', 'run'];
type Load = Record<Sport, number>;
const record = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === 'object' && !Array.isArray(x);
// Extra stop for contradictory notes. This is not a diagnosis or a medical clearance.
export function restriction(text: string) {
  const normalized = text.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ');
  return /\b(?:no|avoid|cannot|cant|dont|must not|not allowed to|stop|unable to|not cleared (?:to|for))\s+(?:any |all )?(?:run(?:ning|s)?|swim(?:ming|s)?|cycl(?:e|ing)|rid(?:e|ing)|bik(?:e|ing)|exercise|training)\b(?!\s+(?:continuously|far|fast|well|yet|nonstop|without stopping|on|before|after|during|until [0-9]|monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekends?|pool|gear|access|computer|power|meter|experience|history|shoes|watch)\b)|\b(?:injured|stress fracture|awaiting clearance|until (?:medically )?cleared|doctor told me to stop)\b/.test(
    normalized,
  );
}
export type RestrictionRecord = { status: 'clear' | 'not_reported'; reviewed: boolean };
// Omission and not_reported are the same truthful state. They are not 'clear'.
// pending, unknown, and any other supplied value are invalid, not safe.
export function restrictionDisclosure(raw: unknown): RestrictionRecord | { status: 'hold' | 'invalid'; reviewed: false } {
  if (raw == null) return { status: 'not_reported', reviewed: false };
  if (!record(raw) || raw.safety == null || raw.safety === '') return { status: 'not_reported', reviewed: false };
  if (raw.safety === 'not_reported') return { status: 'not_reported', reviewed: false };
  if (raw.safety === 'clear') return { status: 'clear', reviewed: true };
  if (raw.safety === 'hold') return { status: 'hold', reviewed: false };
  return { status: 'invalid', reviewed: false };
}
const textLeaves = (value: unknown, out: string[] = []): string[] => {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => textLeaves(item, out));
  else if (record(value)) Object.values(value).forEach((item) => textLeaves(item, out));
  return out;
};
export function assessPlan(p: UserParams, asOf: string, recent: Load[], results: Result[], raw: unknown) {
  const relevant: Sport[] = p.planType === 'running' ? ['run'] : sports;
  const review = record(raw) ? raw : null;
  const disclosure = restrictionDisclosure(raw);
  const fail = (error: string) => ({ error }) as const;
  const knownHold = restriction(
    [
      p.athleteNotes,
      p.finishGoal,
      p.preferencesText,
      ...(p.coachingPriorities || []),
      p.athleteContext?.sourceNotes,
      ...textLeaves(p.athleteContext?.context),
    ].join(' '),
  );
  if (knownHold || disclosure.status === 'hold')
    return fail(
      'Plan on hold. Your notes or review indicate a training restriction. Resolve it before planning. Your existing schedule is unchanged.',
    );
  if (disclosure.status === 'invalid')
    return fail('Review any training restrictions before creating a plan.');
  const restrictions: RestrictionRecord =
    disclosure.status === 'clear'
      ? { status: 'clear', reviewed: true }
      : { status: 'not_reported', reviewed: false };
  const disciplines: Snapshot['disciplines'] = {};
  const sources: Partial<Record<Sport, string>> = {};
  for (const sport of relevant) {
    const entry = record(review?.minutes) ? review.minutes[sport] : undefined;
    const level = record(review?.levels) ? review.levels[sport] : undefined;
    if (level !== undefined && !['new', 'returning', 'regular'].includes(String(level)))
      return fail('Review your experience in each sport.');
    if (
      entry !== undefined &&
      entry !== '' &&
      (typeof entry !== 'string' || !/^\d{1,4}$/.test(entry) || Number(entry) > 2400)
    )
      return fail('Check your typical weekly minutes for ' + sport + '.');
    const manual = entry !== undefined && entry !== '';
    const weeks = recent.slice(0, 4).map((w) => w[sport]);
    const covered = weeks.length === 4 && weeks.filter((m) => m > 0).length >= 3;
    const minutes = manual ? Array(4).fill(Number(entry)) : covered ? weeks : undefined;
    const regular = minutes && minutes.filter((m) => m >= 30).length >= 3;
    const status =
      level === 'regular' || level === 'new' || level === 'returning'
        ? level
        : /beginner/i.test(p.experience || '')
          ? 'new'
          : regular
            ? 'regular'
            : 'unknown';
    // Athlete-entered minutes, including an explicit zero, outrank sparse or stale
    // recordings. Unknown coverage stays unknown. It is not stored as zero.
    sources[sport] = manual ? 'athlete' : covered ? 'recent activity' : 'unknown';
    disciplines[sport] = {
      level: status,
      recentMinutes: minutes,
      testAccess:
        sport === 'swim' ? p.swimComfort === 'strong' : sport === 'bike' ? review?.power === true : true,
    };
  }
  const decision = consult({
    asOf,
    event: { name: p.raceType, date: p.raceDate, sports: relevant, target: p.finishGoal },
    limits: { minutes: p.maxHours * 60, blockedDays: [] },
    restrictions:
      restrictions.status === 'clear'
        ? { reviewed: true, hold: [], status: 'clear' as const }
        : { reviewed: false, status: 'not_reported' as const },
    disciplines,
    results,
    sharedHistory: recent.length > 0,
    manualSports: relevant.filter((s) => sources[s] === 'athlete'),
  });
  if (!('disciplines' in decision)) return fail('Check your race date and training limitations.');
  const eligible = decision.disciplines
    .filter((d) => d.level === 'regular' && disciplines[d.sport]?.testAccess && (d.minutes ?? 0) >= 30)
    .map((d) => d.sport);
  const baseline = Object.fromEntries(decision.disciplines.map((d) => [d.sport, d.minutes]));
  const cautious = decision.disciplines
    .filter((d) => d.level === 'returning' || d.level === 'new' || d.minutes === 0)
    .map((d) => d.sport);
  return {
    assessment: {
      version: 1,
      focus: decision.focus,
      baseline,
      sources,
      eligible,
      cautious,
      levels: Object.fromEntries(decision.disciplines.map((d) => [d.sport, d.level])),
      missing: decision.disciplines.filter((d) => d.minutes === null).map((d) => d.sport),
      targets: { bike: p.bikeFtp, run: p.runPace, swim: p.swimPace },
      restrictions,
    },
  };
}
export type Assessment = Extract<ReturnType<typeof assessPlan>, { assessment: unknown }>['assessment'];
// Scale down only. Keep the original calendar and taper. Very short sessions
// become easy comparisons rather than compressed interval prescriptions.
// Weekly minutes alone cannot distinguish six short runs from one long one.
// Use distinct recent training days. Missing coverage is not a zero.
export function recentLongest(
  rows: { sport_type: string | null; start_date: string | null; moving_time: number | null }[],
  now: number,
) {
  const days = { run: new Map<string, number>(), bike: new Map<string, number>() };
  for (const row of rows) {
    const sport = /^(run|trailrun|virtualrun)$/i.test(row.sport_type || '')
      ? 'run'
      : /^(ride|virtualride|bike|cycling|gravelride|mountainbikeride)$/i.test(row.sport_type || '')
        ? 'bike'
        : null;
    const t = Date.parse(row.start_date || '');
    const minutes = Math.floor(Number(row.moving_time) / 60);
    if (
      !sport ||
      !Number.isFinite(t) ||
      t > now ||
      now - t > 28 * 86400000 ||
      !Number.isFinite(minutes) ||
      minutes < 10
    )
      continue;
    const day = new Date(t).toISOString().slice(0, 10);
    days[sport].set(day, Math.max(minutes, days[sport].get(day) || 0));
  }
  const longest = (d: Map<string, number>) => (d.size >= 2 ? Math.max(...d.values()) : undefined);
  return { run: longest(days.run), bike: longest(days.bike) };
}

export function applyBaseline(weeks: WeekJson[], a: Assessment, recent: Partial<Load> = {}) {
  const changes: { week: string; sport: string; before: number; after: number }[] = [];
  for (const sport of sports) {
    const typical = a.baseline[sport];
    const cautious = a.cautious.includes(sport);
    let sessionCap = recent[sport] ?? Infinity;
    // Unknown coverage is not a zero and must not flatten a race template.
    // A logged long session can still cap that anchor. Explicit zero stays introductory.
    if (typical == null && !Number.isFinite(sessionCap)) continue;
    const introduction = sport === 'bike' ? 30 : 20;
    let ceiling = typical == null || typical > 0 ? (typical == null ? Infinity : typical) : introduction;
    for (const w of weeks) {
      if (
        Object.values(w.days)
          .flat()
          .some((s) => typeof s === 'object' && s.type === 'race_day')
      )
        break;
      const items = Object.values(w.days)
        .flat()
        .filter(
          (s): s is Exclude<typeof s, string> =>
            typeof s === 'object' &&
            s.sport === sport &&
            !!s.durationMinutes &&
            /^(swim_|bike_|run_|long_|brick_)/.test(s.type || ''),
        );
      const total = items.reduce((n, s) => n + s.durationMinutes!, 0);
      if (!total) continue;
      // Keep the anchor, then useful supporting workouts. A pile of
      // minimum-duration workouts can exceed a returning athlete's entire week.
      const minimum = (s: (typeof items)[number]) =>
        Math.min(s.durationMinutes!, s.type === 'brick_run' ? 8 : sport === 'run' ? 10 : 15);
      const rank = (s: (typeof items)[number]) =>
        s.priority === 'anchor' ? 0 : s.type === 'brick_run' ? 2 : 1;
      items.sort((x, y) => rank(x) - rank(y));
      let available = Math.max(ceiling, minimum(items[0]));
      const keep = new Set<(typeof items)[number]>();
      for (const item of items) {
        if (available >= minimum(item)) {
          available -= minimum(item);
          keep.add(item);
        }
      }
      for (const [date, slots] of Object.entries(w.days)) {
        w.days[date] = slots.filter((s) => typeof s === 'string' || !items.includes(s) || keep.has(s));
      }
      const slack = [...keep].reduce((n, s) => n + s.durationMinutes! - minimum(s), 0);
      let after = 0;
      for (const s of keep) {
        const original = s.durationMinutes!;
        const minutes = plannedDuration(Math.min(
          /^(long_run|long_ride)$/.test(s.type || '') ? sessionCap : Infinity,
          minimum(s) + Math.floor((original - minimum(s)) * Math.min(1, available / Math.max(1, slack))),
        ), s.type === 'brick_run' ? 8 : 0);
        const quality = /quality/.test(s.type || '');
        const easy =
          (cautious && quality) ||
          (minutes < original && (quality || minutes < 30 || /long_|brick_/.test(s.type || '') || s.sport === 'run'));
        if (minutes < original) Object.assign(s, retimeWorkout(s, minutes));
        if (easy) {
          if (quality)
            Object.assign(s, {
              title: sport === 'bike' ? 'Bike Endurance' : 'Run Easy',
              type: sport === 'bike' ? 'bike_endurance' : 'run_easy',
            });
          const purpose = 'Rebuild consistency from recent ' + sport + ' training.';
          const intensity =
            (!quality && s.intensity && !/threshold|interval|tempo/i.test(s.intensity)
              ? s.intensity + ' '
              : '') + 'Conversational throughout. Take breaks as needed.';
          const coachNote = 'Finish comfortably. Review effort before increasing work.';
          Object.assign(s, {
            purpose,
            intensity,
            coachNote,
            details: [
              'Purpose: ' + purpose,
              'Workout: ' + minutes + 'min easy ' + sport + ' including a gentle start and finish.',
              'Intensity: ' + intensity,
              'Coach note: ' + coachNote,
            ].join('\n'),
          });
        }
        after += minutes;
      }
      if (
        !w.deload &&
        /^(base|build)$/i.test(w.phase) &&
        Number.isFinite(sessionCap) &&
        [...keep].some((s) => /^(long_run|long_ride)$/.test(s.type || ''))
      )
        sessionCap += Math.max(5, Math.round(sessionCap * 0.1));
      if (after < total) changes.push({ week: w.startDate, sport, before: total, after });
      if (!w.deload && /^(base|build)$/i.test(w.phase) && Number.isFinite(ceiling))
        ceiling = Math.max(ceiling, after) + Math.max(5, Math.round(after * 0.1));
    }
  }
  // Optional strength must not double a low-volume return week.
  if (a.cautious.length) {
    for (const w of weeks) {
      const aerobic = Object.values(w.days)
        .flat()
        .reduce(
          (n, s) => n + (typeof s === 'object' && s.sport !== 'strength' ? s.durationMinutes || 0 : 0),
          0,
        );
      if (aerobic >= 120) continue;
      for (const [date, slots] of Object.entries(w.days)) {
        w.days[date] = slots.filter((s) => {
          if (typeof s === 'string' || s.type !== 'strength' || s.priority !== 'optional') return true;
          changes.push({ week: w.startDate, sport: 'strength', before: s.durationMinutes || 0, after: 0 });
          return false;
        });
      }
    }
  }
  return changes;
}
