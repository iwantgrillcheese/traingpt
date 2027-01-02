// Policy v1. No writes or model calls. Input is an athlete-reviewed snapshot.
// Never treat unreviewed free text as an empty list of restrictions.
import { current, history, type Result, type Sport } from '../mobile/src/utils/fitness.ts';

type Level = 'new' | 'returning' | 'regular' | 'unknown';
type Discipline = {
  level: Level;
  recentMinutes?: number[]; // four complete weeks, newest first. Omit for partial coverage.
  testAccess: boolean;
  reference?: { value: number; source: 'matched-training'; samples: number; date: string };
};
export type Snapshot = {
  asOf: string;
  event?: { name: string; date?: string; sports: Sport[]; target?: string };
  limits?: { minutes: number; blockedDays: number[] };
  // reviewed true means the athlete explicitly reported no hold. not_reported is an
  // optional omission, not clearance. A listed hold blocks even if reviewed is omitted.
  restrictions?: { reviewed?: boolean; hold?: Sport[]; status?: 'clear' | 'hold' | 'not_reported' };
  disciplines: Partial<Record<Sport, Discipline>>;
  results: Result[];
  sharedHistory: boolean;
  manualSports?: Sport[];
  response?: 'unusual-fatigue' | 'schedule-disruption' | 'comfortable';
  paused?: boolean;
};
const day = 86400000;
function validDate(x: string) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(x) &&
    Number.isFinite(Date.parse(x)) &&
    new Date(x).toISOString().slice(0, 10) === x
  );
}
function evidenceFor(a: Snapshot, s: Sport) {
  const d = a.disciplines[s];
  const recent = a.sharedHistory || a.manualSports?.includes(s) ? d?.recentMinutes : undefined;
  const complete = recent?.length === 4 && recent.every((n) => Number.isFinite(n) && n >= 0 && n <= 10080);
  const typical = complete ? [...recent].sort((a, b) => a - b) : undefined;
  const minutes = typical ? (typical[1] + typical[2]) / 2 : null;
  const measured = current(
    history(
      a.results.filter((r) => validDate(r.date)),
      a.asOf,
    ),
    s,
    a.asOf,
  );
  const ref = a.sharedHistory ? d?.reference : undefined;
  const comparison =
    ref &&
    validDate(ref.date) &&
    ref.date <= a.asOf &&
    Date.parse(a.asOf) - Date.parse(ref.date) <= 28 * day &&
    ref.samples >= 3 &&
    Number.isFinite(ref.value) &&
    ref.value > 0
      ? ref
      : undefined;
  const familiar = d?.level === 'regular';
  return {
    sport: s,
    level: d?.level ?? 'unknown',
    minutes,
    target: measured
      ? { kind: 'confirmed' as const, value: measured.value, date: measured.date, method: measured.method }
      : comparison
        ? { kind: 'context-only' as const, ...comparison }
        : { kind: 'effort' as const },
    assessment: measured
      ? 'use-result'
      : !familiar
        ? 'easy-observation'
        : !d.testAccess
          ? 'equipment-alternative'
          : minutes === null
            ? 'confirm-recent-training'
            : !minutes
              ? 'easy-observation'
              : 'consider-test',
  };
}
export function consult(a: Snapshot) {
  const e = a.event;
  if (a.paused) return { action: 'hold', reason: 'paused' } as const;
  if (!validDate(a.asOf)) throw Error('Missing valid assessment date');
  if (!e?.name.trim() || !e.sports.length) return { action: 'ask-event', reason: 'unknown-event' } as const;
  if (!e.date || !validDate(e.date) || e.date <= a.asOf)
    return { action: 'ask-date', reason: 'need-future-date' } as const;
  const sports = [...new Set(e.sports)];
  const days = (Date.parse(e.date) - Date.parse(a.asOf)) / day;
  const common = { event: e.name, days, target: e.target, forecast: 'unassessed' };
  const held = sports.filter((s) => a.restrictions?.hold?.includes(s));
  // Known holds are not bypassed by omitting reviewed or sending not_reported.
  if (held.length || a.restrictions?.status === 'hold')
    return { ...common, action: 'hold', reason: 'restricted-discipline', held } as const;
  if (a.restrictions?.status !== 'not_reported' && a.restrictions?.reviewed !== true)
    return { ...common, action: 'review-limits', reason: 'unconfirmed-restrictions' } as const;
  if (a.response === 'unusual-fatigue')
    return { ...common, action: 'hold', reason: 'check-recovery' } as const;
  const disciplines = sports.map((s) => evidenceFor(a, s));
  const limited = disciplines.find((d) => d.level === 'new' || d.level === 'returning' || d.minutes === 0);
  const focus = days <= 21 ? 'race-readiness' : limited ? 'build-consistency' : 'event-preparation';
  const proposal = { ...common, disciplines, focus, priority: limited?.sport };
  if (!a.limits || !Number.isFinite(a.limits.minutes) || a.limits.minutes <= 0)
    return { ...proposal, action: 'ask-availability' } as const;
  if (new Set(a.limits.blockedDays.filter((n) => Number.isInteger(n) && n >= 0 && n < 7)).size === 7)
    return { ...proposal, action: 'resolve-conflict' } as const;
  if (disciplines.some((d) => d.minutes === null || d.level === 'unknown'))
    return { ...proposal, action: 'clarify-baseline' } as const;
  // Descriptive reference only. Never inflate to the time budget or prescribe from zero.
  const baseline = disciplines.reduce((sum, d) => sum + (d.minutes ?? 0), 0);
  return {
    ...proposal,
    action: 'review-strategy',
    baseline,
    openingReference: Math.min(a.limits.minutes, baseline),
    adaptation: a.response === 'schedule-disruption' ? 'rearrange' : 'review-execution',
    testCandidates:
      days <= 21 ? [] : disciplines.filter((d) => d.assessment === 'consider-test').map((d) => d.sport),
  } as const;
}
